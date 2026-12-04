/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySourceFileChanges } from '../sourceFileChanges';
test('deletion clears every local cache map while rename preserves data', () => {
	const cache = { sourcePaths: { a: '/workspace/a.cpp', b: '/workspace/b.cpp' }, problems: { a: { timer: 123 }, b: { timer: 456 } }, submissions: { a: [], b: [] }, editorials: { a: {}, b: {} }, previousStatements: { a: [], b: [] }, lastUsedAt: { a: 1, b: 2 }, recoveryContexts: { a: {}, b: {} } };
	assert.deepEqual(applySourceFileChanges(cache, { deleted: ['/workspace/a.cpp'], renamed: [{ oldPath: '/workspace/b.cpp', newPath: '/workspace/new.cpp' }] }), ['a']);
	for (const map of Object.values(cache)) { assert.equal(Object.hasOwn(map, 'a'), false); }
	assert.equal(cache.sourcePaths.b, '/workspace/new.cpp');
	assert.deepEqual(cache.problems.b, { timer: 456 });
});
