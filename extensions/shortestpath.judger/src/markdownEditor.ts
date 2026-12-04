/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

/** Registers the Vditor-based editor without replacing the built-in Markdown editor. */
export function registerMarkdownEditor(context: vscode.ExtensionContext): void {
	context.subscriptions.push(vscode.window.registerCustomEditorProvider('shortestpath.markdownEditor', {
		async resolveCustomTextEditor(document, panel) {
			const webview = panel.webview;
			const root = vscode.Uri.joinPath(context.extensionUri, 'dist', 'vditor');
			const script = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'static', 'markdown-editor.js'));
			const resource = webview.asWebviewUri(root);
			const documentDirectory = vscode.Uri.joinPath(document.uri, '..');
			const documentBase = webview.asWebviewUri(documentDirectory).toString().replace(/\/$/, '') + '/';
			webview.options = { enableScripts: true, localResourceRoots: [root, vscode.Uri.joinPath(context.extensionUri, 'dist', 'static'), documentDirectory] };
			const zh = vscode.env.language.toLowerCase().startsWith('zh');
			let readOnly = vscode.workspace.fs.isWritableFileSystem(document.uri.scheme) === false;
			try { readOnly ||= ((await vscode.workspace.fs.stat(document.uri)).permissions ?? 0) !== 0; } catch { /* Untitled documents do not have a file yet. */ }
			// allow-any-unicode-next-line
			webview.html = `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data: https:; font-src ${webview.cspSource};"><base href="${documentBase}"><link rel="stylesheet" href="${resource}/dist/index.css"><style>html,body{height:100%;margin:0;padding:0}body{display:flex;flex-direction:column}#editor{flex:1;min-height:0}.vditor{border:0!important}#conflict{padding:8px;background:var(--vscode-inputValidation-warningBackground);color:var(--vscode-foreground)}#conflict[hidden]{display:none}</style></head><body data-root="${resource}" data-language="${zh ? 'zh_CN' : 'en_US'}"><div id="conflict" hidden><span>${zh ? '文件已在其他位置更改。请选择保留哪一份内容：' : 'The file changed elsewhere. Choose which content to keep:'}</span> <button id="local">${zh ? '保留此处内容' : 'Keep this content'}</button> <button id="remote">${zh ? '使用文件内容' : 'Use file content'}</button></div><div id="editor"></div><script id="vditorIconScript" src="${resource}/dist/js/icons/ant.js"></script><script src="${resource}/dist/index.min.js"></script><script src="${script}"></script></body></html>`;
			let disposed = false;
			const post = (type: string, extra: object = {}) => { if (!disposed) { void webview.postMessage({ type, content: document.getText(), version: document.version, readOnly, ...extra }); } };
			const changes = vscode.workspace.onDidChangeTextDocument(event => { if (event.document === document) { post('update'); } });
			const messages = webview.onDidReceiveMessage(async message => {
				if (message.type === 'ready') { post('update'); return; }
				if (message.type === 'save') {
					if (message.version !== document.version || !await document.save()) { post('conflict'); }
					return;
				}
				if (message.type !== 'edit' || typeof message.content !== 'string' || typeof message.version !== 'number') { return; }
				const content = message.content.replace(/\r?\n/g, document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n');
				if (readOnly || message.version !== document.version) { post('conflict'); return; }
				if (content === document.getText()) { post('ack'); return; }
				const edit = new vscode.WorkspaceEdit();
				edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), content);
				try {
					const ok = await vscode.workspace.applyEdit(edit);
					post(ok && document.getText() === content ? 'ack' : 'conflict');
				} catch {
					post('conflict');
				}
			});
			panel.onDidDispose(() => { disposed = true; changes.dispose(); messages.dispose(); });
		},
	}, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: true }));
}
