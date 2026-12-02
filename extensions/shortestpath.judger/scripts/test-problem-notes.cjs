/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const Module = require('node:module');
const { test } = require('node:test');

test('Markdown and embedded drawing share one API and isolate messages, flushing on switch and close', () => {
	class Element {
		constructor(dataset = {}) { this.dataset = dataset; this.listeners = {}; this.attributes = {}; this.hidden = false; this.style = {}; }
		addEventListener(type, handler) { this.listeners[type] = handler; }
		click() { this.listeners.click?.(); }
		setAttribute(name, value) { this.attributes[name] = value; }
	}
	const notes = new Element(), drawing = new Element(), notice = new Element(), max = new Element(), close = new Element();
	notice.hidden = true;
	const mdTab = new Element({ tab: 'notes' }), drawTab = new Element({ tab: 'drawing' });
	drawing.hidden = true; drawing.querySelector = () => notice;
	const appended = [], body = new Element({ root: 'local', drawRoot: 'draw', language: 'en_US' });
	body.classList = { contains: () => false }; body.append = item => appended.push(item);
	const document = { body, head: { appendChild() {} }, getElementById: id => ({ notes, drawing })[id], querySelector: selector => selector.includes('maximize') ? max : close, querySelectorAll: selector => selector === '[data-tab]' ? [mdTab, drawTab] : [], createElement: () => new Element() };
	const events = new Map(), sent = [], forwarded = [];
	const window = { addEventListener: (type, handler) => events.set(type, handler), dispatchEvent: event => { forwarded.push(event); events.get(event.type)?.(event); } };
	class Event { constructor(type) { this.type = type; } }
	class CustomEvent extends Event { constructor(type, options) { super(type); this.detail = options.detail; } }
	let acquisitions = 0, options, lastValue = 'text';
	class Vditor { constructor(_id, value) { options = value; } getValue() { return lastValue; } setTheme() {} }
	const api = { window, document, Event, CustomEvent, Vditor, MutationObserver: class { observe() {} }, acquireVsCodeApi: () => { acquisitions++; if (acquisitions > 1) { throw new Error('API acquired twice'); } return { postMessage: message => sent.push(message) }; } };
	vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/problem-notes.js'), 'utf8'), api);
	events.get('message')({ data: { type: 'init', value: 'text' } });
	options.after();
	assert.equal(notice.hidden, true);
	drawTab.click();
	assert.equal(appended[0].src, 'draw/webview.js');
	window.shortestpathDrawBridge.postMessage({ type: 'ready' });
	assert.equal(sent.at(-1).type, 'draw');
	events.get('message')({ data: { type: 'drawMessage', message: { type: 'init', snapshot: { scene: 'x' } } } });
	assert.equal(forwarded.at(-1).type, 'shortestpath-draw-message');
	assert.equal(options.value, 'text');
	mdTab.click();
	assert.ok(forwarded.some(event => event.type === 'shortestpath-draw-flush'));
	max.click(); assert.equal(sent.at(-1).type, 'toggleMaximize');
	events.get('message')({ data: { type: 'windowState', maximized: true } });
	assert.equal(max.attributes['aria-label'], 'Restore notes');
	lastValue = 'latest'; close.click();
	assert.equal(sent.at(-2).value, 'latest'); assert.equal(sent.at(-1).type, 'close');
	assert.equal(acquisitions, 1);
});

test('host routes draw messages, maximize result, and close to their owners', async () => {
	let command, receive, disposed = false;
	const messages = [], drawingMessages = [];
	const panel = { dispose() { disposed = true; }, onDidDispose() {}, webview: { cspSource: 'local', asWebviewUri: uri => uri, onDidReceiveMessage(handler) { receive = handler; }, postMessage(message) { messages.push(message); } } };
	const draw = { extensionUri: '/draw', activate: async () => ({ createEmbeddedDrawing: () => ({ handleMessage: async message => drawingMessages.push(message), flush: async () => {} }) }) };
	const vscode = { env: { language: 'en' }, ViewColumn: { Active: 1 }, ColorThemeKind: { Light: 1, HighContrastLight: 4 }, Uri: { file: fsPath => ({ scheme: 'file', fsPath }), joinPath: (root, ...parts) => [root, ...parts].join('/') }, extensions: { getExtension: () => draw }, window: { activeColorTheme: { kind: 1 }, createWebviewPanel: () => panel, showErrorMessage() {} }, commands: { registerCommand(_id, handler) { command = handler; return {}; }, executeCommand: async () => true } };
	const load = Module._load;
	Module._load = function (request, parent, isMain) {
		if (request === 'vscode') { return vscode; }
		if (request === './parser') { return { getProbSaveLocation: () => '/tmp/problem-notes-test' }; }
		return load.call(this, request, parent, isMain);
	};
	try {
		const { registerProblemNotes } = require('../out/problemNotes.js');
		registerProblemNotes({ extensionUri: '/judger', subscriptions: [] });
		await command('/workspace/a.cpp');
		receive({ type: 'draw', message: { type: 'ready' } });
		assert.deepEqual(drawingMessages, [{ type: 'ready' }]);
		receive({ type: 'toggleMaximize' }); await new Promise(resolve => setImmediate(resolve));
		assert.deepEqual(messages.at(-1), { type: 'windowState', maximized: true });
		receive({ type: 'close' }); assert.equal(disposed, true);
	} finally { Module._load = load; }
});
