/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { mergeSubmissionHistory, } from '../submissionHistory';

suite('ShortestPath OJ submission history', () => {

	test('replaces a saved submission with its latest final summary', () => {
		const entries = mergeSubmissionHistory([{ submissionId: '1', status: 'WA', score: 0, maxTimeMs: 4, maxMemoryKB: 1024, judgedAt: '2026-08-11T08:00:00Z' }], { submissionId: '1', status: 'AC', score: 100, maxTimeMs: 5, maxMemoryKB: 2048, judgedAt: '2026-08-11T08:01:00Z' });
		assert.deepStrictEqual(entries, [{ submissionId: '1', status: 'AC', score: 100, maxTimeMs: 5, maxMemoryKB: 2048, judgedAt: '2026-08-11T08:01:00Z' }]);
	});


});
