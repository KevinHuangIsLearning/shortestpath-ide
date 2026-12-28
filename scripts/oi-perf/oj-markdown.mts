/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium } from 'playwright';
import { sharedShikiAssets } from '../../extensions/shortestpath.oj/.shiki-assets.mts';

const root = path.resolve(import.meta.dirname, '../../extensions/shortestpath.oj');
const { build } = createRequire(path.join(root, 'package.json'))('esbuild');
const { outputFiles } = await build({
	absWorkingDir: root, entryPoints: ['src/protectedReaderMarkdown.ts'],
	plugins: [sharedShikiAssets()],
	bundle: true, format: 'iife', globalName: 'oj', target: 'es2022', minify: true, write: false,
});
const template = readFileSync(path.join(root, 'resources/problemView.html'), 'utf8');
const policy = template.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
if (!policy) { throw new Error('Problem Webview CSP missing'); }

const prose = Array.from({ length: 240 }, (_, i) =>
	// allow-any-unicode-next-line
	`### 第 ${i + 1} 段\n\n给定 **一个序列** 和一个整数 \`n\`，请输出满足条件的下标。[说明](./notes)\n\n- 输入一行整数。\n- 输出答案。`).join('\n\n');
const cases = [
	// allow-any-unicode-next-line
	['formula', '# 题目\n\n求 $x^2+y^2$。'],
	['prose', prose],
	['cpp', prose + '\n\n> ~~~c++\n> int main() { return 0; }\n> ~~~'],
	['other', '~~~constructor\n<script>x</script>\n~~~\n\n![x](a.png)\n\n~~~text\nhello\n~~~'],
];

const browser = await chromium.launch({ headless: true });
try {
	const page = await browser.newPage();
	const assets: string[] = [];
	await page.route('**/*', route => {
		const url = new URL(route.request().url());
		if (url.origin !== 'http://localhost') { return route.abort(); }
		if (/^\/out\/shiki\/(langs|themes|chunks)\/[\w-]+\.mjs$/.test(url.pathname)) {
			assets.push(url.pathname);
			return route.fulfill({ contentType: 'text/javascript', path: path.join(root, url.pathname) });
		}
		switch (url.pathname) {
			case '/': return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy.replaceAll('{{CSP_SOURCE}}', `'self'`)}"><body></body>` });
			case '/out/onig.wasm': return route.fulfill({ contentType: 'application/wasm', path: path.join(root, 'out/onig.wasm') });
			case '/out/script.js': return route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text });
			default: return route.abort();
		}
	});
	await page.goto('http://localhost/');
	await page.addScriptTag({ url: 'http://localhost/out/script.js' });
	const results = await page.evaluate(async samples => {
		const { oj } = window as Window & { oj: typeof import('../../extensions/shortestpath.oj/src/protectedReaderMarkdown.js') };
		let requests = 0;
		const start = performance.now();
		const render = oj.createProtectedMarkdownRenderer(() => 'github-dark', async () => {
			requests++;
			const response = await fetch('/out/onig.wasm');
			return response.arrayBuffer();
		});
		const rows = [];
		for (const [name, text] of samples) {
			const before = name === 'formula' ? start : performance.now();
			const html = await render(text, 'https://shortestpath.cn/topic/42');
			rows.push({ name, ms: performance.now() - before, requests, html });
		}
		render.dispose();
		return rows;
	}, cases);
	console.log(JSON.stringify({ chromium: browser.version(), assets, results: results.map(({ html, ...row }) => ({
		...row, sha256: createHash('sha256').update(html).digest('hex')
	})) }, null, 2));
} finally {
	await browser.close();
}
