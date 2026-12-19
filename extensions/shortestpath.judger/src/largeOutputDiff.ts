/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDiffComputer } from '@vscode/diff';
import type { DiffLine, DiffResult } from './types';

// Avoid materializing two full arrays of lines when only one row changed.
// Keep its terminating newline for VS Code's character-level alignment.
function singleChangedLine(expected: string, actual: string) {
	const shared = Math.min(expected.length, actual.length);
	let start = 0;
	let lineNumber = 1;
	let i = 0;
	while (i < shared && expected.charCodeAt(i) === actual.charCodeAt(i)) {
		if (expected.charCodeAt(i) === 10) {
			start = i + 1;
			lineNumber++;
		}
		i++;
	}
	const left = expected.indexOf('\n', i);
	const right = actual.indexOf('\n', i);
	if ((left < 0) !== (right < 0)) { return undefined; }
	if (left >= 0 && expected.slice(left) !== actual.slice(right)) { return undefined; }

	const oldLine = expected.slice(start, left < 0 ? expected.length : left + 1);
	const newLine = actual.slice(start, right < 0 ? actual.length : right + 1);
	// Empty rows may be aligned as insertions or deletions in the full document.
	if (!oldLine.trim() || !newLine.trim()) { return undefined; }
	return { oldLine, newLine, lineNumber };
}

/** Use VS Code's diff algorithm and retain a bounded inline preview. */
export async function largeOutputDiff(expected: string, actual: string): Promise<DiffResult> {
	const change = singleChangedLine(expected, actual);
	if (change) {
		expected = change.oldLine;
		actual = change.newLine;
	}
	const computer = await createDiffComputer();
	const result = computer.computeDiff(expected, actual, { maxComputationTimeMs: 500, computeMoves: false });
	const lines: DiffLine[] = [];
	let lineNumber = change?.lineNumber ?? 1;
	let offset = 0;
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
		// One lookahead distinguishes a trailing newline from an empty preview row.
		const limit = 10 - lines.length + 1;
		const removed = oldText.split('\n', limit);
		const added = newText.split('\n', limit);
		if (removed[removed.length - 1] === '') { removed.pop(); }
		if (added[added.length - 1] === '') { added.pop(); }
		// Replacement offsets are sorted. Count each preceding newline just once.
		for (; offset < start; offset++) {
			if (expected.charCodeAt(offset) === 10) { lineNumber++; }
		}
		for (let index = 0; index < Math.max(removed.length, added.length) && lines.length < 10; index++) {
			const left = removed[index] === undefined ? null : truncate(removed[index]);
			const right = added[index] === undefined ? null : truncate(added[index]);
			lines.push({ lineNumber: lineNumber + index, expected: left, received: right, type: left === null ? 'extra' : right === null ? 'missing' : 'changed' });
		}
		if (lines.length === 10) { break; }
	}
	return { preview: true, timedOut: result.hitTimeout, isMatch: result.edits.replacements.length === 0 && !result.hitTimeout, lines, summary: '', tokenDiff: [] };
}
