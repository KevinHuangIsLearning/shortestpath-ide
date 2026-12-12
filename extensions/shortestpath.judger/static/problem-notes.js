/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

(() => {
	const vscode = acquireVsCodeApi();
	window.shortestpathDrawBridge = { postMessage: message => vscode.postMessage({ type: 'draw', message }), setState: () => {} };
	document.body.style.padding = '0';
	const zh = document.body.dataset.language === 'zh_CN';
	const isDark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast');
	const notes = document.getElementById('notes');
	const drawing = document.getElementById('drawing');
	const notice = drawing.querySelector('.drawing-notice');
	let editor, editorReady = false, drawingStarted = false;
	let initialMarkdown;
	const saveNotes = () => { if (editor && editorReady) { vscode.postMessage({ type: 'save', value: editor.getValue() }); } };
	const flushDrawing = () => window.dispatchEvent(new Event('shortestpath-draw-flush'));
	const sendDrawing = message => window.dispatchEvent(new CustomEvent('shortestpath-draw-message', { detail: message }));
	const updateTheme = () => {
		if (editor) { editor.setTheme(isDark() ? 'dark' : 'classic', isDark() ? 'dark' : 'light', isDark() ? 'github-dark' : 'github'); }
		if (drawingStarted) { sendDrawing({ type: 'theme', theme: isDark() ? 'dark' : 'light' }); }
	};
	const renderIcons = () => {
		document.querySelectorAll('#notes svg use').forEach(use => {
			const href = use.getAttribute('xlink:href') || use.getAttribute('href');
			if (!href || !href.startsWith('#')) { return; }
			const symbol = document.getElementById(href.slice(1));
			if (!symbol) { return; }
			const svg = use.parentElement;
			if (symbol.getAttribute('viewBox')) { svg.setAttribute('viewBox', symbol.getAttribute('viewBox')); }
			use.replaceWith(...Array.from(symbol.childNodes, node => node.cloneNode(true)));
		});
	};
	new MutationObserver(() => { updateTheme(); renderIcons(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
	const startDrawing = () => {
		if (drawingStarted) { return; }
		drawingStarted = true;
		if (!document.body.dataset.drawRoot) {
			notice.hidden = false;
			// allow-any-unicode-next-line
			notice.textContent = zh ? '画板扩展不可用，无法打开画图。' : 'The sketchpad extension is unavailable.';
			return;
		}
		const script = document.createElement('script');
		script.type = 'module'; script.src = `${document.body.dataset.drawRoot}/webview.js`;
		// allow-any-unicode-next-line
		script.onerror = () => { notice.hidden = false; notice.textContent = zh ? '无法加载画板。' : 'Could not load the sketchpad.'; };
		document.body.append(script);
	};
	const showTab = tab => {
		const showDrawing = tab === 'drawing';
		if (notes.hidden === showDrawing) { return; }
		if (showDrawing && !notes.hidden) { saveNotes(); }
		if (!showDrawing && !drawing.hidden) { flushDrawing(); }
		notes.hidden = showDrawing; drawing.hidden = !showDrawing;
		if (showDrawing) { startDrawing(); }
		else { mountMarkdown(); }
	};
	const mountMarkdown = () => {
		if (initialMarkdown === undefined || notes.hidden) { return; }
		if (typeof Vditor !== 'function') {
			// allow-any-unicode-next-line
			notes.textContent = zh ? '无法加载 Markdown 编辑器。' : 'Could not load the Markdown editor.';
			return;
		}
		editor = new Vditor('notes', {
			cdn: document.body.dataset.root, lang: document.body.dataset.language, height: '100%', mode: 'ir',
			theme: isDark() ? 'dark' : 'classic', cache: { enable: false }, value: initialMarkdown,
			input: value => vscode.postMessage({ type: 'save', value }),
			toolbar: ['headings', 'bold', 'italic', 'strike', '|', 'list', 'ordered-list', 'check', '|', 'quote', 'code', 'inline-code', 'link', 'table', '|', 'undo', 'redo', 'edit-mode'],
			preview: { theme: { current: isDark() ? 'dark' : 'light' }, hljs: { style: isDark() ? 'github-dark' : 'github' }, math: { engine: 'KaTeX' } },
			after: () => { editorReady = true; updateTheme(); renderIcons(); },
		});
		initialMarkdown = undefined;
	};
	window.addEventListener('message', event => {
		const message = event.data;
		if (message.type === 'drawMessage') { sendDrawing(message.message); return; }
		if (message.type === 'showNotesTab') { showTab(message.tab); return; }
		if (message.type === 'closeNotes') {
			try {
				flushDrawing();
				saveNotes();
			} finally {
				vscode.postMessage({ type: 'close' });
			}
			return;
		}
		if (message.type !== 'init') { return; }
		if (typeof message.value !== 'string') {
			// allow-any-unicode-next-line
			notes.textContent = zh ? '无法读取速记，请检查文件后重新打开。' : 'Could not read the notes. Check the file and reopen.';
			return;
		}
		initialMarkdown = message.value;
		mountMarkdown();
	});
	vscode.postMessage({ type: 'ready' });
})();
