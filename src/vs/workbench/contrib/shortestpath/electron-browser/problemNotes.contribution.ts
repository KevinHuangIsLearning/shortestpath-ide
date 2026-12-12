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
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { FileOperation, IFileService } from '../../../../platform/files/common/files.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IStorageService, StorageScope, StorageTarget, WillSaveStateReason } from '../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorGroupsService, IEmbeddedEditorPart } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { BrowserEditorInput } from '../../browserView/common/browserEditorInput.js';
import { IBrowserViewWorkbenchService } from '../../browserView/common/browserView.js';
import { BrowserInlineAddressContext } from '../../browserView/electron-browser/widgets/browserUrlBarWidget.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';
import { isRestorableBrowserUrl } from '../common/shortestPathMode.js';

const websiteSetting = 'shortestpath.problemNotes.defaultWebsite';
const websiteStoragePrefix = 'shortestpath.problemNotes.website:';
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

interface NotesEntry {
	readonly input: WebviewInput;
	readonly store: DisposableStore;
	resource: URI;
	source?: EditorInput;
	width: number;
	height: number;
	position?: { left: number; top: number };
	maximized: boolean;
	tab: NotesTab;
	webviewReady?: boolean;
	website?: { container: HTMLElement; part: IEmbeddedEditorPart };
	layout?: () => void;
}

/** Hosts one note overlay per source tab without replacing the source editor. */
class ProblemNotesContribution extends Disposable {
	static readonly ID = 'shortestpath.problemNotes';
	private readonly changed = this._register(new Emitter<void>());
	private readonly entries = new Map<string, NotesEntry>();
	private readonly surface = this._register(new DisposableStore());
	private current?: EditorInput;
	private claimed?: WebviewInput;
	private anchor?: HTMLElement;
	private host?: HTMLElement;
	private root?: HTMLElement;
	private readonly buttonPositions = new WeakMap<EditorInput, { left: number; top: number }>();

	private key(resource: URI): string {
		return this.uriIdentity.extUri.getComparisonKey(resource);
	}

	private websiteKey(entry: NotesEntry): string {
		return websiteStoragePrefix + this.key(entry.resource);
	}

	private saveWebsite(entry: NotesEntry): void {
		const input = entry.website?.part.activeGroup.activeEditor;
		if (input instanceof BrowserEditorInput) {
			const url = input.model?.url ?? '';
			this.storage.store(this.websiteKey(entry), isRestorableBrowserUrl(url) ? url : '', StorageScope.WORKSPACE, StorageTarget.MACHINE);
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

	private close(input: EditorInput): void {
		const entry = this.entry(input);
		if (!entry) { return; }
		if (!entry.webviewReady) {
			entry.input.dispose();
			return;
		}
		void entry.input.webview.postMessage({ type: 'closeNotes' }).then(delivered => {
			if (!delivered) { entry.input.dispose(); }
		}, () => entry.input.dispose());
	}

	private showNotesTab(entry: NotesEntry): void {
		if (entry.webviewReady && entry.tab !== 'website') {
			void entry.input.webview.postMessage({ type: 'showNotesTab', tab: entry.tab }).catch(onUnexpectedError);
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
	) {
		super();
		this._register(this.storage.onWillSaveState(event => {
			if (event.reason === WillSaveStateReason.SHUTDOWN) {
				for (const entry of this.entries.values()) { this.saveWebsite(entry); }
			}
		}));
		this._register({
			dispose: () => {
				for (const entry of this.entries.values()) {
					entry.store.dispose();
					entry.input.dispose();
				}
				this.entries.clear();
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
			shouldOpenEditor: input => {
				if (input.webview.providedViewType !== 'shortestpath.problemNotes') { return true; }
				const source = this.editors.activeEditor;
				if (!source?.resource || source.resource.scheme !== 'file') { input.dispose(); return false; }
				this.entry(source)?.input.dispose();
				const store = new DisposableStore();
				const entry: NotesEntry = { input, store, resource: source.resource, width: 540, height: 480, maximized: false, tab: 'markdown' };
				this.entries.set(this.key(entry.resource), entry);
				store.add(input.webview.onMessage(({ message }) => {
					if (message?.type === 'ready') {
						entry.webviewReady = true;
						this.showNotesTab(entry);
					}
				}));
				store.add(input.webview.onFatalError(() => { entry.webviewReady = false; }));
				store.add(input.onWillDispose(() => {
					this.saveWebsite(entry);
					const wasCurrent = entry === this.entry(this.current);
					this.entries.delete(this.key(entry.resource));
					if (wasCurrent) { this.clearSurface(); }
					store.dispose();
					if (wasCurrent) { this.refresh(); }
				}));
				this.bindSource(entry, source);
				this.refresh(true);
				return false;
			}
		}));
		this._register(fileService.onDidRunOperation(event => {
			if (!event.isOperation(FileOperation.MOVE)) { return; }
			const extUri = this.uriIdentity.extUri;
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

	private ensureWebsite(entry: NotesEntry, container: HTMLElement): void {
		entry.website ??= (() => {
			const part = entry.store.add(this.editorGroups.createEmbeddedEditorPart(container));
			entry.store.add(part.enforcePartOptions({ showTabs: 'none', enablePreview: false, editorActionsLocation: 'hidden' }));
			BrowserInlineAddressContext.bindTo(part.activeGroup.scopedContextKeyService).set(true);
			part.activeGroup.lock(true);
			return { container, part };
		})();
		const group = entry.website.part.activeGroup;
		if (group.activeEditor) { return; }
		void this.editors.openEditor(this.createWebsite(entry), { pinned: true, preserveFocus: true }, group).catch(onUnexpectedError);
	}

	private createWebsite(entry: NotesEntry): BrowserEditorInput {
		const saved = this.storage.get(this.websiteKey(entry), StorageScope.WORKSPACE);
		const configured = this.configuration.getValue<string>(websiteSetting);
		const url = saved ?? (typeof configured === 'string' ? parseWebsite(configured) : undefined);
		const input = entry.store.add(this.browsers.getOrCreateLazy({ id: generateUuid() }, {
			owner: { type: 'user' }, session: { scope: BrowserViewStorageScope.Global },
		}));
		if (url) {
			// The model starts empty so closing mid-navigation cannot save the launch URL.
			entry.store.add(input.onceModelResolves(() => input.navigate(url)));
		}
		return input;
	}

	private async resetWebsite(entry: NotesEntry): Promise<void> {
		const group = entry.website?.part.activeGroup;
		const editor = group?.activeEditor;
		if (!group || !(editor instanceof BrowserEditorInput)) { return; }
		this.storage.remove(this.websiteKey(entry), StorageScope.WORKSPACE);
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
		if (this.entry(this.current)?.website?.part.groups.includes(this.editorGroups.activeGroup)) { return; }
		const input = this.editors.activeEditor;
		const pane = this.editors.activeEditorPane;
		const container = pane instanceof EditorPane ? pane.getContainer() : undefined;
		// Active-webview updates must not replace live buttons between press and release.
		if (!force && input === this.current && container === this.host && this.root?.isConnected) { return; }
		this.clearSurface();
		this.current = input;
		this.host = container;
		this.root = undefined;
		if (!input?.resource || input.isDisposed() || input.resource.scheme !== 'file' || !container) { this.changed.fire(); return; }
		const sourceEditor = this.codeEditors.listCodeEditors().find(editor => {
			const node = editor.getDomNode();
			return node && container.contains(node) && isEqual(editor.getModel()?.uri, input.resource);
		});
		const codeNode = sourceEditor?.getDomNode();
		if (!sourceEditor || !codeNode) { this.changed.fire(); return; }
		container.classList.add('shortestpath-notes-host');
		this.surface.add({ dispose: () => container.classList.remove('shortestpath-notes-host') });
		const root = this.root = append(container, $('.shortestpath-notes-surface'));
		this.surface.add({ dispose: () => root.remove() });
		const button = append(root, $('button.shortestpath-notes-entry')) as HTMLButtonElement;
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
			const maximized = this.entry(input)?.maximized;
			root.style.left = `${maximized ? 0 : codeBounds.left - hostBounds.left}px`;
			root.style.top = `${maximized ? 0 : codeBounds.top - hostBounds.top}px`;
			root.style.width = `${maximized ? container.clientWidth : codeBounds.width}px`;
			root.style.height = `${maximized ? container.clientHeight : codeBounds.height}px`;
			const info = sourceEditor.getLayoutInfo();
			const saved = this.buttonPositions.get(input);
			const left = saved?.left ?? (info.minimap.minimapWidth >= 30
				? info.minimap.minimapLeft + (info.minimap.minimapWidth - 30) / 2
				: info.width - info.verticalScrollbarWidth - 36);
			const top = saved?.top ?? info.height - info.horizontalScrollbarHeight - 38;
			button.style.left = `${Math.max(0, Math.min(left, codeBounds.width - 30))}px`;
			button.style.top = `${Math.max(0, Math.min(top, codeBounds.height - 30))}px`;
		};
		const relayout = () => (this.entry(input)?.layout ?? layout)();
		this.surface.add(sourceEditor.onDidLayoutChange(relayout));
		const hostObserver = new mainWindow.ResizeObserver(relayout);
		hostObserver.observe(container);
		this.surface.add({ dispose: () => hostObserver.disconnect() });
		layout();
		this.surface.add(addDisposableListener(button, 'pointerdown', (event: PointerEvent) => {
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
			this.surface.add(drag);
			drag.add(addDisposableListener(button, 'pointermove', (move: PointerEvent) => {
				const dx = move.clientX - startX;
				const dy = move.clientY - startY;
				if (!moved && Math.hypot(dx, dy) < 4) { return; }
				moved = true;
				this.buttonPositions.set(input, {
					left: Math.max(0, Math.min(left + dx, root.clientWidth - 30)),
					top: Math.max(0, Math.min(top + dy, root.clientHeight - 30)),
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
		this.surface.add(addDisposableListener(button, EventType.CLICK, event => {
			event.preventDefault();
			event.stopPropagation();
			if (Date.now() < ignoreClickUntil) { return; }
			const entry = this.entry(input);
			if (entry) { this.close(input); }
			else { void this.commands.executeCommand('judger.openProblemNotes', input.resource!.fsPath); }
		}));
		const entry = this.entry(input);
		if (entry) {
			this.bindSource(entry, input);
			const frame = append(root, $('.shortestpath-notes-frame'));
			const toolbar = append(frame, $('.shortestpath-notes-toolbar'));
			append(toolbar, $('.shortestpath-notes-drag')).textContent = label;
			const addButton = (icon: ThemeIcon, title: string, run: () => void) => {
				const control = append(toolbar, $('button' + ThemeIcon.asCSSSelector(icon), { type: 'button', title, 'aria-label': title })) as HTMLButtonElement;
				this.surface.add(addDisposableListener(control, EventType.CLICK, run));
				return control;
			};
			const notesContainer = append(frame, $('.shortestpath-notes-webview'));
			const browserContainer = append(frame, entry.website?.container ?? $('.shortestpath-notes-browser'));
			const updateContentLayout = () => {
				// Clipping the overlay at the frame would put it behind the frame's own stacking context.
				if (this.anchor) { entry.input.webview.setAnchorElement(this.anchor); }
				if (entry.tab === 'website' && entry.website) {
					const bounds = browserContainer.getBoundingClientRect();
					entry.website.part.layout(bounds.width, bounds.height, bounds.top, bounds.left);
					entry.website.part.setVisible(bounds.width > 0 && bounds.height > 0);
				}
			};
			const layoutPanel = () => {
				layout();
				frame.classList.toggle('maximized', entry.maximized);
				frame.style.width = entry.maximized ? '100%' : `${entry.width}px`;
				frame.style.height = entry.maximized ? '100%' : `${entry.height}px`;
				const position = !entry.maximized ? entry.position : undefined;
				frame.style.left = position ? `${Math.max(resizeHandleInset, Math.min(position.left, root.clientWidth - frame.offsetWidth - resizeHandleInset))}px` : '';
				frame.style.top = position ? `${Math.max(resizeHandleInset, Math.min(position.top, root.clientHeight - frame.offsetHeight - resizeHandleInset))}px` : '';
				frame.classList.toggle('positioned', !!position);
				updateContentLayout();
			};
			const contentButtons = new Map<NotesTab, HTMLButtonElement>();
			const updateContent = () => {
				for (const [tab, control] of contentButtons) { control.setAttribute('aria-pressed', String(entry.tab === tab)); }
				const showWebsite = entry.tab === 'website';
				notesContainer.hidden = showWebsite;
				browserContainer.hidden = !showWebsite;
				resetButton.hidden = !showWebsite;
				if (showWebsite) {
					this.claimed?.webview.release(this);
					this.claimed = this.anchor = undefined;
					this.ensureWebsite(entry, browserContainer);
				} else {
					entry.website?.part.setVisible(false);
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
					if (entry.tab === tab) { return; }
					entry.tab = tab;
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
			const resetButton = addButton(Codicon.discard, chinese ? '重置速记网页' : localize('problemNotes.resetWebsite', "Reset Notes Website"), () => { void this.resetWebsite(entry).catch(onUnexpectedError); });
			// allow-any-unicode-next-line
			addButton(Codicon.screenFull, chinese ? '切换速记最大化' : localize('problemNotes.maximize', "Toggle Notes Maximization"), () => {
				entry.maximized = !entry.maximized;
				layoutPanel();
			});
			// allow-any-unicode-next-line
			addButton(Codicon.close, chinese ? '关闭速记' : localize('problemNotes.close', "Close Notes"), () => this.close(input));
			entry.layout = layoutPanel;
			this.surface.add({
				dispose: () => {
					if (entry.layout === layoutPanel) { entry.layout = undefined; }
					if (!entry.input.isDisposed()) { entry.website?.part.setVisible(false); }
				}
			});
			updateContent();
			const observer = new mainWindow.ResizeObserver(updateContentLayout);
			observer.observe(frame);
			this.surface.add({ dispose: () => observer.disconnect() });
			this.surface.add(addDisposableListener(toolbar, 'pointerdown', (event: PointerEvent) => {
				if (event.button !== 0 || entry.maximized || event.target instanceof mainWindow.HTMLButtonElement) { return; }
				const left = frame.offsetLeft;
				const top = frame.offsetTop;
				this.trackFrameDrag(toolbar, event, (dx, dy) => {
					entry.position = {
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
					if (event.button !== 0 || entry.maximized) { return; }
					const start = { left: frame.offsetLeft, top: frame.offsetTop, width: frame.offsetWidth, height: frame.offsetHeight };
					this.trackFrameDrag(handle, event, (dx, dy) => {
						const position = { left: start.left, top: start.top };
						if (horizontal) {
							const availableWidth = horizontal < 0 ? start.left + start.width : root.clientWidth - start.left;
							const maxWidth = Math.max(0, Math.min(root.clientWidth - 24, availableWidth - resizeHandleInset));
							entry.width = Math.min(Math.max(Math.min(240, start.width), start.width + horizontal * dx), maxWidth);
							if (horizontal < 0) { position.left += start.width - entry.width; }
						}
						if (vertical) {
							const availableHeight = vertical < 0 ? start.top + start.height : root.clientHeight - start.top;
							const maxHeight = Math.max(0, Math.min(root.clientHeight - 60, availableHeight - resizeHandleInset));
							entry.height = Math.min(Math.max(Math.min(180, start.height), start.height + vertical * dy), maxHeight);
							if (vertical < 0) { position.top += start.height - entry.height; }
						}
						entry.position = position;
						layoutPanel();
					});
				}));
			}
		}
		this.changed.fire();
	}

	private clearSurface(): void {
		this.claimed?.webview.release(this);
		this.claimed = undefined;
		this.anchor = undefined;
		this.surface.clear();
	}
}

registerWorkbenchContribution2(ProblemNotesContribution.ID, ProblemNotesContribution, WorkbenchPhase.BlockRestore);
