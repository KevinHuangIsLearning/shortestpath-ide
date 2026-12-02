/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

(() => {
	const vscode = acquireVsCodeApi();
	const conflict = document.getElementById('conflict');
	let editor, ready = false, applying = false, inFlight = false, blocked = false, saveRequested = false, dirty = false;
	let version = 0, baseline = '', remote = '';
	const dark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast');
	const send = () => {
		if (!ready || inFlight || blocked) { return; }
		if (!dirty) {
			if (saveRequested) { saveRequested = false; vscode.postMessage({ type: 'save', version }); }
			return;
		}
		inFlight = true;
		vscode.postMessage({ type: 'edit', version, content: editor.getValue() });
	};
	const setContent = value => { applying = true; editor.setValue(value, true); applying = false; };
	const theme = () => { if (editor) { editor.setTheme(dark() ? 'dark' : 'classic', dark() ? 'dark' : 'light', dark() ? 'github-dark' : 'github'); } };
	new MutationObserver(theme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
	const icons = () => document.querySelectorAll('#editor svg use').forEach(use => {
		const href = use.getAttribute('xlink:href') || use.getAttribute('href');
		const symbol = href?.startsWith('#') && document.getElementById(href.slice(1));
		if (symbol) { if (symbol.getAttribute('viewBox')) { use.parentElement.setAttribute('viewBox', symbol.getAttribute('viewBox')); } use.replaceWith(...Array.from(symbol.childNodes, node => node.cloneNode(true))); }
	});
	window.addEventListener('message', event => {
		const message = event.data;
		if (!['update', 'ack', 'conflict'].includes(message.type)) { return; }
		if (!editor) {
			version = message.version; baseline = message.content;
			editor = new Vditor('editor', {
				cdn: document.body.dataset.root, lang: document.body.dataset.language, height: '100%', mode: 'ir',
				theme: dark() ? 'dark' : 'classic', cache: { enable: false }, value: baseline,
				input: () => { if (!applying && ready) { dirty = editor.getValue() !== baseline; send(); } },
				toolbar: ['headings', 'bold', 'italic', 'strike', '|', 'list', 'ordered-list', 'check', '|', 'quote', 'code', 'inline-code', 'link', 'table', '|', 'undo', 'redo', 'edit-mode'],
				preview: { theme: { current: dark() ? 'dark' : 'light' }, hljs: { style: dark() ? 'github-dark' : 'github' }, math: { engine: 'KaTeX' } },
				after: () => { ready = true; theme(); icons(); if (editor.getValue() !== baseline) { setContent(baseline); } if (message.readOnly) { editor.disabled(); } },
			});
			return;
		}
		if (message.type === 'ack') { inFlight = false; version = message.version; baseline = message.content; dirty = editor.getValue() !== baseline; send(); return; }
		if (message.type === 'update' && inFlight) { return; }
		if (message.type === 'conflict' || dirty) {
			inFlight = false; blocked = true; remote = message.content; version = message.version; conflict.hidden = false; return;
		}
		version = message.version; baseline = message.content; if (ready && editor.getValue() !== baseline) { setContent(baseline); }
	});
	document.getElementById('local').addEventListener('click', () => { baseline = remote; dirty = editor.getValue() !== baseline; blocked = false; conflict.hidden = true; send(); });
	document.getElementById('remote').addEventListener('click', () => { baseline = remote; setContent(remote); dirty = false; blocked = false; conflict.hidden = true; send(); });
	document.addEventListener('input', () => { if (ready && !applying) { dirty = true; } }, true);
	document.addEventListener('keydown', event => {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
			event.preventDefault(); saveRequested = true; send();
		}
	}, true);
	vscode.postMessage({ type: 'ready' });
})();
