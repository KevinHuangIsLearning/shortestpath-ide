/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CaseView from '../webview/frontend/CaseView';

test('file-backed input and answer render file actions instead of textareas', () => {
	Object.defineProperty(globalThis, 'window', { value: { translations: {} }, configurable: true });
	try {
		const html = renderToStaticMarkup(<CaseView num={1}
			case={{ id: 1, testcase: { id: 1, input: '', output: '', inputPath: '/large.in', outputPath: '/large.out' }, result: null }}
			rerun={() => { }} updateCase={() => { }} notify={() => { }} copyText={() => { }}
			forceRunning={false} forceChecking={false} stop={() => { }} openFile={() => { }} />);
		expect(html).toContain('/large.in');
		expect(html).toContain('/large.out');
		expect(html).not.toContain('<textarea');
	} finally { Reflect.deleteProperty(globalThis, 'window'); }
});

test('testcase cards render their menu anchor when the menu callback is available', () => {
	Object.defineProperty(globalThis, 'window', { value: { translations: {} }, configurable: true });
	try {
		const html = renderToStaticMarkup(<CaseView num={1}
			case={{ id: 1, testcase: { id: 1, input: '41', output: '42' }, result: null }}
			rerun={() => { }} updateCase={() => { }} notify={() => { }} copyText={() => { }} more={() => { }}
			forceRunning={false} forceChecking={false} stop={() => { }} openFile={() => { }} />);
		expect(html).toContain('data-case-menu-anchor="true"');
		expect(html).toContain('codicon-ellipsis');
	} finally { Reflect.deleteProperty(globalThis, 'window'); }
});

test('file-backed results show a bounded inline difference without a comparison button', () => {
	Object.defineProperty(globalThis, 'window', { value: { translations: { caseActionCompare: 'Compare' } }, configurable: true });
	try {
		const html = renderToStaticMarkup(<CaseView num={1}
			case={{
				id: 1, testcase: { id: 1, input: '', output: '', inputPath: '/large.in', outputPath: '/large.out' },
				result: { id: 1, pass: false, verdict: 'WA', stdout: 'must-not-render', stderr: 'must-not-render-stderr', stdoutPath: '/actual.out', stderrPath: '/actual.err', code: 0, signal: null, time: 1, timeOut: false, diff: { preview: true, isMatch: false, summary: '', tokenDiff: [], lines: [{ lineNumber: 23, expected: 'old', received: 'new', type: 'changed' }] } }
			}}
			rerun={() => { }} updateCase={() => { }} notify={() => { }} copyText={() => { }}
			forceRunning={false} forceChecking={false} stop={() => { }} openFile={() => { }} />);
		expect(html).toContain('/actual.out');
		expect(html).not.toContain('Compare');
		expect(html).toContain('output-diff-preview');
		expect(html).toContain('old');
		expect(html).toContain('new');
		expect(html).not.toContain('<textarea');
		expect(html).not.toContain('must-not-render');
	} finally { Reflect.deleteProperty(globalThis, 'window'); }
});
