/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { getProblemDirectory } from './parser';
import { DRAWING_DIRECTORY, MANIFEST_FILE, NOTES_FILE } from './storageLayout';
import { SourceRename } from './sourceLifecycle';

interface EmbeddedDrawing {
	handleMessage(message: unknown): Promise<void>;
	dispose(): void;
	readonly fileId?: string;
}
interface DrawApi {
	createEmbeddedDrawing(folder: string, post: (message: object) => void, language: string, fileId?: string): EmbeddedDrawing;
}

async function statIfExists(file: string) {
	return fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'ENOENT') { return undefined; }
		throw error;
	});
}

/**
 * Notes live inside the problem directory, so a source rename has to carry that
 * directory along. When a problem record exists its own lifecycle already moves
 * the whole directory, and this must not create the destination first.
 */
async function relocateNotesOnly(from: string, to: string): Promise<void> {
	if (from === to || await statIfExists(path.join(from, MANIFEST_FILE))) { return; }
	if (!(await statIfExists(from)) || await statIfExists(to)) { return; }
	await fs.mkdir(path.dirname(to), { recursive: true });
	await fs.rename(from, to);
}

async function visitRenamedSources(rename: SourceRename, visit: (oldPath: string, newPath: string) => Promise<void>): Promise<void> {
	const walk = async (oldPath: string, newPath: string): Promise<void> => {
		const stat = await statIfExists(newPath);
		if (stat?.isFile()) { await visit(oldPath, newPath); }
		if (!stat?.isDirectory()) { return; }
		for (const entry of await fs.readdir(newPath)) {
			if (entry !== '.shortestpath') { await walk(path.join(oldPath, entry), path.join(newPath, entry)); }
		}
	};
	await walk(rename.oldPath, rename.newPath);
}

const websiteFile = 'website.json';

async function readWebsite(directory: string): Promise<string | undefined> {
	try {
		const data = JSON.parse(await fs.readFile(path.join(directory, websiteFile), 'utf8'));
		if (typeof data?.url !== 'string') { throw new Error('Invalid note website'); }
		return data.url;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return undefined; }
		throw error;
	}
}

async function hasNoteContent(directory: string, markdown?: string): Promise<boolean> {
	const text = markdown ?? await fs.readFile(path.join(directory, NOTES_FILE), 'utf8').catch(() => '');
	if (text.replace(/[\s\u200b]/g, '')) { return true; }
	const website = await readWebsite(directory).catch(() => undefined);
	if (website && website !== vscode.workspace.getConfiguration('shortestpath').get<string>('problemNotes.defaultWebsite')) { return true; }
	try {
		const snapshot = JSON.parse(await fs.readFile(path.join(directory, DRAWING_DIRECTORY, 'draft.json'), 'utf8'));
		const scene = JSON.parse(snapshot.scene);
		return Array.isArray(scene?.elements) && scene.elements.some((element: { isDeleted?: boolean }) => element && !element.isDeleted);
	} catch { return false; }
}

/** Open independent notes and a shared Excalidraw draft for one source. */
export function registerProblemNotes(context: vscode.ExtensionContext): void {
	const zh = vscode.env.language.toLowerCase().startsWith('zh');
	type Binding = { panel: vscode.WebviewPanel; sourcePath: string; directory: string; rebind(): void };
	const panels = new Map<string, Binding>();
	const tabs = new Map<string, Binding>();
	const tabTitle = (file: string) => path.basename(file);
	let pending = Promise.resolve();
	const enqueue = (task: () => Promise<void>) => {
		const run = pending.then(task);
		pending = run.catch(error => console.error(error));
		return run;
	};
	const deleting = new Set<string>();
	const notifyNote = (source: string, exists: boolean) => {
		void vscode.commands.executeCommand('_shortestpath.notePresence', source, exists);
	};
	context.subscriptions.push(vscode.commands.registerCommand('judger.noteWebsite', async (source: string, action: 'read' | 'save' | 'reset', url?: string) => {
		let result: string | undefined;
		await enqueue(async () => {
			if (deleting.has(source) || !(await fs.stat(source).catch(() => undefined))?.isFile()) { return; }
			const directory = tabs.get(source)?.directory ?? panels.get(source)?.directory ?? getProblemDirectory(source);
			const file = path.join(directory, websiteFile);
			if (action === 'reset') {
				await fs.rm(file, { force: true });
			} else {
				const current = await readWebsite(directory);
				result = action === 'read' ? current ?? url : url;
				if (result === undefined || result === current) { return; }
				await fs.mkdir(directory, { recursive: true });
				const temporary = path.join(directory, `website-${randomUUID()}.tmp`);
				try {
					await fs.writeFile(temporary, JSON.stringify({ url: result }), { flag: 'wx' });
					await fs.rename(temporary, file);
				} finally { await fs.rm(temporary, { force: true }); }
			}
			notifyNote(source, await hasNoteContent(directory));
		});
		return result;
	}));
	context.subscriptions.push(vscode.commands.registerCommand('judger.problemNotePresence', async () => {
		await pending;
		// Inspect the notes store, not every source file in the workspace.
		const sources: string[] = [];
		for (const folder of vscode.workspace.workspaceFolders ?? []) {
			if (folder.uri.scheme !== 'file') { continue; }
			const root = folder.uri.fsPath;
			const storage = getProblemDirectory(root);
			const directories = [''];
			while (directories.length) {
				const relative = directories.pop()!;
				const entries = await fs.readdir(path.join(storage, relative), { withFileTypes: true }).catch(() => []);
				const folders = entries.filter(entry => entry.isDirectory());
				for (let i = 0; i < folders.length; i += 16) {
					await Promise.all(folders.slice(i, i + 16).map(async entry => {
						const child = path.join(relative, entry.name);
						const source = path.join(root, child);
						if (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(source))?.uri.fsPath !== root) { return; }
						const stat = await fs.stat(source).catch(() => undefined);
						if (stat?.isDirectory()) { directories.push(child); }
						else if (stat?.isFile() && await hasNoteContent(path.join(storage, child))) { sources.push(source); }
					}));
				}
			}
		}
		return sources;
	}));
	context.subscriptions.push(vscode.commands.registerCommand('judger.deleteProblemNotes', async (sourcePath: string) => {
		if (!sourcePath || !vscode.workspace.getWorkspaceFolder(vscode.Uri.file(sourcePath)) || deleting.has(sourcePath)) { return; }
		const name = path.basename(sourcePath);
		// allow-any-unicode-next-line
		const action = zh ? '删除速记' : 'Delete Notes';
		// allow-any-unicode-next-line
		const prompt = zh ? `删除“${name}”的速记、画图和网页记录？源文件会保留。` : `Delete notes, drawing and saved website for “${name}”? The source file will be kept.`;
		if (await vscode.window.showWarningMessage(prompt, { modal: true }, action) !== action) { return; }
		deleting.add(sourcePath);
		try {
			await enqueue(async () => {
				if (!(await fs.stat(sourcePath)).isFile()) { return; }
				const directory = getProblemDirectory(sourcePath);
				// Never follow a redirected notes directory when removing a draft.
				const root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(sourcePath))!.uri.fsPath;
				const segments = path.relative(root, sourcePath).split(path.sep);
				let parent = path.join(directory, DRAWING_DIRECTORY);
				for (let depth = 0; depth < segments.length + 2; depth++) {
					if ((await statIfExists(parent))?.isSymbolicLink()) { throw new Error('Cannot delete notes through a symbolic link'); }
					parent = path.dirname(parent);
				}
				await vscode.commands.executeCommand('_shortestpath.clearProblemNoteWebsite', sourcePath);
				panels.get(sourcePath)?.panel.dispose();
				tabs.get(sourcePath)?.panel.dispose();
				for (const file of [path.join(directory, NOTES_FILE), path.join(directory, DRAWING_DIRECTORY, 'draft.json'), path.join(directory, websiteFile)]) {
					if (await statIfExists(file)) { await fs.unlink(file); }
				}
				notifyNote(sourcePath, false);
			});
		} finally { deleting.delete(sourcePath); }
	}));
	context.subscriptions.push(vscode.workspace.onDidRenameFiles(event => {
		const renames = event.files.filter(item => item.oldUri.scheme === 'file' && item.newUri.scheme === 'file')
			.map(item => ({ oldPath: item.oldUri.fsPath, newPath: item.newUri.fsPath }));
		const migrate = async (oldPath: string, newPath: string) => {
			const from = panels.get(oldPath)?.directory ?? tabs.get(oldPath)?.directory ?? getProblemDirectory(oldPath);
			let directory = getProblemDirectory(newPath);
			try {
				await relocateNotesOnly(from, directory);
			} catch (error) {
				directory = from;
				console.error('Could not move problem notes', error);
				// allow-any-unicode-next-line
				void vscode.window.showErrorMessage(zh ? '无法迁移速记或画图。' : 'Could not move notes or drawing.');
			}
			for (const collection of [panels, tabs]) {
				const binding = collection.get(oldPath);
				if (!binding) { continue; }
				collection.delete(oldPath);
				binding.sourcePath = newPath;
				binding.directory = directory;
				if (collection === tabs) {
					binding.panel.title = tabTitle(newPath);
					void binding.panel.webview.postMessage({ type: 'draftTab', sourcePath: newPath });
				}
				collection.set(newPath, binding);
				binding.rebind();
			}
			if (await hasNoteContent(directory)) {
				notifyNote(oldPath, false);
				notifyNote(newPath, true);
			}
		};
		enqueue(async () => {
			for (const rename of renames) { await visitRenamedSources(rename, migrate); }
		});
	}));
	context.subscriptions.push(vscode.commands.registerCommand('judger.openProblemNotes', async (sourcePathArg?: string, asTab = false) => {
		const source = sourcePathArg ? vscode.Uri.file(sourcePathArg) : vscode.window.activeTextEditor?.document.uri;
		if (!source || source.scheme !== 'file') { return; }
		const sourcePath = source.fsPath;
		if (deleting.has(sourcePath)) { return; }
		const collection = asTab ? tabs : panels;
		const existing = collection.get(sourcePath);
		if (existing) { existing.panel.reveal(); return; }
		// allow-any-unicode-next-line
		const title = zh ? '速记' : 'Notes';
		const drawExtension = vscode.extensions.getExtension<DrawApi>('shortestpath.shortestpath-draw');
		const drawDist = drawExtension && vscode.Uri.joinPath(drawExtension.extensionUri, 'dist');
		const options = {
			sourceEditor: asTab ? undefined : source,
			enableScripts: true, retainContextWhenHidden: true,
			localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist'), ...(drawDist ? [drawDist] : [])],
		};
		const panel = vscode.window.createWebviewPanel(asTab ? 'shortestpath.problemNotesTab' : 'shortestpath.problemNotes', asTab ? tabTitle(sourcePath) : title, vscode.ViewColumn.Active, options);
		let drawing: EmbeddedDrawing | undefined;
		let drawApi: DrawApi | undefined;
		let disposed = false;
		const binding = {
			panel, sourcePath, directory: getProblemDirectory(sourcePath),
			rebind: () => {
				drawing?.dispose();
				drawing = drawApi?.createEmbeddedDrawing(path.join(binding.directory, DRAWING_DIRECTORY), message => {
					if ('type' in message && message.type === 'saved' && !('error' in message) && !drawing?.fileId) {
						enqueue(async () => {
							if (!deleting.has(binding.sourcePath)) { notifyNote(binding.sourcePath, await hasNoteContent(binding.directory)); }
						});
					}
					void panel.webview.postMessage({ type: 'drawMessage', message });
				}, vscode.env.language, drawing?.fileId);
			},
		};
		collection.set(sourcePath, binding);
		panel.onDidDispose(() => { disposed = true; drawing?.dispose(); if (collection.get(binding.sourcePath) === binding) { collection.delete(binding.sourcePath); } });
		try { drawApi = await drawExtension?.activate(); } catch (error) { console.error('Could not activate sketchpad', error); }
		if (disposed) { return; }
		binding.rebind();
		const notesFile = () => path.join(binding.directory, NOTES_FILE);
		panel.webview.onDidReceiveMessage((message: { type?: string; value?: string; message?: unknown }) => {
			if (disposed || deleting.has(binding.sourcePath)) { return; }
			if (message.type === 'close') {
				enqueue(async () => { panel.dispose(); });
			} else if (message.type === 'draw') {
				enqueue(async () => { await drawing?.handleMessage(message.message); });
			} else if (message.type === 'ready') {
				if (asTab) { void panel.webview.postMessage({ type: 'draftTab', sourcePath: binding.sourcePath }); }
				enqueue(async () => {
					const read = fs.readFile(notesFile(), 'utf8').catch(async (error: NodeJS.ErrnoException) => {
						if (error.code !== 'ENOENT') { throw error; }
						if (asTab) {
							await fs.mkdir(binding.directory, { recursive: true });
							await fs.writeFile(notesFile(), '', { flag: 'wx' });
						}
						return '';
					});
					await read.then(value => panel.webview.postMessage({ type: 'init', value }), () => {
						// allow-any-unicode-next-line
						void vscode.window.showErrorMessage(zh ? '无法读取速记。' : 'Could not read notes.');
						void panel.webview.postMessage({ type: 'init' });
					});
				});
			} else if (message.type === 'save' && typeof message.value === 'string') {
				const value = message.value;
				enqueue(async () => {
					const file = notesFile();
					try {
						await fs.mkdir(path.dirname(file), { recursive: true });
						await fs.writeFile(file, value, 'utf8');
						notifyNote(binding.sourcePath, await hasNoteContent(binding.directory, value));
						const peer = (asTab ? panels : tabs).get(binding.sourcePath);
						if (peer) { void peer.panel.webview.postMessage({ type: 'syncMarkdown', value }); }
					}
					// allow-any-unicode-next-line
					catch { void vscode.window.showErrorMessage(zh ? '无法保存速记。' : 'Could not save notes.'); }
				});
			}
		});
		const root = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'vditor'));
		const script = panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'static', 'problem-notes.js'));
		const drawRoot = drawDist && drawApi ? panel.webview.asWebviewUri(drawDist).toString() : '';
		const theme = vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Light || vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrastLight ? 'light' : 'dark';
		// allow-any-unicode-next-line
		panel.webview.html = `<!DOCTYPE html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${panel.webview.cspSource} 'wasm-unsafe-eval'; style-src ${panel.webview.cspSource} 'unsafe-inline'; img-src ${panel.webview.cspSource} data: blob: https:; font-src ${panel.webview.cspSource} data:; connect-src ${panel.webview.cspSource};"><link rel="stylesheet" href="${root}/dist/index.css">${drawRoot ? `<link rel="stylesheet" href="${drawRoot}/webview.css">` : ''}<style>
html,body{height:100%;margin:0}
body{background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);display:flex;flex-direction:column}
#notes,#drawing{flex:1;min-height:0}
#notes[hidden],#drawing[hidden]{display:none}
#drawing{display:flex;flex-direction:column}
#root{width:100%;height:auto;flex:1;min-height:0}
.drawing-notice{padding:6px 10px;color:var(--vscode-descriptionForeground)}
.vditor{border:0!important}
</style></head><body data-root="${root}" data-draw-root="${drawRoot}" data-language="${zh ? 'zh_CN' : 'en_US'}"><div id="notes"></div><section id="drawing" hidden><div class="drawing-notice" hidden></div><div id="root" data-assets="${drawRoot}/" data-language="${zh ? 'zh-CN' : 'en'}" data-theme="${theme}" data-companion="true"></div></section><script id="vditorIconScript" src="${root}/dist/js/icons/ant.js"></script><script src="${root}/dist/index.min.js"></script><script src="${script}"></script></body></html>`;
	}));
}
