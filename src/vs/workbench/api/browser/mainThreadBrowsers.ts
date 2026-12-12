/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap, DisposableStore, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { IEditorService } from '../../services/editor/common/editorService.js';
import { IExtHostContext, extHostNamedCustomer } from '../../services/extensions/common/extHostCustomers.js';
import { BrowserTabDto, ExtHostBrowsersShape, ExtHostContext, MainContext, MainThreadBrowsersShape } from '../common/extHost.protocol.js';
import { IBrowserViewCDPService, IBrowserViewWorkbenchService } from '../../contrib/browserView/common/browserView.js';
import { columnToEditorGroup, EditorGroupColumn } from '../../services/editor/common/editorGroupColumn.js';
import { GroupsOrder, IEditorGroupsService } from '../../services/editor/common/editorGroupsService.js';
import { IConfigurationService } from '../../../platform/configuration/common/configuration.js';
import { IEditorOptions } from '../../../platform/editor/common/editor.js';
import { CDPRequest } from '../../../platform/browserView/common/cdp/types.js';
import { BrowserEditorInput } from '../../contrib/browserView/common/browserEditorInput.js';
import { ICommandService } from '../../../platform/commands/common/commands.js';
import { BrowserViewStorageScope } from '../../../platform/browserView/common/browserView.js';
import { IShortestPathModeService } from '../../contrib/shortestpath/common/shortestPathMode.js';

@extHostNamedCustomer(MainContext.MainThreadBrowsers)
export class MainThreadBrowsers extends Disposable implements MainThreadBrowsersShape {

	private readonly _proxy: ExtHostBrowsersShape;

	private readonly _cdpSessions = this._register(new DisposableMap<string, { groupId: string } & IDisposable>());
	private readonly _ownedHiddenBrowsers = this._register(new DisposableMap<string, BrowserEditorInput>());
	private readonly _knownBrowsers = this._register(new DisposableMap<string, { input: BrowserEditorInput } & IDisposable>());

	constructor(
		extHostContext: IExtHostContext,
		@IEditorService private readonly editorService: IEditorService,
		@IBrowserViewCDPService private readonly cdpService: IBrowserViewCDPService,
		@IBrowserViewWorkbenchService private readonly browserViewService: IBrowserViewWorkbenchService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@ICommandService private readonly commandService: ICommandService,
		@IShortestPathModeService private readonly modeService: IShortestPathModeService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostBrowsers);

		// Track open browser editors via the workbench service
		this._register(this.browserViewService.onDidChangeBrowserViews(() => {
			for (const editor of this.browserViewService.getKnownBrowserViews().values()) {
				this._track(editor);
			}
		}));
		this._register(this.editorService.onDidActiveEditorChange(() => this._syncActiveBrowserTab()));
		this._register(this.modeService.onDidChangeActiveBrowser(() => this._syncActiveBrowserTab()));

		// Initial sync
		for (const editor of this.browserViewService.getKnownBrowserViews().values()) {
			this._track(editor);
		}
		this._syncActiveBrowserTab();
	}

	// #region Browser tab open

	async $openBrowserTab(url: string, viewColumn?: EditorGroupColumn, options?: IEditorOptions & { hidden?: boolean }): Promise<BrowserTabDto> {
		if (options?.hidden) {
			const input = await this.browserViewService.createBrowserView({ owner: { type: 'user' }, session: { scope: BrowserViewStorageScope.Global } });
			this._ownedHiddenBrowsers.set(input.id, input);
			this._track(input);
			try {
				const model = await input.resolve();
				// Return the tab before navigation finishes so a challenge encountered
				// during loading can reveal this same view for user interaction.
				void model.loadURL(url).catch(() => input.dispose());
				return this._toDto(input);
			} catch (error) {
				input.dispose();
				throw error;
			}
		}
		const input = await this.modeService.openBrowser(url, true, !!options?.preserveFocus || !!options?.inactive, { ...options, group: this.modeService.mode === 'solve' ? columnToEditorGroup(this.editorGroupsService, this.configurationService, viewColumn) : undefined });
		this._track(input);
		return this._toDto(input);
	}

	// #endregion

	// #region Browser tab tracking

	private _lastActiveBrowserId: string | undefined = undefined;
	private async _syncActiveBrowserTab(): Promise<void> {
		const active = this.editorService.activeEditorPane?.input;
		let activeId: string | undefined;
		if (this.modeService.mode === 'browse' && this.modeService.activeBrowser) {
			this._track(this.modeService.activeBrowser);
			activeId = this.modeService.activeBrowser.id;
		} else if (this.modeService.mode === 'solve' && active instanceof BrowserEditorInput) {
			this._track(active);
			activeId = active.id;
		}
		if (this._lastActiveBrowserId !== activeId) {
			this._lastActiveBrowserId = activeId;
			this._proxy.$onDidChangeActiveBrowserTab(activeId);
		}
	}

	private _track(input: BrowserEditorInput): void {
		if (this._knownBrowsers.has(input.id)) {
			return;
		}
		const disposables = new DisposableStore();

		// Track property changes. Currently all the tracked properties are covered under the `onDidChangeLabel` event.
		disposables.add(input.onDidChangeLabel(() => {
			this._proxy.$onDidChangeBrowserTabState(this._toDto(input));
		}));
		disposables.add(input.onWillDispose(() => {
			this._ownedHiddenBrowsers.deleteAndLeak(input.id);
			this._knownBrowsers.deleteAndDispose(input.id);
		}));
		disposables.add(toDisposable(() => {
			this._proxy.$onDidCloseBrowserTab(input.id);
		}));

		this._knownBrowsers.set(input.id, { input, dispose: () => disposables.dispose() });
		this._proxy.$onDidOpenBrowserTab(this._toDto(input));
	}

	private _toDto(input: BrowserEditorInput): BrowserTabDto {
		return {
			id: input.id,
			parentId: input.parentViewId,
			url: input.url || 'about:blank',
			title: input.getTitle(),
			favicon: input.favicon,
		};
	}

	// #endregion

	// #region CDP session management

	async $startCDPSession(sessionId: string, browserId: string): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}

		// Before starting a session, resolve the input to ensure the underlying web contents exist and can be attached.
		const model = await known.input.resolve();

		// Targets created through the session share the browser's network, whose proxy the session holds.
		const network = model.network;
		const networkHold = network ? await this.browserViewService.acquireNetwork(network) : undefined;
		let groupId: string;
		try {
			groupId = await this.cdpService.createSessionGroup(browserId, network);
		} catch (error) {
			networkHold?.dispose();
			throw error;
		}
		const disposables = new DisposableStore();
		if (networkHold) {
			disposables.add(networkHold);
		}

		// Wire CDP messages from main process back to ext host
		disposables.add(this.cdpService.onCDPMessage(groupId)(message => {
			this._proxy.$onCDPSessionMessage(sessionId, message);
		}));
		disposables.add(this.cdpService.onDidDestroy(groupId)(() => {
			this._cdpSessions.deleteAndDispose(sessionId);
		}));
		disposables.add(toDisposable(() => {
			this.cdpService.destroySessionGroup(groupId).catch(() => { });
			this._proxy.$onCDPSessionClosed(sessionId);
		}));

		this._cdpSessions.set(sessionId, { groupId, dispose: () => disposables.dispose() });
	}

	async $closeCDPSession(sessionId: string): Promise<void> {
		this._cdpSessions.deleteAndDispose(sessionId);
	}

	async $sendCDPMessage(sessionId: string, message: CDPRequest): Promise<void> {
		const session = this._cdpSessions.get(sessionId);
		if (session) {
			await this.cdpService.sendCDPMessage(session.groupId, message);
		}
	}

	async $closeBrowserTab(browserId: string): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}
		known.input.dispose();
	}

	async $showBrowserTab(browserId: string): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}

		await this.modeService.showBrowser(known.input);
	}

	async $hideBrowserTab(browserId: string): Promise<void> {
		const input = this._ownedHiddenBrowsers.get(browserId);
		if (!input) { return; }
		// Closing an editor normally destroys its browser. Keep the hidden
		// relay alive so completing a challenge does not disconnect it.
		const keepAlive = input.onBeforeDispose(event => event.veto());
		try {
			for (const group of this.editorGroupsService.groups) {
				if (group.contains(input)) { await group.closeEditor(input); }
			}
		} finally { keepAlive.dispose(); }
	}

	async $moveBrowserTabToNewWindow(browserId: string, additionalBrowserIds: readonly string[], minimize = false): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}

		const sourceGroup = this.editorGroupsService.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE).find(group => group.editors.includes(known.input));
		if (!sourceGroup) {
			throw new Error(`Browser tab is not open in an editor group: ${browserId}`);
		}

		const auxiliaryEditorPart = await this.editorGroupsService.createAuxiliaryEditorPart();
		const browserEditors = this._getBrowserEditors(browserId, additionalBrowserIds, sourceGroup);
		if (!browserEditors.length || browserEditors.some(editor => !sourceGroup.moveEditor(editor, auxiliaryEditorPart.activeGroup, { preserveFocus: true }))) {
			throw new Error(`Failed to move browser tabs into a new window: ${browserId}`);
		}

		await auxiliaryEditorPart.activeGroup.openEditor(known.input, { preserveFocus: false });
		auxiliaryEditorPart.activeGroup.focus();
		if (minimize) {
			await this.commandService.executeCommand('workbench.action.minimizeWindow', auxiliaryEditorPart.windowId);
		}
	}

	async $moveBrowserTabToMainWindow(browserId: string, additionalBrowserIds: readonly string[]): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}

		const sourceGroup = this.editorGroupsService.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE).find(group => group.editors.includes(known.input));
		if (!sourceGroup) {
			throw new Error(`Browser tab is not open in an editor group: ${browserId}`);
		}

		const targetGroup = this.editorGroupsService.mainPart.activeGroup;
		const browserEditors = this._getBrowserEditors(browserId, additionalBrowserIds, sourceGroup);
		if (!browserEditors.length || browserEditors.some(editor => !sourceGroup.moveEditor(editor, targetGroup, { preserveFocus: true }))) {
			throw new Error(`Failed to move browser tabs into the main window: ${browserId}`);
		}

		await targetGroup.openEditor(known.input, { preserveFocus: false });
		targetGroup.focus();
	}

	async $minimizeBrowserTabWindow(browserId: string): Promise<void> {
		const known = this._knownBrowsers.get(browserId);
		if (!known) {
			throw new Error(`Unknown browser id: ${browserId}`);
		}

		const sourceGroup = this.editorGroupsService.getGroups(GroupsOrder.MOST_RECENTLY_ACTIVE).find(group => group.editors.includes(known.input));
		if (!sourceGroup) {
			throw new Error(`Browser tab is not open in an editor group: ${browserId}`);
		}

		const editorPart = this.editorGroupsService.getPart(sourceGroup);
		if (editorPart.windowId === this.editorGroupsService.mainPart.windowId) {
			return;
		}
		await this.commandService.executeCommand('workbench.action.minimizeWindow', editorPart.windowId);
	}

	private _getBrowserEditors(browserId: string, additionalBrowserIds: readonly string[], sourceGroup: { readonly editors: readonly BrowserEditorInput[] | readonly unknown[] }): BrowserEditorInput[] {
		const browserIds = new Set([browserId, ...additionalBrowserIds]);
		const browserEditors: BrowserEditorInput[] = [];
		for (const id of browserIds) {
			const input = this._knownBrowsers.get(id)?.input;
			if (input && sourceGroup.editors.includes(input)) {
				browserEditors.push(input);
			}
		}
		return browserEditors;
	}

	// #endregion
}
