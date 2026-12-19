/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const extension = path.resolve(__dirname, '../../extensions/shortestpath.judger');
const cases = {
	wrongLast: [16, 'WA'],
	wrongMiddle: [16, 'WA'],
	extraSeparator: [16, 'PE'],
	trailingSpaces: [1, 'AC'],
	different: [1, 'WA'],
	largeTrailingSpaces: [16, 'AC'],
	largeSeparators: [16, 'PE'],
	largeDifferent: [16, 'WA'],
};

function measure(file, scenario) {
	const { compareOutput } = require(file);
	const [mib, expectedVerdict] = cases[scenario];
	const count = mib * 1024 * 1024 / 8;
	const expected = '1234567\n'.repeat(count);
	const middle = expected.length / 2;
	const received = {
		wrongLast: () => expected.slice(0, -2) + '8\n',
		wrongMiddle: () => expected.slice(0, middle) + '9' + expected.slice(middle + 1),
		extraSeparator: () => expected.slice(0, middle) + ' ' + expected.slice(middle),
		trailingSpaces: () => '1234567 \n'.repeat(count),
		different: () => '7654321\n'.repeat(count),
		largeTrailingSpaces: () => '1234567 \n'.repeat(count),
		largeSeparators: () => '1234567 '.repeat(count),
		largeDifferent: () => '7654321\n'.repeat(count),
	}[scenario]();
	// Materialize both strings before timing, as when reading UTF-8 output files.
	const left = Buffer.from(expected).toString();
	const right = Buffer.from(received).toString();
	global.gc();
	const before = process.memoryUsage.rss();
	const start = performance.now();
	const verdict = compareOutput(left, right);
	const ms = performance.now() - start;
	const after = process.memoryUsage.rss();
	if (verdict !== expectedVerdict) { throw new Error(`${scenario}: ${verdict}`); }
	console.log(JSON.stringify({ verdict, ms, rssDelta: after - before }));
}

if (process.argv[2] === '--child') {
	measure(process.argv[3], process.argv[4]);
} else {
	// Use the current source and the same relative WASM path as the extension bundle.
	const { buildSync } = createRequire(path.resolve(__dirname, '../../build/package.json'))('esbuild');
	const dir = mkdtempSync(path.join(extension, '.perf-'));
	try {
		const file = path.join(dir, 'comparison.cjs');
		buildSync({ entryPoints: [path.join(extension, 'src/outputComparison.ts')], outfile: file, platform: 'node', format: 'cjs' });
		const results = {};
		for (const name of Object.keys(cases)) {
			results[name] = JSON.parse(execFileSync(process.execPath, ['--expose-gc', __filename, '--child', file, name]));
		}
		console.log(JSON.stringify(results, null, 2));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
