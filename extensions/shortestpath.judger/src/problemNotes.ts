/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getProbSaveLocation } from './parser';

interface EmbeddedDrawing {
	handleMessage(message: unknown): Promise<void>;
	flush(): Promise<void>;
}
interface DrawApi {
	createEmbeddedDrawing(folder: string, post: (message: object) => void, language: string): EmbeddedDrawing;
}

/** Open independent notes and a shared Excalidraw draft for one source. */
export function registerProblemNotes(context: vscode.ExtensionContext): void {
	const panels = new Map<string, vscode.WebviewPanel>();
	context.subscriptions.push(vscode.commands.registerCommand('judger.openProblemNotes', async (sourcePathArg?: string) => {
		const source = sourcePathArg ? vscode.Uri.file(sourcePathArg) : vscode.window.activeTextEditor?.document.uri;
		if (!source || source.scheme !== 'file') { return; }
		const sourcePath = source.fsPath;
		const existing = panels.get(sourcePath);
		if (existing) { existing.reveal(); return; }
		const zh = vscode.env.language.toLowerCase().startsWith('zh');
		// allow-any-unicode-next-line
		const title = zh ? '速记' : 'Notes';
		const drawExtension = vscode.extensions.getExtension<DrawApi>('shortestpath.shortestpath-draw');
		const drawDist = drawExtension && vscode.Uri.joinPath(drawExtension.extensionUri, 'dist');
		const panel = vscode.window.createWebviewPanel('shortestpath.problemNotes', title, vscode.ViewColumn.Active, {
			enableScripts: true, retainContextWhenHidden: true,
			localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist'), ...(drawDist ? [drawDist] : [])],
		});
		panels.set(sourcePath, panel);
		// Assigned after the sketchpad extension activates, so this cannot be const.
		// eslint-disable-next-line prefer-const
		let drawing: EmbeddedDrawing | undefined;
		let disposed = false;
		panel.onDidDispose(() => { disposed = true; panels.delete(sourcePath); void drawing?.flush(); });
		let drawApi: DrawApi | undefined;
		try { drawApi = await drawExtension?.activate(); } catch (error) { console.error('Could not activate sketchpad', error); }
		if (disposed) { return; }
		const base = getProbSaveLocation(sourcePath, false, true);
		const file = `${base}.notes.md`;
		drawing = drawApi?.createEmbeddedDrawing(`${base}.drawing`, message => { void panel.webview.postMessage({ type: 'drawMessage', message }); }, vscode.env.language);
		let pending = Promise.resolve();
		panel.webview.onDidReceiveMessage((message: { type?: string; value?: string; message?: unknown }) => {
			if (message.type === 'close') {
				panel.dispose();
			} else if (message.type === 'toggleMaximize') {
				void vscode.commands.executeCommand<boolean>('shortestpath.problemNotes.toggleMaximize', sourcePath).then(maximized => panel.webview.postMessage({ type: 'windowState', maximized: maximized === true }));
			} else if (message.type === 'draw') {
				void drawing?.handleMessage(message.message);
			} else if (message.type === 'ready') {
				const read = fs.readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') { return ''; } throw error; });
				void read.then(value => panel.webview.postMessage({ type: 'init', value }), () => {
					// allow-any-unicode-next-line
					void vscode.window.showErrorMessage(zh ? '无法读取速记。' : 'Could not read notes.');
					void panel.webview.postMessage({ type: 'init' });
				});
			} else if (message.type === 'save' && typeof message.value === 'string') {
				const value = message.value;
				pending = pending.catch(() => { }).then(async () => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value, 'utf8'); })
					// allow-any-unicode-next-line
					.catch(() => { void vscode.window.showErrorMessage(zh ? '无法保存速记。' : 'Could not save notes.'); });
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
