/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../browser/media/problemNotes.css';
import { $, addDisposableListener, append, EventType } from '../../../../base/browser/dom.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { isEqual } from '../../../../base/common/resources.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import { getNLSLanguage, localize } from '../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { FileOperation, IFileService } from '../../../../platform/files/common/files.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { WebviewInput } from '../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../webviewPanel/browser/webviewWorkbenchService.js';

interface NotesEntry {
	readonly input: WebviewInput;
	readonly store: DisposableStore;
	resource: URI;
	source?: EditorInput;
	width: number;
	height: number;
	maximized: boolean;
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
		this.entries.delete(this.key(entry.resource));
		entry.store.dispose();
		// Remove the visible surface before disposing the webview and notifying its owner.
		this.surface.clear();
		this.anchor = undefined;
		try {
			if (this.claimed === entry.input) { this.claimed = undefined; }
			entry.input.webview.release(this);
			entry.input.dispose();
		} finally {
			this.refresh(true);
		}
	}

	constructor(
		@IEditorService private readonly editors: IEditorService,
		@ICommandService private readonly commands: ICommandService,
		@IWebviewWorkbenchService webviews: IWebviewWorkbenchService,
		@ICodeEditorService private readonly codeEditors: ICodeEditorService,
		@IFileService fileService: IFileService,
		@IUriIdentityService private readonly uriIdentity: IUriIdentityService,
	) {
		super();
		this._register(CommandsRegistry.registerCommand('shortestpath.problemNotes.toggleMaximize', (_accessor, sourcePath: string) => {
			const entry = this.entries.get(this.key(URI.file(sourcePath)));
			if (!entry) { return false; }
			entry.maximized = !entry.maximized;
			entry.layout?.();
			return entry.maximized;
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
			getActiveWebview: () => this.entry(this.current)?.input,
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
				const entry: NotesEntry = { input, store, resource: source.resource, width: 540, height: 480, maximized: false };
				this.entries.set(this.key(entry.resource), entry);
				store.add(input.onWillDispose(() => { this.entries.delete(this.key(entry.resource)); store.dispose(); this.refresh(true); }));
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

	private refresh(force = false): void {
		const input = this.editors.activeEditor;
		const pane = this.editors.activeEditorPane;
		const container = pane instanceof EditorPane ? pane.getContainer() : undefined;
		// Active-webview updates must not replace live buttons between press and release.
		if (!force && input === this.current && container === this.host && this.root?.isConnected) { return; }
		this.claimed?.webview.release(this);
		this.claimed = undefined;
		this.surface.clear();
		this.anchor = undefined;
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
		this.surface.add(sourceEditor.onDidLayoutChange(layout));
		const hostObserver = new mainWindow.ResizeObserver(layout);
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
			const layoutPanel = () => {
				layout();
				frame.classList.toggle('maximized', entry.maximized);
				frame.style.width = entry.maximized ? '100%' : `${entry.width}px`;
				frame.style.height = entry.maximized ? '100%' : `${entry.height}px`;
				entry.input.webview.container.style.borderRadius = entry.maximized ? '0' : '8px';
			};
			entry.layout = layoutPanel;
			this.surface.add({ dispose: () => { if (entry.layout === layoutPanel) { entry.layout = undefined; } } });
			layoutPanel();
			this.anchor = append(frame, $('.shortestpath-notes-webview'));
			entry.input.claim(this, mainWindow, undefined);
			this.claimed = entry.input;
			entry.input.webview.setAnchorElement(this.anchor);
			const anchor = this.anchor;
			const observer = new mainWindow.ResizeObserver(() => entry.input.webview.setAnchorElement(anchor));
			observer.observe(frame);
			this.surface.add({ dispose: () => observer.disconnect() });
			for (const direction of ['top', 'left', 'corner']) {
				const handle = append(frame, $(`.shortestpath-notes-resize.${direction}`));
				this.surface.add(addDisposableListener(handle, 'pointerdown', (event: PointerEvent) => {
					if (event.button !== 0 || entry.maximized) { return; }
					event.preventDefault();
					event.stopPropagation();
					const start = frame.getBoundingClientRect();
					const startX = event.clientX;
					const startY = event.clientY;
					handle.setPointerCapture(event.pointerId);
					const drag = new DisposableStore();
					this.surface.add(drag);
					drag.add(addDisposableListener(handle, 'pointermove', (move: PointerEvent) => {
						if (direction !== 'top') {
							entry.width = Math.min(Math.max(240, start.width + startX - move.clientX), Math.max(0, root.clientWidth - 24));
							frame.style.width = `${entry.width}px`;
						}
						if (direction !== 'left') {
							entry.height = Math.min(Math.max(180, start.height + startY - move.clientY), Math.max(0, root.clientHeight - 60));
							frame.style.height = `${entry.height}px`;
						}
						entry.input.webview.setAnchorElement(anchor);
					}));
					drag.add(addDisposableListener(handle, 'lostpointercapture', () => drag.dispose()));
					drag.add(addDisposableListener(handle, 'pointerup', (up: PointerEvent) => handle.releasePointerCapture(up.pointerId)));
					drag.add(addDisposableListener(handle, 'pointercancel', () => drag.dispose()));
				}));
			}
		}
		this.changed.fire();
	}
}

registerWorkbenchContribution2(ProblemNotesContribution.ID, ProblemNotesContribution, WorkbenchPhase.BlockRestore);
