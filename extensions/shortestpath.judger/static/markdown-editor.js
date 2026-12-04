/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

(() => {
	const vscode = acquireVsCodeApi();
	const conflict = document.getElementById('conflict');
	const editorElement = document.getElementById('editor');
	let editor, ready = false, applying = false, inFlight, blocked = false, saveRequested = false, dirty = false;
	let closeRequest, composing = false;
	let version = 0, baseline = '', editorBaseline = '', remote = '';
	const dark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast');
	const finishFlush = ok => {
		if (!closeRequest || closeRequest.answered) { return; }
		closeRequest.answered = true;
		vscode.postMessage({ type: 'shortestpath-markdown-flushed', requestId: closeRequest.id, ok });
	};
	const send = () => {
		if (blocked) { finishFlush(false); return; }
		if (!ready || inFlight !== undefined || composing) { return; }
		if (!dirty) {
			if (closeRequest) { saveRequested = false; finishFlush(true); }
			else if (saveRequested) { saveRequested = false; vscode.postMessage({ type: 'save', version }); }
			return;
		}
		inFlight = editor.getValue();
		vscode.postMessage({ type: 'edit', version, content: inFlight });
	};
	const setContent = value => {
		applying = true;
		editor.setValue(value, true);
		editorBaseline = editor.getValue();
		applying = false;
	};
	const synchronizeInput = () => {
		if (!ready || applying) { return; }
		dirty = editor.getValue() !== editorBaseline;
		send();
	};
	const theme = () => { if (editor) { editor.setTheme(dark() ? 'dark' : 'classic', dark() ? 'dark' : 'light', dark() ? 'github-dark' : 'github'); } };
	new MutationObserver(theme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
	const icons = () => document.querySelectorAll('#editor svg use').forEach(use => {
		const href = use.getAttribute('xlink:href') || use.getAttribute('href');
		const symbol = href?.startsWith('#') && document.getElementById(href.slice(1));
		if (symbol) { if (symbol.getAttribute('viewBox')) { use.parentElement.setAttribute('viewBox', symbol.getAttribute('viewBox')); } use.replaceWith(...Array.from(symbol.childNodes, node => node.cloneNode(true))); }
	});
	window.addEventListener('message', event => {
		const message = event.data;
		if (message.type === 'shortestpath-markdown-flush') {
			closeRequest = { id: message.requestId, answered: false };
			editorElement.inert = true;
			if (!editor) { finishFlush(true); return; }
			synchronizeInput();
			return;
		}
		if (message.type === 'shortestpath-markdown-resume' && closeRequest?.id === message.requestId) {
			closeRequest = undefined;
			editorElement.inert = false;
			return;
		}
		if (!['update', 'ack', 'conflict'].includes(message.type)) { return; }
		if (!editor) {
			version = message.version; baseline = message.content;
			editor = new Vditor('editor', {
				cdn: document.body.dataset.root, lang: document.body.dataset.language, height: '100%', mode: 'ir',
				theme: dark() ? 'dark' : 'classic', cache: { enable: false }, value: baseline,
				input: synchronizeInput,
				toolbar: ['headings', 'bold', 'italic', 'strike', '|', 'list', 'ordered-list', 'check', '|', 'quote', 'code', 'inline-code', 'link', 'table', '|', 'undo', 'redo', 'edit-mode'],
				preview: { theme: { current: dark() ? 'dark' : 'light' }, hljs: { style: dark() ? 'github-dark' : 'github' }, math: { engine: 'KaTeX' } },
				after: () => {
					ready = true;
					theme();
					icons();
					if (editor.getValue() !== baseline) { setContent(baseline); }
					editorBaseline = editor.getValue();
					if (message.readOnly) { editor.disabled(); }
					send();
				},
			});
			return;
		}
		if (message.type === 'ack' && inFlight !== undefined) {
			editorBaseline = inFlight;
			inFlight = undefined;
			version = message.version;
			baseline = message.content;
			synchronizeInput();
			return;
		}
		if (message.type === 'update' && inFlight !== undefined) { return; }
		if (message.type === 'conflict' || dirty) {
			inFlight = undefined; blocked = true; remote = message.content; version = message.version; conflict.hidden = false; finishFlush(false); return;
		}
		version = message.version; baseline = message.content; if (ready && editor.getValue() !== baseline) { setContent(baseline); }
	});
	document.getElementById('local').addEventListener('click', () => { baseline = remote; dirty = editor.getValue() !== baseline; blocked = false; conflict.hidden = true; send(); });
	document.getElementById('remote').addEventListener('click', () => { baseline = remote; setContent(remote); dirty = false; blocked = false; conflict.hidden = true; send(); });
	editorElement.addEventListener('input', () => queueMicrotask(synchronizeInput), true);
	editorElement.addEventListener('compositionstart', () => { composing = true; }, true);
	editorElement.addEventListener('compositionend', () => { composing = false; queueMicrotask(synchronizeInput); }, true);
	document.addEventListener('keydown', event => {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
			event.preventDefault(); saveRequested = true; synchronizeInput();
		}
	}, true);
	vscode.postMessage({ type: 'ready' });
})();
