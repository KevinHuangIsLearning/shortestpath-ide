/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDiffComputer } from '@vscode/diff';
import type { DiffLine, DiffResult } from './types';

/** Use VS Code's diff algorithm and retain a bounded inline preview. */
export async function largeOutputDiff(expected: string, actual: string): Promise<DiffResult> {
	const computer = await createDiffComputer();
	const result = computer.computeDiff(expected, actual, { maxComputationTimeMs: 500, computeMoves: false });
	const lines: DiffLine[] = [];
	const truncate = (text: string) => text.length > 1024 ? text.slice(0, 1024) + '…' : text;
	for (const edit of result.edits.replacements) {
		const start = edit.range.start;
		const end = edit.range.endExclusive;
		let oldText = expected.slice(start, end);
		let newText = edit.newText;
		if (!oldText.includes('\n') && !newText.includes('\n')) {
			const lineStart = expected.lastIndexOf('\n', start - 1) + 1;
			const lineEnd = expected.indexOf('\n', end);
			const prefix = expected.slice(lineStart, start);
			const suffix = expected.slice(end, lineEnd < 0 ? expected.length : lineEnd);
			oldText = prefix + oldText + suffix;
			newText = prefix + newText + suffix;
		}
		const removed = oldText.split('\n');
		const added = newText.split('\n');
		if (removed[removed.length - 1] === '') { removed.pop(); }
		if (added[added.length - 1] === '') { added.pop(); }
		const lineNumber = expected.slice(0, start).split('\n').length;
		for (let index = 0; index < Math.max(removed.length, added.length) && lines.length < 10; index++) {
			const left = removed[index] === undefined ? null : truncate(removed[index]);
			const right = added[index] === undefined ? null : truncate(added[index]);
			lines.push({ lineNumber: lineNumber + index, expected: left, received: right, type: left === null ? 'extra' : right === null ? 'missing' : 'changed' });
		}
		if (lines.length === 10) { break; }
	}
	return { preview: true, timedOut: result.hitTimeout, isMatch: result.edits.replacements.length === 0 && !result.hitTimeout, lines, summary: '', tokenDiff: [] };
}
