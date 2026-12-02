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
	const maximize = document.querySelector('[data-action=maximize]');
	const close = document.querySelector('[data-action=close]');
	const controlStyle = document.createElement('style');
	controlStyle.textContent = '.notes-tabs button.notes-maximize,.notes-tabs button.notes-close{display:grid;place-items:center;width:28px;height:28px;flex:0 0 28px;padding:0}.notes-maximize svg,.notes-close svg{display:block;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}';
	document.head.appendChild(controlStyle);
	const icon = path => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"></path></svg>`;
	const setWindowIcon = maximized => {
		maximize.innerHTML = icon(maximized ? 'M6 5V2H14V10H11 M2 5H11V14H2Z' : 'M3 3H13V13H3Z');
	};
	setWindowIcon(false);
	close.innerHTML = icon('M4 4L12 12M12 4L4 12');
	let editor, editorReady = false, drawingStarted = false;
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
	document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
		const showDrawing = button.dataset.tab === 'drawing';
		if (showDrawing && !notes.hidden) { saveNotes(); }
		if (!showDrawing && !drawing.hidden) { flushDrawing(); }
		notes.hidden = showDrawing; drawing.hidden = !showDrawing;
		document.querySelectorAll('[data-tab]').forEach(item => item.setAttribute('aria-selected', String(item === button)));
		if (showDrawing) { startDrawing(); }
	}));
	maximize.addEventListener('click', () => vscode.postMessage({ type: 'toggleMaximize' }));
	close.addEventListener('click', () => { flushDrawing(); saveNotes(); vscode.postMessage({ type: 'close' }); });
	window.addEventListener('message', event => {
		const message = event.data;
		if (message.type === 'drawMessage') { sendDrawing(message.message); return; }
		if (message.type === 'windowState') {
			// allow-any-unicode-next-line
			const label = message.maximized ? (zh ? '还原速记' : 'Restore notes') : (zh ? '最大化速记' : 'Maximize notes');
			maximize.setAttribute('aria-label', label); maximize.title = label; setWindowIcon(message.maximized);
			return;
		}
		if (message.type !== 'init') { return; }
		if (typeof message.value !== 'string') {
			// allow-any-unicode-next-line
			notes.textContent = zh ? '无法读取速记，请检查文件后重新打开。' : 'Could not read the notes. Check the file and reopen.';
			return;
		}
		editor = new Vditor('notes', {
			cdn: document.body.dataset.root, lang: document.body.dataset.language, height: '100%', mode: 'ir',
			theme: isDark() ? 'dark' : 'classic', cache: { enable: false }, value: message.value,
			input: value => vscode.postMessage({ type: 'save', value }),
			toolbar: ['headings', 'bold', 'italic', 'strike', '|', 'list', 'ordered-list', 'check', '|', 'quote', 'code', 'inline-code', 'link', 'table', '|', 'undo', 'redo', 'edit-mode'],
			preview: { theme: { current: isDark() ? 'dark' : 'light' }, hljs: { style: isDark() ? 'github-dark' : 'github' }, math: { engine: 'KaTeX' } },
			after: () => { editorReady = true; updateTheme(); renderIcons(); },
		});
	});
	vscode.postMessage({ type: 'ready' });
})();
