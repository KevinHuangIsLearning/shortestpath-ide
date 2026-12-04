/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as vscode from 'vscode';
import { SettingsNavigation, type SettingsPageHost } from '../settingsNavigation';

test('back waits for the current save and rejects late messages from a closed detail page', async () => {
	let handler!: (message: unknown) => unknown;
	let release!: () => void;
	const held = new Promise<void>(resolve => { release = resolve; });
	let restored = false;
	let disposed = false;
	let host!: SettingsPageHost;
	const webview = {
		html: 'root',
		onDidReceiveMessage(listener: typeof handler) { handler = listener; return { dispose() { disposed = true; } }; },
		async postMessage() { return true; }
	};
	const navigation = new SettingsNavigation(webview as unknown as vscode.Webview, html => html, () => { restored = true; webview.html = 'root'; });
	await navigation.open('detail', page => {
		host = page;
		page.webview.html = 'detail';
		page.webview.onDidReceiveMessage(() => held);
	});
	const save = handler({ type: 'save' });
	const back = navigation.back();
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(restored, false);
	release(); await save; await back;
	assert.equal(restored, true);
	assert.equal(disposed, true);
	host.webview.html = 'stale page';
	assert.equal(webview.html, 'root');
	assert.equal(await host.webview.postMessage({ type: 'saved' }), false);
	navigation.dispose();
});

test('leaving a loading detail page prevents its delayed render from replacing settings', async () => {
	let release!: () => void;
	const held = new Promise<void>(resolve => { release = resolve; });
	const webview = { html: 'root' };
	const navigation = new SettingsNavigation(webview as vscode.Webview, html => html, () => { webview.html = 'root'; });
	const opening = navigation.open('slow page', async host => { await held; host.webview.html = 'late detail'; });
	await new Promise(resolve => setImmediate(resolve));
	await navigation.back(); release(); await opening;
	assert.equal(webview.html, 'root');
	assert.equal(navigation.active, false);
	navigation.dispose();
});
