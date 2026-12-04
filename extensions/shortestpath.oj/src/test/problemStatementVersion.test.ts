/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { appendPreviousStatementVersion, canReuseProblemSource, hasProblemStatementChanged } from '../problemStatementVersion';
import { parseProblemBindData } from '../shortestpathOjProtocol';
import { bindPayload } from './fixtures';

test('retains the complete old problem when its statement changes', () => {
	const previous = parseProblemBindData(bindPayload);
	const next = {
		...previous,
		statement: { ...previous.statement, description: { format: 'markdown' as const, content: '# 更新后的题目' } },
	};

	assert.equal(hasProblemStatementChanged(previous, next), true);
	assert.deepStrictEqual(appendPreviousStatementVersion([], previous), [previous]);
});

test('does not create a version for state-only updates or duplicate snapshots', () => {
	const previous = parseProblemBindData(bindPayload);
	const stateOnlyUpdate = {
		...previous,
		state: { ...previous.state, progress: { ...previous.state.progress, submitCount: 2 } },
	};

	assert.equal(hasProblemStatementChanged(previous, stateOnlyUpdate), false);
	assert.deepStrictEqual(appendPreviousStatementVersion([previous], previous), [previous]);
});


test('reuses code and cases only for the same account, target and statement', () => {
	const previous = { ...parseProblemBindData(bindPayload), accountId: '1', target: { kind: 'training' as const, problemId: '1', problemRef: bindPayload.problem.ref } };
	assert.equal(canReuseProblemSource(undefined, previous), false);
	assert.equal(canReuseProblemSource(previous, { ...previous, state: { ...previous.state, progress: { ...previous.state.progress, submitCount: 2 } } }), true);
	assert.equal(canReuseProblemSource(previous, { ...previous, accountId: '2' }), false);
	assert.equal(canReuseProblemSource(previous, { ...previous, target: { ...previous.target, kind: 'standalone' } }), false);
	assert.equal(canReuseProblemSource(previous, { ...previous, samples: [{ input: '2', output: '2', explanation: '' }] }), false);
});
