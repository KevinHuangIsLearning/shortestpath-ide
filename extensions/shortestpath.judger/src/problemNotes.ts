/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getProblemDirectory } from './parser';
import { DRAWING_DIRECTORY, MANIFEST_FILE, NOTES_FILE } from './storageLayout';
import { SourceRename } from './sourceLifecycle';

interface EmbeddedDrawing {
	handleMessage(message: unknown): Promise<void>;
}
interface DrawApi {
	createEmbeddedDrawing(folder: string, post: (message: object) => void, language: string): EmbeddedDrawing;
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

/** Open independent notes and a shared Excalidraw draft for one source. */
export function registerProblemNotes(context: vscode.ExtensionContext): void {
	const zh = vscode.env.language.toLowerCase().startsWith('zh');
	const panels = new Map<string, { panel: vscode.WebviewPanel; sourcePath: string; directory: string; rebind(): void }>();
	let pending = Promise.resolve();
	const enqueue = (task: () => Promise<void>) => { pending = pending.then(task).catch(error => console.error(error)); };
	context.subscriptions.push(vscode.workspace.onDidRenameFiles(event => {
		const renames = event.files.filter(item => item.oldUri.scheme === 'file' && item.newUri.scheme === 'file')
			.map(item => ({ oldPath: item.oldUri.fsPath, newPath: item.newUri.fsPath }));
		const migrate = async (oldPath: string, newPath: string) => {
			const binding = panels.get(oldPath);
			const from = binding?.directory ?? getProblemDirectory(oldPath);
			let directory = getProblemDirectory(newPath);
			try {
				await relocateNotesOnly(from, directory);
			} catch (error) {
				directory = from;
				console.error('Could not move problem notes', error);
				// allow-any-unicode-next-line
				void vscode.window.showErrorMessage(zh ? '无法迁移速记或画图。' : 'Could not move notes or drawing.');
			}
			if (binding && panels.get(oldPath) === binding) {
				panels.delete(oldPath);
				binding.sourcePath = newPath;
				binding.directory = directory;
				panels.set(newPath, binding);
				binding.rebind();
			}
		};
		enqueue(async () => {
			for (const rename of renames) { await visitRenamedSources(rename, migrate); }
		});
	}));
	context.subscriptions.push(vscode.commands.registerCommand('judger.openProblemNotes', async (sourcePathArg?: string) => {
		const source = sourcePathArg ? vscode.Uri.file(sourcePathArg) : vscode.window.activeTextEditor?.document.uri;
		if (!source || source.scheme !== 'file') { return; }
		const sourcePath = source.fsPath;
		const existing = panels.get(sourcePath);
		if (existing) { existing.panel.reveal(); return; }
		// allow-any-unicode-next-line
		const title = zh ? '速记' : 'Notes';
		const drawExtension = vscode.extensions.getExtension<DrawApi>('shortestpath.shortestpath-draw');
		const drawDist = drawExtension && vscode.Uri.joinPath(drawExtension.extensionUri, 'dist');
		const panel = vscode.window.createWebviewPanel('shortestpath.problemNotes', title, vscode.ViewColumn.Active, {
			enableScripts: true, retainContextWhenHidden: true,
			localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist'), ...(drawDist ? [drawDist] : [])],
		});
		let drawing: EmbeddedDrawing | undefined;
		let drawApi: DrawApi | undefined;
		let disposed = false;
		const binding = {
			panel, sourcePath, directory: getProblemDirectory(sourcePath),
			rebind: () => {
				drawing = drawApi?.createEmbeddedDrawing(path.join(binding.directory, DRAWING_DIRECTORY), message => { void panel.webview.postMessage({ type: 'drawMessage', message }); }, vscode.env.language);
			},
		};
		panels.set(sourcePath, binding);
		panel.onDidDispose(() => { disposed = true; if (panels.get(binding.sourcePath) === binding) { panels.delete(binding.sourcePath); } });
		try { drawApi = await drawExtension?.activate(); } catch (error) { console.error('Could not activate sketchpad', error); }
		if (disposed) { return; }
		binding.rebind();
		const notesFile = () => path.join(binding.directory, NOTES_FILE);
		panel.webview.onDidReceiveMessage((message: { type?: string; value?: string; message?: unknown }) => {
			if (message.type === 'close') {
				panel.dispose();
			} else if (message.type === 'toggleMaximize') {
				void vscode.commands.executeCommand<boolean>('shortestpath.problemNotes.toggleMaximize', binding.sourcePath).then(maximized => panel.webview.postMessage({ type: 'windowState', maximized: maximized === true }));
			} else if (message.type === 'draw') {
				enqueue(async () => { await drawing?.handleMessage(message.message); });
			} else if (message.type === 'ready') {
				enqueue(async () => {
					const read = fs.readFile(notesFile(), 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') { return ''; } throw error; });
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
					try { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value, 'utf8'); }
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
		panel.webview.html = `<!DOCTYPE html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${panel.webview.cspSource} 'wasm-unsafe-eval'; style-src ${panel.webview.cspSource} 'unsafe-inline'; img-src ${panel.webview.cspSource} data: blob: https:; font-src ${panel.webview.cspSource} data:; connect-src ${panel.webview.cspSource};"><link rel="stylesheet" href="${root}/dist/index.css">${drawRoot ? `<link rel="stylesheet" href="${drawRoot}/webview.css">` : ''}<style>html,body{height:100%;margin:0}body{background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);display:flex;flex-direction:column}.notes-tabs{display:flex;align-items:center;gap:4px;padding:5px 8px;border-bottom:1px solid var(--vscode-panel-border)}.notes-title{padding:0 7px;font-weight:600}.notes-maximize{margin-left:auto}.notes-close,.notes-maximize{flex-shrink:0;font-size:18px;line-height:1}.notes-tablist{display:flex;min-width:0}.notes-tabs button{white-space:nowrap;color:var(--vscode-foreground);background:transparent;border:0;border-radius:4px;padding:5px 9px;cursor:pointer}.notes-tabs button:hover,.notes-tabs button[aria-selected=true]{background:var(--vscode-toolbar-hoverBackground)}.notes-tabs button:focus-visible{outline:1px solid var(--vscode-focusBorder)}@media(max-width:350px){.notes-title{display:none}.notes-tabs button{padding-left:6px;padding-right:6px}}#notes,#drawing{flex:1;min-height:0}#notes[hidden],#drawing[hidden]{display:none}#drawing{display:flex;flex-direction:column}#root{width:100%;height:auto;flex:1;min-height:0}.drawing-notice{padding:6px 10px;color:var(--vscode-descriptionForeground)}.vditor{border:0!important}</style></head><body data-root="${root}" data-draw-root="${drawRoot}" data-language="${zh ? 'zh_CN' : 'en_US'}"><nav class="notes-tabs" aria-label="${zh ? '速记内容' : 'Note content'}"><span class="notes-title">${title}</span><span class="notes-tablist" role="tablist" aria-label="${zh ? '速记内容' : 'Note content'}"><button type="button" role="tab" data-tab="notes" aria-selected="true">Markdown</button><button type="button" role="tab" data-tab="drawing" aria-selected="false">${zh ? '画图' : 'Drawing'}</button></span><button class="notes-maximize" type="button" data-action="maximize" aria-label="${zh ? '最大化速记' : 'Maximize notes'}" title="${zh ? '最大化速记' : 'Maximize notes'}">□</button><button class="notes-close" type="button" data-action="close" aria-label="${zh ? '关闭速记' : 'Close notes'}" title="${zh ? '关闭速记' : 'Close notes'}">×</button></nav><div id="notes"></div><section id="drawing" hidden><div class="drawing-notice" hidden></div><div id="root" data-assets="${drawRoot}/" data-language="${zh ? 'zh-CN' : 'en'}" data-theme="${theme}" data-companion="true"></div></section><script id="vditorIconScript" src="${root}/dist/js/icons/ant.js"></script><script src="${root}/dist/index.min.js"></script><script src="${script}"></script></body></html>`;
	}));
}
