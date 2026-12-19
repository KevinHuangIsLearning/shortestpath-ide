/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { nativeRunnerName } from '../../extensions/shortestpath.judger/src/nativeRunnerName.ts';

// A short, already installed program isolates process startup and exit from compilation.
if (process.platform === 'win32') { throw new Error('This benchmark requires /bin/cat'); }
const dist = path.resolve(import.meta.dirname, '../../extensions/shortestpath.judger/dist');
const run = promisify(execFile);
const runners = process.argv.slice(2);
if (!runners.length) {
	runners.push(path.join(dist, 'native', nativeRunnerName(path.join(dist, 'static/tools/runner.cpp'), process.platform)));
}
const root = await mkdtemp(path.join(os.tmpdir(), 'spide-runner-'));
try {
	const samples = await Promise.all(Array.from({ length: 10 }, async (_, i) => {
		const paths = ['input', 'output', 'stderr', 'metrics'].map(name => path.join(root, name + i));
		const input = i + ' 17\n';
		await writeFile(paths[0], input);
		return { paths, input };
	}));
	for (const runner of runners) {
		const start = performance.now();
		for (const { paths } of samples) {
			await run(path.resolve(runner), ['/bin/cat', ...paths, '3000', '0', '65536', '30000'], { timeout: 32000 });
		}
		const batchMs = +(performance.now() - start).toFixed(2);
		for (const { paths, input } of samples) {
			const [, output, stderr, metrics] = paths;
			const result = JSON.parse(await readFile(metrics, 'utf8'));
			if (result.code !== 0 || result.signal || result.timeOut || await readFile(output, 'utf8') !== input || await readFile(stderr, 'utf8')) {
				throw new Error('Invalid runner output for ' + runner);
			}
			// A following candidate must produce its own output and metrics.
			await Promise.all(paths.slice(1).map(file => rm(file)));
		}
		console.log(JSON.stringify({ runner: path.basename(runner), samples: samples.length, batchMs }));
	}
} finally {
	await rm(root, { recursive: true, force: true });
}
