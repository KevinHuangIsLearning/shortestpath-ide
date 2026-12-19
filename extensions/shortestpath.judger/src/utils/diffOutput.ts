/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { DiffLine, DiffResult } from '../types';
import { lcsTokenDiff } from '../outputComparison';

function normalizeLines(raw: string): string[] {
	return raw.split('\n').map(line => line.trimEnd());
}

function tokenize(raw: string): string[] {
	return raw.split(/(\n|[ \t]+)/).filter(token => token.length > 0);
}

/**
 * Compares expected and received program output.
 * Produces both a line-level summary and a token-level LCS diff
 * for GFG-style inline rendering.
 *
 * @param expected - The expected output string (from the testcase)
 * @param received - The actual stdout from the program run
 */
export function diffOutput(expected: string, received: string): DiffResult {
	// LCS uses O(m*n) memory. Avoid letting a large output take down the
	// extension host or the webview; the raw output is still shown separately.
	if (expected.length + received.length > 200_000) {
		return {
			isMatch: false,
			lines: [],
			summary: 'Output is too large to diff safely.',
			tokenDiff: [],
		};
	}

	// Normalize only once. trimEnd avoids backtracking over long runs of spaces.
	const expText = expected.replace(/\r\n/g, '\n').trimEnd();
	const recText = received.replace(/\r\n/g, '\n').trimEnd();
	const expLines = normalizeLines(expText);
	const recLines = normalizeLines(recText);
	const maxLen = Math.max(expLines.length, recLines.length);
	const lines: DiffLine[] = [];

	for (let i = 0; i < maxLen; i++) {
		const exp = i < expLines.length ? expLines[i] : null;
		const rec = i < recLines.length ? recLines[i] : null;

		let type: DiffLine['type'];
		if (exp === null) {
			type = 'extra';
		} else if (rec === null) {
			type = 'missing';
		} else if (exp === rec) {
			type = 'match';
		} else {
			type = 'changed';
		}

		lines.push({ lineNumber: i + 1, expected: exp, received: rec, type });
	}

	const isMatch = lines.every((l) => l.type === 'match');
	const diffCount = lines.filter((l) => l.type !== 'match').length;
	const summary = isMatch
		? 'All lines match.'
		: `${diffCount} line${diffCount === 1 ? '' : 's'} differ${diffCount === 1 ? 's' : ''
		}.`;

	// Token-level LCS diff (for inline GFG-style rendering)
	const expTokens = tokenize(expText);
	const recTokens = tokenize(recText);
	const tokenDiff = lcsTokenDiff(expTokens, recTokens);

	return { isMatch, lines, summary, tokenDiff };
}

/** Scan output line by line and retain only the first ten differing rows. */
export function diffOutputPreview(expected: string, received: string): DiffResult {
	function* outputLines(raw: string): Generator<string> {
		const text = raw.trimEnd();
		let offset = 0;
		while (offset < text.length) {
			const end = text.indexOf('\n', offset);
			const stop = end < 0 ? text.length : end;
			yield text.slice(offset, stop).trimEnd();
			if (end < 0) { break; }
			offset = end + 1;
		}
	}
	const truncate = (line: string | null): string | null => line !== null && line.length > 1024 ? line.slice(0, 1024) + '…' : line;
	const exp = outputLines(expected), actual = outputLines(received);
	const lines: DiffLine[] = [];
	for (let lineNumber = 1; lines.length < 10; lineNumber++) {
		const left = exp.next(), right = actual.next();
		if (left.done && right.done) { break; }
		const expectedLine = left.done ? null : left.value;
		const receivedLine = right.done ? null : right.value;
		if (expectedLine === receivedLine) { continue; }
		lines.push({
			lineNumber,
			expected: truncate(expectedLine),
			received: truncate(receivedLine),
			type: expectedLine === null ? 'extra' : receivedLine === null ? 'missing' : 'changed',
		});
	}
	return { preview: true, isMatch: lines.length === 0, lines, summary: '', tokenDiff: [] };
}
