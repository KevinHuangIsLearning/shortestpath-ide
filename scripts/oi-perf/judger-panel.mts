/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const assets = path.resolve(import.meta.dirname, '../../extensions/shortestpath.judger/dist');
const problem = {
	srcPath: '/tmp/main.cpp', name: 'Probe', url: '', group: '', timeLimit: 1000, memoryLimit: 256, interactive: false,
	tests: Array.from({ length: 128 }, (_, id) => ({ id, input: '1'.repeat(256), output: '1', disabled: id === 0 })),
};
const browser = await chromium.launch({ headless: true });
try {
	const page = await browser.newPage({ viewport: { width: 480, height: 800 } });
	await page.route('**/*', route => route.abort());
	await page.setContent('<div id="oj-shared-judger"><div id="oj-judger-app" class="judger-embedded"></div></div>');
	// The about:blank test page cannot resolve the relative tokens.css import.
	const styles = readFileSync(path.join(assets, 'app.css'), 'utf8');
	const css = styles.replace("@import url('./tokens.css');", readFileSync(path.join(assets, 'tokens.css'), 'utf8'));
	await page.addStyleTag({ content: `@scope (#oj-shared-judger) {\n${css}\n}` });
	await page.addScriptTag({ path: path.join(assets, 'frontend.module.js') });
	const session = await page.context().newCDPSession(page);
	await session.send('Performance.enable');
	const layouts = async () => (await session.send('Performance.getMetrics')).metrics.find(m => m.name === 'LayoutCount').value;
	const before = await layouts();
	const mount = await page.evaluate(async initial => {
		const config = {
			embeddedSourcePath: initial.srcPath, judgePreferences: { expandBehavior: 'failed', hiddenStatuses: [], clearBeforeLoad: false },
			translations: {}, locale: 'en', generatedJsonUri: 'data:application/json,%7B%7D',
			remoteServerAddress: '', remoteMessage: null, showLiveUserCount: false,
		};
		const height = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
		let reads = 0;
		Object.defineProperty(Element.prototype, 'scrollHeight', {
			...height, get() { reads++; return height.get.call(this); }
		});
		try {
			const start = performance.now();
			window.probe = window.mountEmbeddedJudger(document.getElementById('oj-judger-app'), config, [], message => {
				if (message.command === 'get-initial-problem') {
					initial.tests[1].input = 'edited';
					window.probe.receive({ command: 'new-problem', problem: initial });
				}
			});
			while (document.querySelectorAll('.case').length !== initial.tests.length) {
				if (performance.now() - start > 5000) { throw new Error('Expected all sample rows'); }
				await new Promise(requestAnimationFrame);
			}
			// Include layout even if no JS in the panel reads geometry.
			document.querySelector('.case').getBoundingClientRect();
			return { ms: +(performance.now() - start).toFixed(2), scrollHeightReads: reads };
		} finally {
			Object.defineProperty(Element.prototype, 'scrollHeight', height);
		}
	}, problem);
	mount.layouts = await layouts() - before;
	const observation = await page.evaluate(async source => {
		const frame = () => new Promise(requestAnimationFrame);
		await frame();
		await frame();
		const test = source.tests[100];
		const message = {
			command: 'run-single-result', problem: { ...source, tests: [test] },
			result: { id: test.id, verdict: 'WA', stdout: '2', stderr: '', code: 0, time: 1, signal: null, timeOut: false, pass: false },
		};
		const height = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
		let reads = 0;
		Object.defineProperty(Element.prototype, 'scrollHeight', {
			...height, get() { reads++; return height.get.call(this); }
		});
		try {
			const start = performance.now();
			window.probe.receive(message);
			while (document.querySelectorAll('.case.failed').length !== 1) {
				if (performance.now() - start > 3000) { throw new Error('Expected one failed row'); }
				await frame();
			}
			const ms = performance.now() - start;
			await frame();
			if (!document.querySelector(`[data-case-id="${test.id}"].failed .case-verdict-WA`)) {
				throw new Error('Wrong result or wrong row');
			}
			return { rows: source.tests.length, resultMs: +ms.toFixed(2), scrollHeightReads: reads };
		} finally {
			Object.defineProperty(Element.prototype, 'scrollHeight', height);
		}
	}, problem);
	console.log(JSON.stringify({ ...observation, mount }, null, 2));
} finally {
	await browser.close();
}
