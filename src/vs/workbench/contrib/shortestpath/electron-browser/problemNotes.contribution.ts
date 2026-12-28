/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../browser/media/problemNotes.css';
import { $, addDisposableListener, append, EventType } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { isEqual } from '../../../../base/common/resources.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { getNLSLanguage, localize } from '../../../../nls.js';
import { BrowserViewStorageScope } from '../../../../platform/browserView/common/browserView.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { FileOperation, IFileService } from '../../../../platform/files/common/files.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorGroupsService, IEmbeddedEditorPart } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { BrowserEditorInput } from '../../browserView/common/browserEditorInput.js';
import { IBrowserViewWorkbenchService } from '../../browserView/common/browserView.js';
import { BrowserInlineAddressContext } from '../../browserView/electron-browser/widgets/browserUrlBarWidget.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { isRestorableBrowserUrl } from '../common/shortestPathMode.js';

const websiteSetting = 'shortestpath.problemNotes.defaultWebsite';
const websiteStoragePrefix = 'shortestpath.problemNotes.website:';
const lastTabKey = 'shortestpath.problemNotes.lastTab';
const resizeHandleInset = 6;
const chinese = getNLSLanguage()?.startsWith('zh');
Registry.as<IConfigurationRegistry>(Extensions.Configuration).registerConfiguration({
	id: 'shortestpath',
	properties: {
		[websiteSetting]: {
			type: 'string',
			default: '',
			scope: ConfigurationScope.APPLICATION,
			// allow-any-unicode-next-line
			description: chinese ? '每道题首次打开速记网页时使用的网址，例如 docs.new。之后恢复上次访问的网址。' : localize('problemNotes.defaultWebsite', "Website to load the first time you open Notes Website for a problem, for example docs.new. Later openings restore the last address."),
		},
	},
});

function parseWebsite(value: string): string | undefined {
	const address = value.trim();
	if (!address) { return undefined; }
	try {
		const url = new URL(/^[\w+.-]+:\/\//.test(address) ? address : `https://${address}`);
		if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) { return url.href; }
	} catch { /* Invalid addresses are rejected by the prompt. */ }
	return undefined;
}

type NotesTab = 'markdown' | 'drawing' | 'website';

interface NotesWebsite {
	readonly container: HTMLElement;
	readonly part: IEmbeddedEditorPart;
	readonly store: DisposableStore;
	readonly owners: Set<WebviewInput>;
	key: string;
}

interface NotesEntry {
	readonly input: WebviewInput;
	readonly store: DisposableStore;
	resource: URI;
	source?: EditorInput;
	webviewReady?: boolean;
	website?: NotesWebsite;
	fileId?: string;
}

/** One workbench window with a retained document for each open source. */
export class ProblemNotesContribution extends Disposable {
	static readonly ID = 'shortestpath.problemNotes';
	private readonly changed = this._register(new Emitter<void>());
	private readonly entries = new Map<string, NotesEntry>();
	private readonly websites = new Map<string, NotesWebsite>();
	private readonly draftTabs = new WeakMap<WebviewInput, NotesTab>();
	private readonly opening = new Set<string>();
	private opened = false;
	private tab: NotesTab = 'markdown';
	private maximized = false;
	private width = 540;
	private height = 480;
	private position?: { left: number; top: number };
	private readonly surface = this._register(new DisposableStore());
	private readonly launcherStore = this._register(new DisposableStore());
	private floating?: { root: HTMLElement; bind(entry?: NotesEntry): void; layout(): void };
	private current?: EditorInput;
	private claimed?: WebviewInput;
	private anchor?: HTMLElement;
	private host?: HTMLElement;
	private root?: HTMLElement;
	private readonly buttonPositions = new WeakMap<EditorInput, { left: number; top: number }>();

	private key(resource: URI): string {
		return this.uriIdentity.extUri.getComparisonKey(resource);
	}

	private lastTab(): NotesTab {
		return this.storage.get(lastTabKey, StorageScope.WORKSPACE) === 'drawing' ? 'drawing' : 'markdown';
	}

	private rememberTab(tab: NotesTab): void {
		if (tab !== 'website') { this.storage.store(lastTabKey, tab, StorageScope.WORKSPACE, StorageTarget.MACHINE); }
	}

	private readonly deletedWebsites = new WeakSet<NotesWebsite>();

	private async websiteFile(key: string, action: 'read' | 'save' | 'reset', url?: string): Promise<string | undefined> {
		const identity = key.slice(websiteStoragePrefix.length);
		const draft = identity.startsWith('draft:');
		const target = draft ? identity.slice('draft:'.length) : URI.parse(identity).fsPath;
		const legacy = this.storage.get(key, StorageScope.WORKSPACE);
		const value = action === 'read' ? legacy : url;
		const safe = value && !isRestorableBrowserUrl(value) ? '' : value;
		const result = await this.commands.executeCommand<string | undefined>(
			draft ? 'shortestpath.draw.website' : 'judger.noteWebsite', target, action, safe
		);
		if (legacy !== undefined && (action === 'reset' || result !== undefined)) {
			this.storage.remove(key, StorageScope.WORKSPACE);
		}
		return result;
	}

	private async migrateWebsites(): Promise<void> {
		for (const key of this.storage.keys(StorageScope.WORKSPACE, StorageTarget.MACHINE)) {
			if (key.startsWith(websiteStoragePrefix + 'file:') || key.startsWith(websiteStoragePrefix + 'draft:')) {
				await this.websiteFile(key, 'read').catch(onUnexpectedError);
			}
		}
	}

	private entry(input: EditorInput | undefined): NotesEntry | undefined {
		return input?.resource && this.entries.get(this.key(input.resource));
	}

	private bindSource(entry: NotesEntry, source: EditorInput): void {
		if (entry.source === source) { return; }
		entry.source = source;
		const listener = source.onWillDispose(() => {
			entry.store.delete(listener);
			if (entry.source !== source) { return; }
			const replacement = this.editors.editors.find(editor => editor !== source && !editor.isDisposed() && this.entry(editor) === entry);
			if (replacement) { this.bindSource(entry, replacement); }
			else { entry.input.dispose(); }
		});
		entry.store.add(listener);
	}

	private open(resource: URI): void {
		const key = this.key(resource);
		this.opened = true;
		if (this.entries.has(key)) { this.refresh(true); return; }
		if (this.opening.has(key)) { return; }
		this.opening.add(key);
		void this.commands.executeCommand('judger.openProblemNotes', resource.fsPath)
			.catch(onUnexpectedError).finally(() => this.opening.delete(key));
	}

	private close(): void {
		this.opened = false;
		this.maximized = false;
		this.tab = this.lastTab();
		for (const entry of [...this.entries.values()]) { this.closeDocument(entry); }
		this.refresh(true);
	}

	private closeDocument(entry: NotesEntry): void {
		if (!entry.webviewReady) {
			entry.input.dispose();
			return;
		}
		void entry.input.webview.postMessage({ type: 'closeNotes' }).then(delivered => {
			if (!delivered) { entry.input.dispose(); }
		}, () => entry.input.dispose());
	}

	private showNotesTab(entry: NotesEntry): void {
		if (entry.webviewReady && this.tab !== 'website' && this.claimed === entry.input) {
			void entry.input.webview.postMessage({ type: 'showNotesTab', tab: this.tab }).catch(onUnexpectedError);
		}
	}

	constructor(
		@IEditorService private readonly editors: IEditorService,
		@ICommandService private readonly commands: ICommandService,
		@IEditorGroupsService private readonly editorGroups: IEditorGroupsService,
		@IBrowserViewWorkbenchService private readonly browsers: IBrowserViewWorkbenchService,
		@IConfigurationService private readonly configuration: IConfigurationService,
		@IStorageService private readonly storage: IStorageService,
		@IQuickInputService private readonly quickInput: IQuickInputService,
		@IWebviewWorkbenchService webviews: IWebviewWorkbenchService,
		@ICodeEditorService private readonly codeEditors: ICodeEditorService,
		@IFileService fileService: IFileService,
		@IUriIdentityService private readonly uriIdentity: IUriIdentityService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();
		this.tab = this.lastTab();
		const modeObserver = new mainWindow.MutationObserver(() => this.refresh(true));
		this._register(CommandsRegistry.registerCommand('_shortestpath.clearProblemNoteWebsite', (_, sourcePath: string) => {
			const identity = this.key(URI.file(sourcePath));
			const key = websiteStoragePrefix + identity;
			const website = this.websites.get(key);
			if (website) { this.deletedWebsites.add(website); }
			this.storage.remove(key, StorageScope.WORKSPACE);
			if (this.entries.get(identity) && this.entries.get(identity) === this.entry(this.current)) { this.opened = false; }
		}));
		modeObserver.observe(layoutService.mainContainer, { attributes: true, attributeFilter: ['data-shortestpath-mode'] });
		this._register({ dispose: () => modeObserver.disconnect() });
		this._register(CommandsRegistry.registerCommand('_shortestpath.migrateNoteWebsites', () => this.migrateWebsites()));
		this._register({
			dispose: () => {
				for (const entry of this.entries.values()) {
					entry.store.dispose();
					entry.input.dispose();
				}
				this.entries.clear();
				for (const website of this.websites.values()) { website.store.dispose(); }
				this.websites.clear();
			}
		});
		this._register(webviews.registerOpenHandler({
			onDidChange: this.changed.event,
			getActiveWebview: () => this.anchor ? this.entry(this.current)?.input : undefined,
			getViewState: input => {
				const entry = [...this.entries.values()].find(value => value.input === input);
				if (!entry) { return undefined; }
				const visible = entry === this.entry(this.current) && !!this.anchor;
				return { visible, active: visible };
			},
			shouldOpenEditor: (input, _preserveFocus, resource) => {
				if (input.webview.providedViewType !== 'shortestpath.problemNotes') { return true; }
				if (!resource) {
					const existing = [...this.entries.values()].find(entry => entry.input === input);
					if (existing) { this.open(existing.resource); }
					else { queueMicrotask(() => input.dispose()); }
					return false;
				}
				const source = this.editors.editors.find(editor => editor.resource && this.uriIdentity.extUri.isEqual(editor.resource, resource));
				if (!source?.resource || (!this.opened && this.opening.has(this.key(resource)))) { queueMicrotask(() => input.dispose()); return false; }
				this.opened = true;
				this.entry(source)?.input.dispose();
				const store = new DisposableStore();
				const entry: NotesEntry = { input, store, resource: source.resource };
				this.entries.set(this.key(entry.resource), entry);
				store.add(input.webview.onMessage(({ message }) => {
					if (message?.type === 'draftSelection') {
						entry.fileId = typeof message.fileId === 'string' ? message.fileId : undefined;
						entry.website = undefined;
					}
					if (message?.type === 'ready') {
						entry.webviewReady = true;
						this.showNotesTab(entry);
					}
				}));
				store.add(input.webview.onFatalError(() => { entry.webviewReady = false; }));
				store.add(input.onWillDispose(() => {
					const wasCurrent = entry === this.entry(this.current);
					this.entries.delete(this.key(entry.resource));
					if (wasCurrent) { this.clearSurface(); }
					store.dispose();
					if (wasCurrent) { this.refresh(); }
				}));
				this.bindSource(entry, source);
				if (this.entry(this.current) === entry) { this.refresh(true); }
				return false;
			}
		}));
		this._register(fileService.onDidRunOperation(event => {
			if (!event.isOperation(FileOperation.MOVE)) { return; }
			const extUri = this.uriIdentity.extUri;
			for (const [key, website] of [...this.websites]) {
				if (!key.startsWith(websiteStoragePrefix + 'file:')) { continue; }
				const source = URI.parse(key.slice(websiteStoragePrefix.length));
				if (!extUri.isEqualOrParent(source, event.resource)) { continue; }
				const relative = extUri.relativePath(event.resource, source);
				const target = relative ? extUri.joinPath(event.target.resource, relative) : event.target.resource;
				this.websites.delete(key);
				website.key = websiteStoragePrefix + this.key(target);
				this.websites.set(website.key, website);
			}
			for (const [key, entry] of [...this.entries]) {
				if (!extUri.isEqualOrParent(entry.resource, event.resource)) { continue; }
				const relative = extUri.relativePath(event.resource, entry.resource);
				const resource = relative ? extUri.joinPath(event.target.resource, relative) : event.target.resource;
				const targetKey = this.key(resource);
				if (targetKey !== key && this.entries.has(targetKey)) { entry.input.dispose(); continue; }
				this.entries.delete(key);
				entry.source = undefined;
				entry.resource = resource;
				this.entries.set(targetKey, entry);
			}
		}));
		this._register(editors.onDidActiveEditorChange(() => this.refresh()));
		this._register(editors.onDidCloseEditor(({ editor }) => {
			const entry = this.entry(editor);
			if (entry && !entry.source && !editors.editors.some(open => open !== editor && this.entry(open) === entry)) {
				entry.input.dispose();
			}
		}));
		this.refresh();
	}

	createDraftControls(container: HTMLElement, groupId: number): DisposableStore {
		const store = new DisposableStore();
		const current = store.add(new DisposableStore());
		const controls = new Map<NotesTab, HTMLButtonElement>();
		let select: ((tab: NotesTab) => void) | undefined;
		let website: NotesWebsite | undefined;
		const button = (icon: ThemeIcon, label: string, run: () => void) => {
			const element = append(container, $('button.shortestpath-draft-control', { type: 'button', title: label, 'aria-label': label })) as HTMLButtonElement;
			append(element, $('span' + ThemeIcon.asCSSSelector(icon)));
			store.add(addDisposableListener(element, EventType.CLICK, run));
			return element;
		};
		controls.set('markdown', button(Codicon.markdown, 'Markdown', () => select?.('markdown')));
		// allow-any-unicode-next-line
		controls.set('drawing', button(Codicon.pencil, chinese ? '画图' : localize('problemNotes.drawing', "Drawing"), () => select?.('drawing')));
		// allow-any-unicode-next-line
		controls.set('website', button(Codicon.globe, chinese ? '网页' : localize('problemNotes.website', "Website"), () => select?.('website')));
		// allow-any-unicode-next-line
		const settings = button(Codicon.settingsGear, chinese ? '设置速记默认网页' : localize('problemNotes.defaultWebsiteButton', "Set Default Notes Website"), () => void this.setDefaultWebsite().catch(onUnexpectedError));
		// allow-any-unicode-next-line
		const reset = button(Codicon.discard, chinese ? '重置速记网页' : localize('problemNotes.resetWebsite', "Reset Notes Website"), () => void this.resetWebsite(website).catch(onUnexpectedError));
		queueMicrotask(() => {
			const group = this.editorGroups.getGroup(groupId);
			if (!group || store.isDisposed) { return; }
			const update = () => {
				current.clear();
				select = undefined;
				website = undefined;
				const input = group.activeEditor;
				container.style.display = input ? '' : 'none';
				if (!(input instanceof WebviewInput)) { return; }
				const overlay = input.webview.container;
				const host = $('.shortestpath-draft-website');
				let tab = this.draftTabs.get(input) ?? this.lastTab();
				const hide = () => {
					if (website?.container.parentElement === host) { website.part.setVisible(false); }
					host.remove();
				};
				current.add({ dispose: hide });
				const layout = () => {
					if (tab !== 'website' || this.layoutService.mainContainer.dataset.shortestpathMode !== 'draw' || input.isDisposed()) {
						hide();
						return;
					}
					let state: { sourcePath?: string; fileId?: string };
					try { state = JSON.parse(input.webview.state ?? '{}'); } catch { return; }
					const identity = state?.sourcePath ? this.key(URI.file(state.sourcePath)) : state?.fileId ? 'draft:' + state.fileId : undefined;
					if (!identity) { return; }
					if (host.parentElement !== overlay) { overlay.appendChild(host); }
					if (website?.container.parentElement !== host || website.key !== websiteStoragePrefix + identity) {
						website = this.ensureWebsite(input, identity, host);
					}
					const bounds = host.getBoundingClientRect();
					website.part.layout(bounds.width, bounds.height, bounds.top, bounds.left);
					website.part.setVisible(bounds.width > 0 && bounds.height > 0);
				};
				const render = () => {
					for (const [type, control] of controls) { control.setAttribute('aria-pressed', String(type === tab)); }
					settings.hidden = reset.hidden = tab !== 'website';
					if (tab !== 'website') { void input.webview.postMessage({ type: 'showNotesTab', tab }).catch(onUnexpectedError); }
					layout();
				};
				select = next => {
					tab = next;
					this.draftTabs.set(input, next);
					this.rememberTab(next);
					render();
				};
				current.add(input.webview.onDidUpdateState(layout));
				current.add(input.webview.onMessage(({ message }) => { if (message?.type === 'ready') { render(); } }));
				const resize = new mainWindow.ResizeObserver(layout);
				resize.observe(overlay);
				const mode = new mainWindow.MutationObserver(layout);
				mode.observe(this.layoutService.mainContainer, { attributes: true, attributeFilter: ['data-shortestpath-mode'] });
				current.add({ dispose: () => { resize.disconnect(); mode.disconnect(); } });
				render();
			};
			store.add(group.onDidActiveEditorChange(update));
			update();
		});
		return store;
	}

	private async setDefaultWebsite(): Promise<void> {
		const value = await this.quickInput.input({
			// allow-any-unicode-next-line
			title: chinese ? '设置速记默认网页' : localize('problemNotes.setDefaultWebsite', "Set Default Notes Website"),
			// allow-any-unicode-next-line
			prompt: chinese ? '留空时，首次打开空白页。' : localize('problemNotes.emptyWebsite', "Leave blank to start the first visit with a blank page."),
			value: this.configuration.getValue<string>(websiteSetting),
			placeHolder: 'https://docs.new',
			// allow-any-unicode-next-line
			validateInput: async value => value.trim() && !parseWebsite(value) ? (chinese ? '请输入有效的 HTTP 或 HTTPS 网址。' : localize('problemNotes.invalidWebsite', "Enter a valid HTTP or HTTPS address.")) : undefined,
		});
		if (value !== undefined) { await this.configuration.updateValue(websiteSetting, parseWebsite(value) ?? '', ConfigurationTarget.USER); }
	}

	private ensureWebsite(input: WebviewInput, identity: string, host: HTMLElement): NotesWebsite {
		const key = websiteStoragePrefix + identity;
		let website = this.websites.get(key);
		if (!website) {
			const store = new DisposableStore();
			const container = append(host, $('.shortestpath-website-content'));
			const part = store.add(this.editorGroups.createEmbeddedEditorPart(container));
			store.add(part.enforcePartOptions({ showTabs: 'none', enablePreview: false, editorActionsLocation: 'hidden' }));
			BrowserInlineAddressContext.bindTo(part.activeGroup.scopedContextKeyService).set(true);
			part.activeGroup.lock(true);
			website = { container, part, key, store, owners: new Set() };
			this.websites.set(key, website);
		}
		if (!website.owners.has(input)) {
			const owned = website;
			owned.owners.add(input);
			owned.store.add(input.onWillDispose(() => {
				owned.owners.delete(input);
				if (owned.owners.size) { return; }
				this.websites.delete(owned.key);
				owned.store.dispose();
				owned.container.remove();
			}));
		}
		if (website.container.parentElement !== host) { host.replaceChildren(website.container); }
		const group = website.part.activeGroup;
		if (!group.activeEditor) {
			void this.editors.openEditor(this.createWebsite(website), { pinned: true, preserveFocus: true }, group).catch(onUnexpectedError);
		}
		return website;
	}

	private createWebsite(entry: NotesWebsite): BrowserEditorInput {
		const configured = this.configuration.getValue<string>(websiteSetting);
		const fallback = typeof configured === 'string' ? parseWebsite(configured) : undefined;
		const input = entry.store.add(this.browsers.getOrCreateLazy({ id: generateUuid() }, {
			owner: { type: 'user' }, session: { scope: BrowserViewStorageScope.Global },
		}));
		const saved = this.websiteFile(entry.key, 'read').catch(error => {
			onUnexpectedError(error);
			return undefined;
		});
		entry.store.add(input.onceModelResolves(model => {
			let navigated = false;
			entry.store.add(model.onDidNavigate(event => {
				if (input.isDisposed() || this.deletedWebsites.has(entry) || entry.part.activeGroup.activeEditor !== input) { return; }
				navigated = true;
				const url = isRestorableBrowserUrl(event.url) ? event.url : '';
				void this.websiteFile(entry.key, url === fallback ? 'reset' : 'save', url).catch(onUnexpectedError);
			}));
			void saved.then(value => {
				if (navigated || input.isDisposed() || this.deletedWebsites.has(entry)) { return; }
				const url = value ?? fallback;
				if (url && isRestorableBrowserUrl(url)) { return input.navigate(url); }
				return undefined;
			}).catch(onUnexpectedError);
		}));
		return input;
	}

	private async resetWebsite(entry: NotesWebsite | undefined): Promise<void> {
		if (!entry) { return; }
		const group = entry.part.activeGroup;
		const editor = group?.activeEditor;
		if (!group || !(editor instanceof BrowserEditorInput)) { return; }
		await this.websiteFile(entry.key, 'reset');
		await group.replaceEditors([{ editor, replacement: this.createWebsite(entry), options: { pinned: true, preserveFocus: true } }]);
	}

	private trackFrameDrag(handle: HTMLElement, event: PointerEvent, move: (dx: number, dy: number) => void): void {
		event.preventDefault();
		event.stopPropagation();
		const drag = this.surface.add(new DisposableStore());
		handle.setPointerCapture(event.pointerId);
		drag.add(addDisposableListener(handle, 'pointermove', (pointer: PointerEvent) => {
			if (pointer.pointerId === event.pointerId) { move(pointer.clientX - event.clientX, pointer.clientY - event.clientY); }
		}));
		drag.add(addDisposableListener(handle, 'pointerup', (pointer: PointerEvent) => {
			if (handle.hasPointerCapture(pointer.pointerId)) { handle.releasePointerCapture(pointer.pointerId); }
		}));
		drag.add(addDisposableListener(handle, 'lostpointercapture', () => this.surface.delete(drag)));
		drag.add(addDisposableListener(handle, 'pointercancel', () => this.surface.delete(drag)));
	}

	private refresh(force = false): void {
		// The website can become the active editor while the source still owns the Notes window.
		const mode = this.layoutService.mainContainer.dataset.shortestpathMode;
		if (mode && mode !== 'solve') {
			this.clearSurface();
			this.current = undefined;
			this.changed.fire();
			return;
		}
		const embedded = this.entry(this.current)?.website?.part.groups.includes(this.editorGroups.activeGroup);
		if (embedded && !force) { return; }
		// The draft editor group can still own focus while the solve surface returns.
		const group = this.editorGroups.mainPart.activeGroup;
		const input = embedded ? this.current : group.activeEditor ?? undefined;
		const pane = embedded ? this.editors.visibleEditorPanes.find(pane => pane.input === input) : group.activeEditorPane;
		const container = pane instanceof EditorPane ? pane.getContainer() : undefined;
		// Active-webview updates must not replace live buttons between press and release.
		if (!force && input === this.current && container === this.host && this.root?.isConnected) { return; }
		this.launcherStore.clear();
		if (!this.opened) { this.clearSurface(); }
		this.current = input;
		this.host = container;
		this.root = undefined;
		if (!input?.resource || input.isDisposed() || input.resource.scheme !== 'file' || !container) { this.clearSurface(); this.changed.fire(); return; }
		const sourceEditor = this.codeEditors.listCodeEditors().find(editor => {
			const node = editor.getDomNode();
			return node && container.contains(node) && isEqual(editor.getModel()?.uri, input.resource);
		});
		const codeNode = sourceEditor?.getDomNode();
		if (!sourceEditor || !codeNode) { this.clearSurface(); this.changed.fire(); return; }
		container.classList.add('shortestpath-notes-host');
		this.launcherStore.add({ dispose: () => container.classList.remove('shortestpath-notes-host') });
		const launcher = this.root = append(container, $('.shortestpath-notes-surface'));
		this.launcherStore.add({ dispose: () => launcher.remove() });
		const button = append(launcher, $('button.shortestpath-notes-entry')) as HTMLButtonElement;
		button.type = 'button';
		// allow-any-unicode-next-line
		const label = getNLSLanguage()?.startsWith('zh') ? '速记' : localize('problemNotes.open', "Notes");
		button.title = label;
		button.setAttribute('aria-label', label);
		append(button, $('span' + ThemeIcon.asCSSSelector(Codicon.edit))).setAttribute('aria-hidden', 'true');
		let ignoreClickUntil = 0;
		const layout = () => {
			const hostBounds = container.getBoundingClientRect();
			const codeBounds = codeNode.getBoundingClientRect();
			launcher.style.left = `${codeBounds.left - hostBounds.left}px`;
			launcher.style.top = `${codeBounds.top - hostBounds.top}px`;
			launcher.style.width = `${codeBounds.width}px`;
			launcher.style.height = `${codeBounds.height}px`;
			const info = sourceEditor.getLayoutInfo();
			const saved = this.buttonPositions.get(input);
			const left = saved?.left ?? (info.minimap.minimapWidth >= 30
				? info.minimap.minimapLeft + (info.minimap.minimapWidth - 30) / 2
				: info.width - info.verticalScrollbarWidth - 36);
			const top = saved?.top ?? info.height - info.horizontalScrollbarHeight - 38;
			button.style.left = `${Math.max(0, Math.min(left, codeBounds.width - 30))}px`;
			button.style.top = `${Math.max(0, Math.min(top, codeBounds.height - 30))}px`;
		};
		const relayout = () => { layout(); this.floating?.layout(); };
		this.launcherStore.add(sourceEditor.onDidLayoutChange(relayout));
		const hostObserver = new mainWindow.ResizeObserver(relayout);
		hostObserver.observe(container);
		this.launcherStore.add({ dispose: () => hostObserver.disconnect() });
		layout();
		this.launcherStore.add(addDisposableListener(button, 'pointerdown', (event: PointerEvent) => {
			if (event.button !== 0) { return; }
			event.preventDefault();
			event.stopPropagation();
			const left = button.offsetLeft;
			const top = button.offsetTop;
			const startX = event.clientX;
			const startY = event.clientY;
			let moved = false;
			button.setPointerCapture(event.pointerId);
			const drag = new DisposableStore();
			this.launcherStore.add(drag);
			drag.add(addDisposableListener(button, 'pointermove', (move: PointerEvent) => {
				const dx = move.clientX - startX;
				const dy = move.clientY - startY;
				if (!moved && Math.hypot(dx, dy) < 4) { return; }
				moved = true;
				this.buttonPositions.set(input, {
					left: Math.max(0, Math.min(left + dx, launcher.clientWidth - 30)),
					top: Math.max(0, Math.min(top + dy, launcher.clientHeight - 30)),
				});
				layout();
			}));
			drag.add(addDisposableListener(button, 'pointerup', (up: PointerEvent) => {
				if (moved) { ignoreClickUntil = Date.now() + 250; }
				button.releasePointerCapture(up.pointerId);
			}));
			drag.add(addDisposableListener(button, 'lostpointercapture', () => drag.dispose()));
			drag.add(addDisposableListener(button, 'pointercancel', () => drag.dispose()));
		}));
		this.launcherStore.add(addDisposableListener(button, EventType.CLICK, event => {
			event.preventDefault();
			event.stopPropagation();
			if (Date.now() < ignoreClickUntil) { return; }
			if (this.opened) { this.close(); }
			else { this.open(input.resource!); }
		}));
		const entry = this.entry(input);
		if (this.opened) {
			if (entry) { this.bindSource(entry, input); }
			this.floating ??= this.createFrame(label, codeNode.getBoundingClientRect());
			this.floating.root.hidden = false;
			this.floating.bind(entry);
			if (!entry) { this.open(input.resource); }
		}
		this.changed.fire();
	}

	private createFrame(label: string, initialBounds: DOMRect) {
		const root = append(this.layoutService.mainContainer, $('.shortestpath-notes-surface'));
		root.style.inset = '0';
		const frame = append(root, $('.shortestpath-notes-frame'));
		this.surface.add({ dispose: () => { frame.remove(); root.remove(); } });
		const toolbar = append(frame, $('.shortestpath-notes-toolbar'));
		append(toolbar, $('.shortestpath-notes-drag')).textContent = label;
		const addButton = (icon: ThemeIcon, title: string, run: () => void) => {
			const control = append(toolbar, $('button' + ThemeIcon.asCSSSelector(icon), { type: 'button', title, 'aria-label': title })) as HTMLButtonElement;
			this.surface.add(addDisposableListener(control, EventType.CLICK, run));
			return control;
		};
		const notesContainer = append(frame, $('.shortestpath-notes-webview'));
		const browserContainer = append(frame, $('.shortestpath-notes-browser'));
		let entry: NotesEntry | undefined;
		const updateContentLayout = () => {
			if (!entry) { return; }
			// Clipping the overlay at the frame would put it behind the frame's own stacking context.
			if (this.anchor) { entry.input.webview.setAnchorElement(this.anchor); }
			if (this.tab === 'website' && entry.website) {
				const bounds = browserContainer.getBoundingClientRect();
				entry.website.part.layout(bounds.width, bounds.height, bounds.top, bounds.left);
				entry.website.part.setVisible(bounds.width > 0 && bounds.height > 0);
			}
		};
		const layoutPanel = () => {
			root.style.top = `${this.layoutService.getContainer(mainWindow, Parts.TITLEBAR_PART)?.offsetHeight ?? 0}px`;
			frame.classList.toggle('maximized', this.maximized);
			frame.style.width = this.maximized ? '100%' : `${this.width}px`;
			frame.style.height = this.maximized ? '100%' : `${this.height}px`;
			if (!this.maximized && !this.position) {
				const bounds = initialBounds;
				const origin = root.getBoundingClientRect();
				this.position = { left: bounds.right - origin.left - frame.offsetWidth - 12, top: bounds.bottom - origin.top - frame.offsetHeight - 48 };
			}
			const position = !this.maximized ? this.position : undefined;
			frame.style.left = position ? `${Math.max(resizeHandleInset, Math.min(position.left, root.clientWidth - frame.offsetWidth - resizeHandleInset))}px` : '';
			frame.style.top = position ? `${Math.max(resizeHandleInset, Math.min(position.top, root.clientHeight - frame.offsetHeight - resizeHandleInset))}px` : '';
			frame.classList.toggle('positioned', !!position);
			updateContentLayout();
		};
		const contentButtons = new Map<NotesTab, HTMLButtonElement>();
		const updateContent = () => {
			for (const [tab, control] of contentButtons) { control.setAttribute('aria-pressed', String(this.tab === tab)); }
			if (!entry) { return; }
			const showWebsite = this.tab === 'website';
			notesContainer.hidden = showWebsite;
			browserContainer.hidden = !showWebsite;
			resetButton.hidden = !showWebsite;
			if (showWebsite) {
				this.claimed?.webview.release(this);
				this.claimed = this.anchor = undefined;
				entry.website = this.ensureWebsite(entry.input, entry.fileId ? 'draft:' + entry.fileId : this.key(entry.resource), browserContainer);
			} else {
				if (entry.website?.container.parentElement === browserContainer) { entry.website.part.setVisible(false); }
				entry.input.claim(this, mainWindow, undefined);
				this.claimed = entry.input;
				this.anchor = notesContainer;
				this.showNotesTab(entry);
			}
			layoutPanel();
			this.changed.fire();
		};
		const addContentButton = (title: string, tab: NotesTab) => {
			const control = append(toolbar, $('button.shortestpath-notes-content', { type: 'button' })) as HTMLButtonElement;
			control.textContent = title;
			contentButtons.set(tab, control);
			this.surface.add(addDisposableListener(control, EventType.CLICK, () => {
				if (this.tab === tab) { return; }
				this.tab = tab;
				this.rememberTab(tab);
				updateContent();
			}));
		};
		addContentButton('Markdown', 'markdown');
		// allow-any-unicode-next-line
		addContentButton(chinese ? '画图' : localize('problemNotes.drawing', "Drawing"), 'drawing');
		// allow-any-unicode-next-line
		addContentButton(chinese ? '网页' : localize('problemNotes.website', "Website"), 'website');
		// allow-any-unicode-next-line
		addButton(Codicon.settingsGear, chinese ? '设置速记默认网页' : localize('problemNotes.defaultWebsiteButton', "Set Default Notes Website"), () => { void this.setDefaultWebsite().catch(onUnexpectedError); });
		// allow-any-unicode-next-line
		const resetButton = addButton(Codicon.discard, chinese ? '重置速记网页' : localize('problemNotes.resetWebsite', "Reset Notes Website"), () => { void this.resetWebsite(entry?.website).catch(onUnexpectedError); });
		// allow-any-unicode-next-line
		addButton(Codicon.screenFull, chinese ? '切换速记最大化' : localize('problemNotes.maximize', "Toggle Notes Maximization"), () => {
			this.maximized = !this.maximized;
			layoutPanel();
		});
		// allow-any-unicode-next-line
		addButton(Codicon.close, chinese ? '关闭速记' : localize('problemNotes.close', "Close Notes"), () => this.close());
		const bind = (next?: NotesEntry) => {
			if (entry === next) { layoutPanel(); return; }
			this.claimed?.webview.release(this);
			this.claimed = this.anchor = undefined;
			if (entry && !entry.input.isDisposed() && entry.website?.container.parentElement === browserContainer) {
				entry.website.part.setVisible(false);
			}
			browserContainer.replaceChildren();
			entry = next;
			updateContent();
		};
		this.surface.add(this.layoutService.onDidLayoutMainContainer(layoutPanel));
		const observer = new mainWindow.ResizeObserver(updateContentLayout);
		observer.observe(frame);
		this.surface.add({ dispose: () => observer.disconnect() });
		this.surface.add(addDisposableListener(toolbar, 'pointerdown', (event: PointerEvent) => {
			if (event.button !== 0 || this.maximized || event.target instanceof mainWindow.HTMLButtonElement) { return; }
			const left = frame.offsetLeft;
			const top = frame.offsetTop;
			this.trackFrameDrag(toolbar, event, (dx, dy) => {
				this.position = {
					left: Math.max(0, Math.min(left + dx, root.clientWidth - frame.offsetWidth)),
					top: Math.max(0, Math.min(top + dy, root.clientHeight - frame.offsetHeight)),
				};
				layoutPanel();
			});
		}));
		for (const [direction, horizontal, vertical] of [
			['top', 0, -1], ['right', 1, 0], ['bottom', 0, 1], ['left', -1, 0],
			['top-left', -1, -1], ['top-right', 1, -1], ['bottom-left', -1, 1], ['bottom-right', 1, 1],
		] as const) {
			const handle = append(frame, $(`.shortestpath-notes-resize.${direction}`));
			this.surface.add(addDisposableListener(handle, 'pointerdown', (event: PointerEvent) => {
				if (event.button !== 0 || this.maximized) { return; }
				const start = { left: frame.offsetLeft, top: frame.offsetTop, width: frame.offsetWidth, height: frame.offsetHeight };
				this.trackFrameDrag(handle, event, (dx, dy) => {
					const position = { left: start.left, top: start.top };
					if (horizontal) {
						const availableWidth = horizontal < 0 ? start.left + start.width : root.clientWidth - start.left;
						const maxWidth = Math.max(0, Math.min(root.clientWidth - 24, availableWidth - resizeHandleInset));
						this.width = Math.min(Math.max(Math.min(240, start.width), start.width + horizontal * dx), maxWidth);
						if (horizontal < 0) { position.left += start.width - this.width; }
					}
					if (vertical) {
						const availableHeight = vertical < 0 ? start.top + start.height : root.clientHeight - start.top;
						const maxHeight = Math.max(0, Math.min(root.clientHeight - 60, availableHeight - resizeHandleInset));
						this.height = Math.min(Math.max(Math.min(180, start.height), start.height + vertical * dy), maxHeight);
						if (vertical < 0) { position.top += start.height - this.height; }
					}
					this.position = position;
					layoutPanel();
				});
			}));
		}
		return { root, bind, layout: layoutPanel };
	}

	private clearSurface(): void {
		this.launcherStore.clear();
		this.floating?.bind(undefined);
		if (this.floating) { this.floating.root.hidden = true; }
		if (!this.opened) {
			this.floating = undefined;
			this.surface.clear();
		}
	}
}

registerWorkbenchContribution2(ProblemNotesContribution.ID, ProblemNotesContribution, WorkbenchPhase.BlockRestore);
