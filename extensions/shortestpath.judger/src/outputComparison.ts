/*---------------------------------------------------------------------------------------------
 * Part of ShortestPath Judger.
 * Licensed under GPL-3.0-or-later. See LICENSE for license information.
 *--------------------------------------------------------------------------------------------*/
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TokenDiff } from './types';

interface Comparator extends WebAssembly.Exports {
	memory: WebAssembly.Memory;
	prepare(units: number): number;
	normalize(offset: number, length: number, tokens: boolean): number;
	diff(boundary: number): number;
}

let moduleCache: WebAssembly.Module | undefined;
let reusable: Comparator | undefined;

function createComparator(): Comparator {
	moduleCache ??= new WebAssembly.Module(readFileSync(join(__dirname, '../dist/output_comparison.wasm')));
	return new WebAssembly.Instance(moduleCache).exports as Comparator;
}

// One state word followed by a reusable text block per side. The two outputs
// may shrink at different rates, so refill each side independently.
function equalNormalized(engine: Comparator, expected: string, received: string, tokens: boolean): boolean {
	const capacity = Math.min(64 * 1024, Math.max(expected.length, received.length));
	const stride = capacity + 1;
	const base = engine.prepare(2 * stride);
	function reader(text: string, offset: number) {
		const buffer = Buffer.from(engine.memory.buffer, base + offset * 2, stride * 2);
		buffer.writeUInt16LE(0, 0);
		let end = text.length;
		return () => {
			while (end) {
				const length = Math.min(end, capacity);
				buffer.write(text.slice(end - length, end), 2, 'utf16le');
				end -= length;
				const start = engine.normalize(offset, length, tokens);
				if (start !== length) { return buffer.subarray(2 + start * 2, 2 + length * 2); }
			}
			return undefined;
		};
	}
	const readLeft = reader(expected, 0);
	const readRight = reader(received, stride);
	let left = readLeft();
	let right = readRight();
	while (left && right) {
		const size = Math.min(left.length, right.length);
		if (left.compare(right, right.length - size, right.length, left.length - size, left.length) !== 0) { return false; }
		left = size === left.length ? readLeft() : left.subarray(0, -size);
		right = size === right.length ? readRight() : right.subarray(0, -size);
	}
	return !left && !right;
}

export function compareOutput(
	expected: string,
	received: string,
): 'AC' | 'PE' | 'WA' {
	if (expected === received) { return 'AC'; }
	// Compare equal blocks in place before copying large strings into WASM.
	const block = 64 * 1024;
	const shared = Math.min(expected.length, received.length);
	if (shared >= block) {
		let prefix = 0;
		let suffix = 0;
		while (prefix + block <= shared &&
			expected.slice(prefix, prefix + block) === received.slice(prefix, prefix + block)) {
			prefix += block;
		}
		while (prefix + suffix + block <= shared &&
			expected.slice(expected.length - suffix - block, expected.length - suffix) ===
			received.slice(received.length - suffix - block, received.length - suffix)) {
			suffix += block;
		}

		// Keep a common non-whitespace character on each cut edge. Otherwise
		// "ab" vs "a b" could lose the token boundary, and a blank line before
		// a common suffix could be mistaken for a trailing blank line.
		if (prefix) { prefix = Math.max(0, expected.slice(0, prefix).trimEnd().length - 1); }
		if (suffix) { suffix = Math.max(0, expected.slice(-suffix).trimStart().length - 1); }
		expected = expected.slice(prefix, expected.length - suffix);
		received = received.slice(prefix, received.length - suffix);
	}
	const engine = reusable ??= createComparator();
	if (equalNormalized(engine, expected, received, false)) { return 'AC'; }
	return equalNormalized(engine, expected.trimStart(), received.trimStart(), true) ? 'PE' : 'WA';
}

/** Preserve the inline diff limit even for very unequal output lengths. */
export function lcsTokenDiff(expected: string[], received: string[]): TokenDiff[] {
	const m = expected.length;
	const n = received.length;
	if (m * n > 1_000_000) { return []; }
	if (!m) { return received.map(token => ({ token, status: 'extra' })); }
	if (!n) { return expected.map(token => ({ token, status: 'missing' })); }

	// Only tokens present on the shorter side can match. At most 1000 IDs
	// are needed under the cell limit, leaving zero for all other tokens.
	const ids = new Map<string, number>();
	for (const token of m <= n ? expected : received) {
		if (!ids.has(token)) { ids.set(token, ids.size + 1); }
	}
	const engine = m * n > 64 * 1024 ? createComparator() : (reusable ??= createComparator());
	const offset = engine.prepare(m + n);
	const input = new Uint16Array(engine.memory.buffer, offset, m + n);
	for (let i = 0; i < m; i++) { input[i] = ids.get(expected[i]) ?? 0; }
	for (let j = 0; j < n; j++) { input[m + j] = ids.get(received[j]) ?? 0; }

	const start = engine.diff(m);
	// Allocating the traceback can grow WASM memory and detach the input view.
	const steps = new Uint16Array(engine.memory.buffer, offset + start * 2, m + n - start);
	const result: TokenDiff[] = [];
	const statuses = ['match', 'extra', 'missing'] as const;
	let i = 0, j = 0;
	for (const step of steps) {
		const status = statuses[step];
		const token = status === 'missing' ? expected[i] : received[j];
		if (status !== 'extra') { i++; }
		if (status !== 'missing') { j++; }
		result.push({ token, status });
	}
	return result;
}
