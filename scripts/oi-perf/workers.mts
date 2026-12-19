/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { type Blob, resolveObjectURL } from 'node:buffer';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { localizeMessages } from '../../src/vs/base/node/languagePackMessages.ts';

const repo = path.resolve(import.meta.dirname, '../..');
const bundle = path.resolve(process.argv[2] ?? path.join(repo, 'out-vscode-min'));
const html = readFileSync(path.join(bundle, 'vs/code/electron-browser/workbench/workbench.html'), 'utf8');
const metadata = /data-worker-nls="([^"]+)"/.exec(html)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
assert.ok(metadata, 'Build a desktop bundle with --nls first');
const manifest: Record<string, number[]> = JSON.parse(metadata);
assert.ok(Object.keys(manifest).length);
const defaults = readFileSync(path.join(bundle, 'nls.messages.json'));
const chinese = localizeMessages(
	readFileSync(path.join(bundle, 'nls.keys.json')), defaults,
	readFileSync(path.join(repo, '.build/extensions/MS-CEINTL.vscode-language-pack-zh-hans/translations/main.i18n.json'))
);

// Capture the real bootstrap Blob before URL revocation. Do not time thread creation or imports.
class CaptureWorker {
	readonly blob: Blob;
	onmessage!: (event: { data: { type: string } }) => void;

	constructor(url: string) {
		const blob = resolveObjectURL(url);
		assert.ok(blob);
		this.blob = blob;
		queueMicrotask(() => this.onmessage({ data: { type: 'vscode-worker-ready' } }));
	}
}
Object.assign(globalThis, {
	window: globalThis,
	_VSCODE_FILE_ROOT: 'vscode-file://vscode-app/C:/Program%20Files/ShortestPath%20IDE/resources/app/out/',
	_VSCODE_PRODUCT_JSON: JSON.parse(readFileSync(path.join(repo, 'product.json'), 'utf8')),
	Worker: CaptureWorker
});
const out = '../../out/vs';
const { WebWorkerService } = await import(`${out}/platform/webWorker/browser/webWorkerServiceImpl.js`);
const { FileAccess } = await import(`${out}/base/common/network.js`);
const service = new WebWorkerService();
const descriptors = Object.keys(manifest).map(file => ({
	label: path.basename(file), esmModuleLocation: FileAccess.asBrowserUri(file), file
}));

async function measure(messages: string[], workerNls: string) {
	Object.assign(globalThis, { document: { body: { dataset: { workerNls } } } });
	const workers: CaptureWorker[] = [];
	const start = performance.now();
	for (const descriptor of descriptors) {
		workers.push(await service._createWorker(descriptor));
	}
	const ms = performance.now() - start;
	const bytes: Record<string, number> = {};
	for (const [i, { label, file }] of descriptors.entries()) {
		const script = await workers[i].blob.text();
		const expression = /globalThis\._VSCODE_NLS_MESSAGES = (.*?);globalThis\._VSCODE_NLS_LANGUAGE/s.exec(script)?.[1];
		assert.ok(expression, label);
		bytes[label] = Buffer.byteLength(expression);
		const actual = runInNewContext(expression);
		const indices = manifest[file];
		assert.equal(Object.keys(actual).length, workerNls ? indices.length : messages.length, label);
		for (const index of indices) {
			assert.equal(typeof messages[index], 'string', label);
			assert.equal(actual[index], messages[index], label);
		}
	}
	return { ms: +ms.toFixed(2), totalBytes: Object.values(bytes).reduce((a, b) => a + b, 0), bytes };
}

for (const [language, catalog] of [['en', defaults.toString()], ['zh-cn', chinese]]) {
	const messages = JSON.parse(catalog);
	Object.assign(globalThis, { _VSCODE_NLS_MESSAGES: messages, _VSCODE_NLS_LANGUAGE: language });
	const full = await measure(messages, '');
	const selected = await measure(messages, metadata);
	console.log(JSON.stringify({ language, count: messages.length, full, selected }, null, 2));
}
