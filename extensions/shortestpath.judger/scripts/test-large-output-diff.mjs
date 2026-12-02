/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { largeOutputDiff } from '../src/largeOutputDiff.ts';

test('large output differences show changes beyond the first ten lines', async () => {
	const prefix = 'matching line\n'.repeat(1000);
	const diff = await largeOutputDiff(prefix + 'expected value\n', prefix + 'actual value\n');
	assert.deepEqual(diff.lines, [{ lineNumber: 1001, expected: 'expected value', received: 'actual value', type: 'changed' }]);
});

test('inserted and deleted lines remain distinct', async () => {
	const added = await largeOutputDiff('a\nb', 'a\nx\nb');
	const removed = await largeOutputDiff('a\nx\nb', 'a\nb');
	assert.deepEqual(added.lines, [{ lineNumber: 2, expected: null, received: 'x', type: 'extra' }]);
	assert.deepEqual(removed.lines, [{ lineNumber: 2, expected: 'x', received: null, type: 'missing' }]);
});
