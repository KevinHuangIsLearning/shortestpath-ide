/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function escapeAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function getDrawHtml(options: { notesRoot?: string; resourceRoot: string; cspSource: string; language: string; theme: string; companion: boolean; title: string; nonce: string }): string {
	const root = escapeAttribute(options.resourceRoot);
	const notes = options.notesRoot && escapeAttribute(options.notesRoot);
	const language = options.language.toLowerCase().startsWith('zh') ? 'zh_CN' : 'en_US';
	const canvas = `<div id="root" data-assets="${root}/" data-language="${escapeAttribute(options.language)}" data-theme="${escapeAttribute(options.theme)}" data-companion="${options.companion}"></div>`;
	return `<!DOCTYPE html>
<html lang="${escapeAttribute(options.language)}"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${options.cspSource} 'nonce-${options.nonce}' 'wasm-unsafe-eval'; style-src ${options.cspSource} 'unsafe-inline'; font-src ${options.cspSource} data:; img-src ${options.cspSource} data: blob:; connect-src ${options.cspSource};">
<title>${escapeAttribute(options.title)}</title>
<link rel="stylesheet" href="${root}/webview.css">
${notes ? `<link rel="stylesheet" href="${notes}/vditor/dist/index.css">` : ''}</head>
<body data-standalone="true" data-language="${language}" data-root="${notes}/vditor" data-draw-root="${root}">
${notes ? `<div id="notes" hidden></div><section id="drawing"><div class="drawing-notice" hidden></div>${canvas}</section>
<script id="vditorIconScript" src="${notes}/vditor/dist/js/icons/ant.js"></script>
<script src="${notes}/vditor/dist/index.min.js"></script>
<script src="${notes}/static/problem-notes.js"></script>` : `${canvas}<script type="module" nonce="${options.nonce}" src="${root}/webview.js"></script>`}</body></html>`;
}
