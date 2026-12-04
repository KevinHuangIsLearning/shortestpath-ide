/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import * as localTests from '../localTests';
import { parseProblemBindData } from '../shortestpathOjProtocol';
import { bindPayload } from './fixtures';

const snapshot = (): localTests.LocalTestsSnapshot => ({ sourcePath: '/A.cpp', status: 'idle', diagnostics: '', tests: [{ id: 1, input: '1\n', output: '1\n' }] });

test('SPJ fallback excludes interaction and programs that require a local grader', () => {
	const problem = parseProblemBindData(bindPayload);
	problem.judge.checkerType = 'testlib';
	problem.localTest = { enabled: false, reason: '' };
	assert.equal(localTests.canRunLocalTests(problem), true);
	for (const content of [
		{ interaction: {} },
		{ local_judging: { kind: 'grader' } },
		{ judge_runtime: { execution_mode: 'interactive', build_mode: 'standalone' } },
		{ judge_runtime: { execution_mode: 'batch', build_mode: 'grader' } },
	]) {
		problem.publicContent = content as NonNullable<typeof problem.publicContent>;
		assert.equal(localTests.canRunLocalTests(problem), false);
	}
	problem.publicContent = { local_judging: { kind: 'checker' }, judge_runtime: { execution_mode: 'batch', build_mode: 'standalone' } } as NonNullable<typeof problem.publicContent>;
	assert.equal(localTests.canRunLocalTests(problem), true);
});

test('local test snapshots reject malformed identities, test fields, and status', () => {
	assert.deepEqual(localTests.readLocalTestsSnapshot(snapshot()), snapshot());
	for (const value of [null, {}, { ...snapshot(), status: 'unknown' }, { ...snapshot(), tests: [{ id: '1', input: '', output: '' }] }, { ...snapshot(), tests: [{ id: 1, input: {}, output: '' }] }]) { assert.equal(localTests.readLocalTestsSnapshot(value), undefined); }
});
