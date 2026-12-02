/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const sent = [], handlers = {}, buttons = {};
const elements = Object.fromEntries(['conflict', 'local', 'remote'].map(id => [id, {
	hidden: false, addEventListener(_type, callback) { buttons[id] = callback; },
}]));
let current;
class Editor {
	constructor(_id, options) { this.options = options; this.value = options.value; current = this; }
	getValue() { return this.value; }
	setValue(value) { this.value = value; }
	setTheme() {}
	disabled() { this.readOnly = true; }
	type(value) { this.value = value; this.options.input(value); }
}
const context = {
	acquireVsCodeApi: () => ({ postMessage: value => sent.push(value) }),
	document: { body: { dataset: { root: 'root', language: 'en_US' }, classList: { contains: () => false } }, getElementById: id => elements[id], querySelectorAll: () => [], addEventListener: (name, callback) => { handlers[name] = callback; } },
	window: { addEventListener: (name, callback) => { handlers[name] = callback; } },
	MutationObserver: class { observe() {} }, Vditor: Editor,
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/markdown-editor.js'), 'utf8'), context);
const deliver = data => handlers.message({ data });
assert.equal(sent.shift().type, 'ready');
deliver({ type: 'update', content: 'initial', version: 1 });
current.options.after();
assert.equal(sent.length, 0, 'opening a document must not edit it');
current.type('first');
assert.equal(sent.shift().version, 1);
current.type('second');
assert.equal(sent.length, 0, 'only one edit can be in flight');
deliver({ type: 'ack', content: 'first', version: 2 });
assert.equal(sent.shift().content, 'second');
deliver({ type: 'conflict', content: 'external', version: 3 });
assert.equal(elements.conflict.hidden, false);
assert.equal(current.value, 'second', 'conflict must preserve local content');
buttons.local();
assert.equal(sent.shift().version, 3);
deliver({ type: 'ack', content: 'second', version: 4 });
deliver({ type: 'update', content: 'undo', version: 5 });
assert.equal(current.value, 'undo', 'external edits and undo must update the editor');
current.type('saved');
sent.shift();
handlers.keydown({ key: 's', metaKey: true, preventDefault() {} });
assert.equal(sent.length, 0, 'save must wait for the pending edit');
deliver({ type: 'ack', content: 'saved', version: 6 });
assert.equal(sent.shift().type, 'save');
console.log('Markdown editor synchronization checks passed');
