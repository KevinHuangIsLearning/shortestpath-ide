/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { desktopWorkbenchChunks } from '../../build/lib/esbuild.ts';

// Serve only the compiled JS graph. Playwright request interception would add a
// round trip to the controller for every chunk and distort the comparison.
const root = path.resolve(process.argv[2] ?? 'out-vscode-min');
const workbench = 'vs/code/electron-browser/workbench/workbench.html';
const main = 'vs/workbench/workbench.desktop.main.js';
const html = readFileSync(path.join(root, workbench), 'utf8');
const preloads = Array.from(html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g),
	([, href]) => path.posix.join(path.posix.dirname(workbench), href));
assert.ok(preloads.includes(main), 'Expected a desktop release bundle');
const folder = existsSync(path.join(root, desktopWorkbenchChunks)) ? desktopWorkbenchChunks : 'workbench-modules.asar';
const chunks = readdirSync(path.join(root, folder)).filter(file => file.endsWith('.js'));
const lazy = chunks.filter(file => !file.startsWith('chunk-')).map(file => `${folder}/${file}`);
const allowed = new Set([main, ...chunks.map(file => `${folder}/${file}`)]);
const requests = new Set<string>();
const server = createServer((request, response) => {
	const file = request.url?.slice(1);
	if (!file) {
		response.writeHead(200, { 'Content-Type': 'text/html' });
		response.end('<!doctype html><meta charset="utf-8"><body></body>');
	} else if (allowed.has(file)) {
		requests.add(file);
		const source = path.join(root, file);
		response.writeHead(200, { 'Content-Type': 'text/javascript', 'Content-Length': statSync(source).size });
		createReadStream(source).pipe(response);
	} else {
		response.writeHead(404).end();
	}
});

const browser = await chromium.launch({ headless: true });
try {
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	const page = await browser.newPage();
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	await page.goto(`http://127.0.0.1:${address.port}/`);
	// Fixed sandbox inputs for top-level registrations only. Do not start Electron services.
	await page.evaluate(({ messages, product }) => {
		Object.assign(globalThis, {
			_VSCODE_FILE_ROOT: location.href,
			_VSCODE_NLS_MESSAGES: messages,
			_VSCODE_NLS_LANGUAGE: 'en',
			_VSCODE_PRODUCT_JSON: product,
			vscode: {
				process: { platform: 'darwin', arch: 'arm64', env: {}, type: 'renderer', versions: { electron: '43.0.0' }, on() {}, cwd: () => '/' },
				ipcRenderer: { on() {}, send() {} }, webFrame: {}, context: { configuration: () => ({ product }) }, webUtils: {}
			}
		});
	}, {
		messages: JSON.parse(readFileSync(path.join(root, 'nls.messages.json'), 'utf8')),
		product: JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../product.json'), 'utf8'))
	});
	const ms = await page.evaluate(async ({ preloads, main }) => {
		const start = performance.now();
		for (const file of preloads) {
			const link = document.createElement('link');
			link.rel = 'modulepreload';
			link.href = file;
			document.head.appendChild(link);
		}
		const workbench = await import('/' + main);
		if (typeof workbench.main !== 'function') { throw new Error('Missing workbench main'); }
		return performance.now() - start;
	}, { preloads, main });
	assert.deepEqual(requests, new Set(preloads));
	const sizes = preloads.map(file => statSync(path.join(root, file)).size);
	const deferred = await page.evaluate(async files => {
		const exports: Record<string, string[]> = {};
		for (const file of files) {
			const module = await import('/' + file);
			exports[file.split('/').pop()!.replace(/-[A-Z0-9]+\.js$/, '')] = Object.keys(module);
		}
		return exports;
	}, lazy);
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({
		chromium: browser.version(), ms: +ms.toFixed(2), chunks: sizes.length,
		bytes: sizes.reduce((a, b) => a + b, 0), largest: Math.max(...sizes), deferred
	}, null, 2));
} finally {
	await browser.close();
	server.close();
}
