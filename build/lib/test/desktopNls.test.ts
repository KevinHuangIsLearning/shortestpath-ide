/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { desktopNlsPlugin } from '../../vite/desktop-nls.ts';

function createFixture() {
	const root = mkdtempSync(join(tmpdir(), 'spide-vite-nls-'));
	const pack = join(root, 'extensions', 'test.language-pack-zh-hans');
	mkdirSync(join(root, 'out'), { recursive: true });
	mkdirSync(pack, { recursive: true });
	writeFileSync(join(pack, 'package.json'), JSON.stringify({ contributes: { localizations: [{ languageId: 'zh-cn', translations: [{ id: 'vscode', path: 'main.json' }] }] } }));
	const writeTranslations = (label: string) => writeFileSync(join(pack, 'main.json'), JSON.stringify({ contents: { module: { browse: label } } }));
	const writeMetadata = (keys: Array<string | { key: string }>, messages: string[]) => {
		writeFileSync(join(root, 'out/nls.keys.json'), JSON.stringify([['module', keys]]));
		writeFileSync(join(root, 'out/nls.messages.json'), JSON.stringify(messages));
	};
	writeMetadata(['background', { key: 'browse' }], ['Selection background', 'Browse']);
	writeTranslations('浏览');
	const plugin = desktopNlsPlugin(root);
	let invalidations = 0;
	let middleware!: (request: { url: string }, response: { statusCode: number; setHeader: (key: string, value: string) => void; end: (value: string) => void }, next: () => void) => void;
	assert.equal(typeof plugin.configureServer, 'function');
	if (typeof plugin.configureServer === 'function') {
		plugin.configureServer.call({} as never, { moduleGraph: { invalidateAll() { invalidations++; } }, middlewares: { use(handler: typeof middleware) { middleware = handler; } } } as never);
	}
	return {
		writeMetadata, writeTranslations, invalidations: () => invalidations,
		async transform(source = `localize('browse', 'Browse')`) {
			assert.equal(typeof plugin.transform, 'function');
			if (typeof plugin.transform === 'function') {
				const result = await plugin.transform.call({} as never, `import { localize } from './nls.js';\n` + source, join(root, 'src/module.ts'));
				return result && typeof result === 'object' && typeof result.code === 'string' ? result.code.split('\n').at(-1) : result;
			}
		},
		request(url = '/@shortestpath/nls?language=zh-cn') {
			let body = '', forwarded = false;
			const headers = new Map<string, string>();
			const response = { statusCode: 200, setHeader(key: string, value: string) { headers.set(key, value); }, end(value: string) { body = value; } };
			middleware({ url }, response, () => { forwarded = true; });
			return { status: response.statusCode, body, headers, forwarded };
		},
		dispose() { rmSync(root, { recursive: true, force: true }); }
	};
}

test('window reload refreshes Vite indices and translated messages together after a rebuild', async () => {
	const fixture = createFixture();
	try {
		assert.equal(await fixture.transform(), `localize(1, 'Browse')`);
		assert.deepEqual(JSON.parse(fixture.request().body), { language: 'zh-cn', messages: ['Selection background', '浏览'] });
		fixture.writeMetadata(['browse', 'background'], ['Browse', 'Selection background']);
		const response = fixture.request();
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('Cache-Control'), 'no-store');
		assert.deepEqual(JSON.parse(response.body).messages, ['浏览', 'Selection background']);
		assert.equal(await fixture.transform(), `localize(0, 'Browse')`);
		assert.equal(fixture.invalidations(), 1);
		fixture.request();
		assert.equal(fixture.invalidations(), 1);
	} finally { fixture.dispose(); }
});

test('uses fresh translations, English defaults, and source fallback for new or changed labels', async () => {
	const fixture = createFixture();
	try {
		fixture.writeTranslations('浏览网页');
		assert.deepEqual(JSON.parse(fixture.request().body).messages, ['Selection background', '浏览网页']);
		assert.deepEqual(JSON.parse(fixture.request('/@shortestpath/nls?language=en').body), { language: 'en', messages: ['Selection background', 'Browse'] });
		assert.equal(await fixture.transform(`localize('browse', 'Changed label')`), undefined);
		assert.equal(await fixture.transform(`localize('newLabel', 'New label')`), undefined);
		assert.equal(fixture.request('/other-resource').forwarded, true);
	} finally { fixture.dispose(); }
});

test('does not publish incomplete build metadata or replace the last coherent transform map', async () => {
	const fixture = createFixture();
	try {
		fixture.writeMetadata(['browse'], ['Browse', 'Selection background']);
		assert.equal(fixture.request().status, 503);
		assert.equal(fixture.invalidations(), 0);
		assert.equal(await fixture.transform(), `localize(1, 'Browse')`);
		fixture.writeMetadata(['browse'], ['Browse']);
		assert.deepEqual(JSON.parse(fixture.request().body).messages, ['浏览']);
		assert.equal(await fixture.transform(), `localize(0, 'Browse')`);
	} finally { fixture.dispose(); }
});
