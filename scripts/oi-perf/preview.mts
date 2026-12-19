/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { largeOutputDiff } from '../../extensions/shortestpath.judger/src/largeOutputDiff.ts';

const cases = {
	last: { count: 131072, lineNumber: 131072, received: '2' },
	middle: { count: 524288, lineNumber: 262145, received: '9234567' },
};

if (process.argv[2] === '--child') {
	const { count, lineNumber, received } = cases[process.argv[3]];
	const row = '1234567\n';
	const expected = Buffer.from(row.repeat(count)).toString();
	const actual = Buffer.from(row.repeat(lineNumber - 1) + received + '\n' + row.repeat(count - lineNumber)).toString();
	global.gc();
	const before = process.memoryUsage.rss();
	const start = performance.now();
	const result = await largeOutputDiff(expected, actual);
	const ms = performance.now() - start;
	const rssDelta = process.memoryUsage.rss() - before;
	assert.deepEqual(result.lines, [{ lineNumber, expected: '1234567', received, type: 'changed' }]);
	console.log(JSON.stringify({ ms, rssDelta, timedOut: result.timedOut }));
} else {
	const results = {};
	for (const name of Object.keys(cases)) {
		results[name] = JSON.parse(execFileSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--child', name]));
	}
	console.log(JSON.stringify(results, null, 2));
}
