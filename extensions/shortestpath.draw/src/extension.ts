/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { DrawingFiles } from './drawingFiles';
import { DocumentAction, DraftSnapshot, DrawingEntry, FileAction, HostMessage, isClientMessage, isDraftSnapshot } from './protocol';
import { getDrawStrings } from './strings';
import { getDrawHtml } from './webviewHtml';
import { createEmbeddedDrawing } from './embeddedDrawing';

const pageType = 'shortestpath.draw';
const companionType = 'shortestpath.draw.companion';
let controller: SketchpadController | undefined;

class SketchpadController implements vscode.Disposable {
	private readonly panels = new Map<vscode.WebviewPanel, { initialized: boolean; canvasReady: boolean; actions: HostMessage[]; fileId?: string; disposables: vscode.Disposable[] }>();
	private readonly storage: DrawingFiles;
	private readonly strings = getDrawStrings(vscode.env.language);
	private loaded = false;
	private loading: Promise<void> | undefined;
	private pending: Promise<void> = Promise.resolve();
	private readonly embedded = new Set<{ folder: string; fileId?: string; post(message: HostMessage): void }>();

	constructor(private readonly context: vscode.ExtensionContext) {
		const root = vscode.workspace.workspaceFolders?.find(folder => folder.uri.scheme === 'file')?.uri;
		const previous = vscode.Uri.joinPath(context.storageUri ?? context.globalStorageUri, 'sketchpad').fsPath;
		const folder = root ? vscode.Uri.joinPath(root, '.shortestpath', 'drafts').fsPath : previous;
		this.storage = new DrawingFiles(folder, this.strings.defaultName, root && context.storageUri ? previous : undefined);
		context.subscriptions.push(vscode.commands.registerCommand('shortestpath.draw.entries', async () => {
			await this.ensureLoaded();
			return this.storage.state().entries;
		}));
		context.subscriptions.push(vscode.commands.registerCommand('shortestpath.draw.website', (id: string, action: 'read' | 'save' | 'reset', url?: string) => {
			const run = this.pending.then(async () => {
				await this.ensureLoaded();
				return this.storage.website(id, action, url);
			});
			this.pending = run.then(() => { }, () => { });
			return run;
		}));
		context.subscriptions.push(vscode.commands.registerCommand('shortestpath.draw.moveEntry', async (id: string, parent: string) => {
			const run = this.pending.then(async () => {
				await this.ensureLoaded();
				await this.storage.move(id, parent);
				await this.refreshExplorer();
			});
			this.pending = run.catch(() => { void vscode.window.showErrorMessage(this.strings.fileActionFailed); });
			await this.pending;
		}));
		for (const action of ['newFile', 'newFolder', 'openFile', 'rename', 'move', 'delete'] as const) {
			context.subscriptions.push(vscode.commands.registerCommand(`shortestpath.draw.${action}`, (entry?: DrawingEntry) => this.manageFiles(action, entry)));
		}
		for (const action of ['clear', 'import', 'export', 'openBeside', 'openMode'] as const) {
			context.subscriptions.push(vscode.commands.registerCommand(`shortestpath.draw.${action}`, (entry?: DrawingEntry) => this.manageDocument(action, entry)));
		}
	}

	async open(companion = false, fileId?: string, preserveFocus = false): Promise<void> {
		try { await this.ensureLoaded(); } catch { /* The panel reports the recoverable load error. */ }
		const id = fileId ?? (this.loaded ? this.storage.state().active : undefined);
		if (this.loaded && !id) { return this.manageFiles('newFile'); }
		if (this.loaded && id) { this.storage.snapshot(id); }
		const viewType = companion ? companionType : pageType;
		const column = companion ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
		const existing = [...this.panels].find(([panel, entry]) => panel.viewType === viewType && entry.fileId === id)?.[0];
		if (existing) { existing.reveal(column, preserveFocus); return; }
		const name = this.loaded ? this.storage.state().entries.find(entry => entry.id === id)!.name : this.strings.title;
		const panel = vscode.window.createWebviewPanel(viewType, name, { viewColumn: column, preserveFocus }, { enableScripts: true, retainContextWhenHidden: true });
		this.attach(panel, companion, id);
	}

	attach(panel: vscode.WebviewPanel, companion: boolean, fileId?: string): void {
		const entry = { initialized: false, canvasReady: false, actions: [] as HostMessage[], fileId, disposables: [] as vscode.Disposable[] };
		this.panels.set(panel, entry);
		panel.title = (this.loaded ? this.storage.state().entries.find(item => item.id === fileId)?.name : undefined) ?? this.strings.title;
		const resources = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
		const judger = vscode.extensions.getExtension('shortestpath.judger');
		const notes = judger && vscode.Uri.joinPath(judger.extensionUri, 'dist');
		panel.webview.options = { enableScripts: true, localResourceRoots: notes ? [resources, notes] : [resources] };
		entry.disposables.push(panel.onDidDispose(() => {
			this.panels.delete(panel);
			for (const disposable of entry.disposables) { disposable.dispose(); }
		}));
		entry.disposables.push(panel.onDidChangeViewState(event => {
			if (!event.webviewPanel.active || !entry.fileId) { return; }
			const run = this.pending.then(async () => {
				if (this.panels.has(panel) && this.storage.state().entries.some(item => item.id === entry.fileId)) { await this.storage.open(entry.fileId!); }
			});
			this.pending = run.catch(() => { void vscode.window.showErrorMessage(this.strings.fileActionFailed); });
		}));
		entry.disposables.push(vscode.window.onDidChangeActiveColorTheme(() => {
			void this.post(panel, { type: 'theme', theme: this.theme() });
		}));
		entry.disposables.push(panel.webview.onDidReceiveMessage((value: unknown) => {
			if (!isClientMessage(value)) { return; }
			const run = this.pending.then(async () => {
				// Persist an edit already received from an initialized panel even if
				// it closes while a previous write or native file dialog is pending.
				if (!this.panels.has(panel) && value.type !== 'save' && value.type !== 'markdown') { return; }
				if (value.type === 'ready') {
					try {
						await this.ensureLoaded();
						entry.fileId ??= this.storage.state().active;
						if (!entry.fileId) { panel.dispose(); return; }
						const snapshot = this.storage.snapshot(entry.fileId);
						entry.initialized = true;
						panel.title = this.storage.state().entries.find(item => item.id === entry.fileId)!.name;
						const markdown = this.storage.markdown(entry.fileId);
						await this.post(panel, { type: 'init', snapshot, fileId: entry.fileId, ...(markdown ? { markdown } : {}) });
					} catch { await this.post(panel, { type: 'init', error: this.strings.loadFailed }); }
					return;
				}
				if (!entry.initialized || value.type === 'selectDrawing') { return; }
				if (value.type === 'canvasReady') {
					if (value.fileId !== entry.fileId) { return; }
					entry.canvasReady = true;
					for (const action of entry.actions.splice(0)) { await this.post(panel, action); }
					return;
				}
				if (value.type === 'files') { await this.post(panel, { type: 'files', state: this.storage.state() }); return; }
				if (value.fileId !== undefined && value.fileId !== entry.fileId) { return; }
				if (!this.storage.state().entries.some(item => item.id === entry.fileId)) { return; }
				if (value.type === 'markdown') {
					await this.saveMarkdown(entry.fileId!, value.value, panel);
					return;
				}
				if (value.type === 'fileAction') {
					await this.save(value.snapshot, panel, entry.fileId);
					try { await this.fileAction(value.action, value.id); }
					catch { void vscode.window.showErrorMessage(this.strings.fileActionFailed); }
					return;
				}
				if (value.type === 'save') {
					try {
						await this.save(value.snapshot, panel, entry.fileId);
						await this.post(panel, { type: 'saved', revision: value.revision });
					} catch { await this.post(panel, { type: 'saved', revision: value.revision, error: this.strings.saveFailed }); }
					return;
				}
				if (value.type === 'export') { await this.exportDrawing(value.data, value.format); return; }
				await this.save(value.snapshot, panel, entry.fileId);
				if (value.type === 'openBeside') {
					await vscode.commands.executeCommand('shortestpath.mode.solve');
					await this.open(true, entry.fileId);
				} else if (value.type === 'openMode') {
					await this.storage.open(entry.fileId!);
					await this.open(false, entry.fileId);
					await vscode.commands.executeCommand('shortestpath.mode.draw');
				} else if (value.type === 'clear') {
					const confirmed = await vscode.window.showWarningMessage(this.strings.clearPrompt, { modal: true }, this.strings.clearAction);
					if (confirmed === this.strings.clearAction) {
						await this.save({ scene: '{"type":"excalidraw","version":2,"elements":[],"appState":{},"files":{}}', library: value.snapshot.library }, undefined, entry.fileId);
					}
				} else if (value.type === 'import') {
					await this.importDrawing(value.snapshot.library, entry.fileId!);
				}
			});
			this.pending = run.catch(error => {
				console.error('Sketchpad action failed', error);
				void vscode.window.showErrorMessage(this.strings.actionFailed);
			});
			return this.pending;
		}));
		panel.webview.html = getDrawHtml({ notesRoot: notes && panel.webview.asWebviewUri(notes).toString(), resourceRoot: panel.webview.asWebviewUri(resources).toString(), cspSource: panel.webview.cspSource, language: vscode.env.language, theme: this.theme(), companion, title: this.strings.title, nonce: randomUUID() });
	}

	private async ensureLoaded(): Promise<void> {
		if (this.loaded) { return; }
		this.loading ??= this.storage.load().then(() => { this.loaded = true; });
		try { await this.loading; } finally { this.loading = undefined; }
	}

	private async manageDocument(action: DocumentAction, target?: DrawingEntry): Promise<void> {
		try {
			await this.ensureLoaded();
			if (target?.kind === 'folder') { return; }
			const active = [...this.panels].find(([panel]) => panel.active);
			const fileId = target?.kind === 'file' ? target.id : active?.[1].fileId;
			if (!fileId || !this.storage.state().entries.some(entry => entry.id === fileId && entry.kind === 'file')) { return; }
			const message: Extract<HostMessage, { type: 'documentAction' }> = { type: 'documentAction', action };
			let format: 'excalidraw' | 'svg' | 'png' | undefined;
			if (action === 'export') {
				format = (await vscode.window.showQuickPick([
					{ label: this.strings.drawing, id: 'excalidraw' as const },
					{ label: this.strings.image, id: 'png' as const },
					{ label: this.strings.vector, id: 'svg' as const },
				], { title: this.strings.exportTitle }))?.id;
				if (!format) { return; }
			}
			let selected = [...this.panels].find(([panel, entry]) => entry.fileId === fileId && panel.active)
				?? [...this.panels].find(([, entry]) => entry.fileId === fileId);
			if (!selected) {
				await this.open(false, fileId, true);
				selected = [...this.panels].find(([, entry]) => entry.fileId === fileId);
			}
			if (!selected) { return; }
			const [panel, entry] = selected;
			const request = { ...message, format };
			if (entry.canvasReady) { await this.post(panel, request); }
			else { entry.actions.push(request); panel.reveal(undefined, true); }
		} catch (error) {
			console.error('Sketchpad action failed', error);
			void vscode.window.showErrorMessage(this.strings.actionFailed);
		}
	}

	private async refreshExplorer(): Promise<void> {
		await vscode.commands.executeCommand('_shortestpath.updateDrafts', this.storage.state().entries);
	}

	private async manageFiles(action: FileAction, target?: DrawingEntry): Promise<void> {
		const selected = target ?? await vscode.commands.executeCommand<DrawingEntry | string | undefined>('_shortestpath.draftSelection');
		if (typeof selected === 'string' && action === 'delete') {
			await vscode.commands.executeCommand('judger.deleteProblemNotes', selected);
			return;
		}
		const entry = typeof selected === 'string' ? undefined : selected;
		const id = action === 'newFile' || action === 'newFolder' ? entry?.kind === 'folder' ? entry.id : entry?.parent ?? '' : entry?.id;
		if (id === undefined) { return; }
		const panel = [...this.panels].find(([panel, entry]) => panel.active && entry.initialized)?.[0] ?? [...this.panels].find(([, entry]) => entry.initialized)?.[0];
		if (panel) {
			// Ask the live canvas to flush its latest edit before any native tree action.
			const state = this.panels.get(panel)!;
			const request: HostMessage = { type: 'fileAction', action, id };
			if (state.canvasReady) { await this.post(panel, request); }
			else { state.actions.push(request); }
			return;
		}
		const run = this.pending.then(async () => {
			await this.ensureLoaded();
			await this.fileAction(action, id);

		});
		this.pending = run.catch(() => { void vscode.window.showErrorMessage(this.strings.fileActionFailed); });
		await this.pending;
	}

	private theme(): 'light' | 'dark' {
		return vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light || vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrastLight ? 'light' : 'dark';
	}

	private async post(panel: vscode.WebviewPanel, message: HostMessage): Promise<void> {
		const entry = this.panels.get(panel);
		if (entry) {
			if (message.type === 'init' || message.type === 'replace') { entry.canvasReady = false; }
			await panel.webview.postMessage(message);
		}
	}

	createEmbeddedDrawing(folder: string, post: (message: HostMessage) => void, language: string, fileId?: string) {
		const local = createEmbeddedDrawing(folder, post, language);
		const entry = { folder, fileId, post };
		this.embedded.add(entry);
		return {
			get fileId() { return entry.fileId; },
			dispose: () => this.embedded.delete(entry),
			handleMessage: async (message: unknown) => {
				if (!isClientMessage(message)) { return; }
				if (message.type === 'ready' || message.type === 'selectDrawing') {
					if (message.type === 'selectDrawing' && message.fileId !== entry.fileId) { return; }
					const id = message.type === 'ready' ? entry.fileId : message.id || undefined;
					try {
						await this.ensureLoaded();
						await this.pending;
						post({ type: 'files', state: this.storage.state() });
						if (id) {
							const snapshot = this.storage.snapshot(id);
							entry.fileId = id;
							post({ type: 'init', snapshot, fileId: id, markdown: this.storage.markdown(id) });
							return;
						}
					} catch { void vscode.window.showErrorMessage(this.strings.loadFailed); }
					entry.fileId = undefined;
					await local.handleMessage({ type: 'ready' });
				} else if (message.type === 'markdown' && entry.fileId && message.fileId === entry.fileId) {
					const id = entry.fileId;
					this.pending = this.pending.then(() => this.saveMarkdown(id, message.value, post))
						.catch(() => { void vscode.window.showErrorMessage(this.strings.saveFailed); });
					await this.pending;
				} else if (message.type === 'save' && message.fileId === entry.fileId) {
					if (!entry.fileId) {
						if (await local.handleMessage(message)) {
							for (const peer of this.embedded) {
								if (peer !== entry && !peer.fileId && peer.folder === folder) {
									peer.post({ type: 'replace', snapshot: message.snapshot });
								}
							}
						}
						return;
					}
					const id = entry.fileId;
					this.pending = this.pending.then(async () => {
						this.storage.snapshot(id);
						await this.save(message.snapshot, undefined, id, post);
						post({ type: 'saved', revision: message.revision });
					}).catch(() => post({ type: 'saved', revision: message.revision, error: this.strings.saveFailed }));
					await this.pending;
				}
			},
		};
	}

	private async saveMarkdown(fileId: string, value: string, sender: vscode.WebviewPanel | ((message: HostMessage) => void)): Promise<void> {
		if ((this.storage.markdown(fileId) ?? '') === value) { return; }
		await this.storage.saveMarkdown(fileId, value);
		const message = { type: 'syncMarkdown', value, fileId } as const;
		for (const entry of this.embedded) {
			if (entry.fileId === fileId && entry.post !== sender) { entry.post(message); }
		}
		for (const [panel, entry] of this.panels) {
			if (entry.fileId === fileId && panel !== sender) { await this.post(panel, message); }
		}
	}

	private async save(snapshot: DraftSnapshot, source?: vscode.WebviewPanel, fileId = source ? this.panels.get(source)?.fileId : this.storage.state().active, sender?: (message: HostMessage) => void): Promise<void> {
		if (!fileId || !this.storage.state().entries.some(entry => entry.id === fileId)) { return; }
		const previous = this.storage.snapshot(fileId);
		if (previous?.scene === snapshot.scene && previous?.library === snapshot.library) { return; }
		await this.storage.save(snapshot, fileId);
		for (const entry of this.embedded) {
			if (entry.fileId === fileId && entry.post !== sender) { entry.post({ type: 'replace', snapshot, fileId }); }
		}
		await Promise.all([...this.panels].filter(([panel, entry]) => panel !== source && entry.initialized && entry.fileId === fileId).map(([panel]) => this.post(panel, { type: 'replace', snapshot, fileId })));
	}

	private async fileAction(action: FileAction, id: string): Promise<void> {
		const state = this.storage.state();
		const entry = state.entries.find(entry => entry.id === id);
		let switched = false;
		if (action === 'newFile' || action === 'newFolder' || action === 'rename') {
			const parent = action === 'rename' ? entry?.parent : id;
			if (parent === undefined) { return; }
			const editing: DrawingEntry | undefined = action === 'rename' ? entry : { id: randomUUID(), parent, name: '', kind: action === 'newFolder' ? 'folder' : 'file' };
			if (!editing) { return; }
			const invalidNames = state.entries.filter(item => item.parent === parent && item.id !== editing.id).map(item => item.name.toLowerCase());
			const name = await vscode.commands.executeCommand<string | undefined>('_shortestpath.editDraft', editing, invalidNames, this.strings.invalidName);
			if (name === undefined) { return; }
			if (action === 'rename') { await this.storage.rename(id, name); }
			else { await this.storage.create(id, name, editing.kind); switched = action === 'newFile'; }
		} else if (action === 'openFile') { await this.storage.open(id); switched = true; }
		else if (action === 'delete') {
			if (await vscode.window.showWarningMessage(this.strings.deletePrompt, { modal: true }, this.strings.delete) !== this.strings.delete) { return; }
			switched = await this.storage.remove(id);
		} else if (action === 'move') {
			if (!entry) { return; }
			const folderPath = (folder: string): string => {
				const names: string[] = [];
				while (folder) { const ancestor = state.entries.find(item => item.id === folder)!; names.unshift(ancestor.name); folder = ancestor.parent; }
				return names.join(' / ');
			};
			const destinations = [{ label: this.strings.root, id: '' }, ...state.entries.filter(item => item.kind === 'folder').filter(item => {
				for (let parent = item.id; parent; parent = state.entries.find(item => item.id === parent)!.parent) { if (parent === id) { return false; } }
				return true;
			}).map(item => ({ label: folderPath(item.id), id: item.id }))];
			const destination = await vscode.window.showQuickPick(destinations, { placeHolder: this.strings.folderPrompt });
			if (!destination) { return; }
			await this.storage.move(id, destination.id);
		}
		const current = this.storage.state();
		for (const embedded of this.embedded) {
			embedded.post({ type: 'files', state: current });
		}
		for (const [panel, entry] of [...this.panels]) {
			const file = current.entries.find(item => item.id === entry.fileId);
			if (!file) { panel.dispose(); }
			else { panel.title = file.name; }
		}
		if (switched && action !== 'delete') { await this.open(false, current.active); }

		await this.refreshExplorer();
		await Promise.all([...this.panels].filter(([, entry]) => entry.initialized).map(([panel]) => this.post(panel, { type: 'files', state: this.storage.state() })));
	}

	private async importDrawing(library: string, fileId: string): Promise<void> {
		const files = await vscode.window.showOpenDialog({ title: this.strings.importTitle, canSelectMany: false, filters: { [this.strings.drawing]: ['excalidraw', 'json'] } });
		if (!files?.length) { return; }
		const snapshot = { scene: Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString('utf8'), library };
		if (!isDraftSnapshot(snapshot)) { throw new Error(this.strings.importFailed); }
		const confirmed = await vscode.window.showWarningMessage(this.strings.importPrompt, { modal: true }, this.strings.importAction);
		if (confirmed === this.strings.importAction) { await this.save(snapshot, undefined, fileId); }
	}

	private async exportDrawing(data: string, format: 'excalidraw' | 'svg' | 'png'): Promise<void> {
		const label = format === 'png' ? this.strings.image : format === 'svg' ? this.strings.vector : this.strings.drawing;
		const uri = await vscode.window.showSaveDialog({ title: this.strings.exportTitle, defaultUri: vscode.Uri.joinPath(this.context.storageUri ?? this.context.globalStorageUri, `draft.${format}`), filters: { [label]: [format] } });
		if (uri) { await vscode.workspace.fs.writeFile(uri, format === 'png' ? Buffer.from(data, 'base64') : Buffer.from(data, 'utf8')); }
	}

	async restoreTabs(ids: readonly string[]): Promise<void> {
		await this.ensureLoaded();
		for (const id of ids) {
			if (this.storage.state().entries.some(entry => entry.kind === 'file' && entry.id === id)) { await this.open(false, id, true); }
		}
	}

	async restore(panel: vscode.WebviewPanel, companion: boolean, fileId?: string): Promise<void> {
		await this.ensureLoaded();
		const id = fileId && this.storage.state().entries.some(entry => entry.id === fileId && entry.kind === 'file') ? fileId : this.storage.state().active;
		if (!id) { panel.dispose(); return; }
		this.attach(panel, companion, id);
	}

	async flush(): Promise<void> { await this.pending; }

	dispose(): void {
		for (const panel of [...this.panels.keys()]) { panel.dispose(); }
	}
}

export function activate(context: vscode.ExtensionContext) {
	controller = new SketchpadController(context);
	context.subscriptions.push(controller);
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.draw.open', () => controller!.open()));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.draw.restoreTabs', (ids: unknown) => { if (Array.isArray(ids) && ids.every(id => typeof id === 'string')) { return controller!.restoreTabs(ids); } return undefined; }));
	for (const viewType of [pageType, companionType]) {
		context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(viewType, { async deserializeWebviewPanel(panel, state: { fileId?: string } | undefined) { await controller!.restore(panel, viewType === companionType, state?.fileId); } }));
	}
	return { createEmbeddedDrawing: controller.createEmbeddedDrawing.bind(controller) };
}

export async function deactivate(): Promise<void> { await controller?.flush(); }
