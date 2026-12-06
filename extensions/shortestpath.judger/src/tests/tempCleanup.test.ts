/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { existsSync } from 'fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { cleanJudgerTempFiles } from '../tempCleanup';

let root: string;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'judger-cleanup-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('a start drops tmp and legacy compiler output while keeping samples, cases and notes', async () => {
	const storage = path.join(root, '.shortestpath');
	const directory = path.join(storage, 'a.cpp');
	const legacy = path.join(directory, 'old.prob.judger');
	for (const folder of ['samples', 'testcases', 'tmp/outputs', 'bin/0123', 'old.prob.judger/outputs', 'old.prob.judger/generation']) {
		await fs.mkdir(path.join(directory, folder), { recursive: true });
	}
	await fs.mkdir(path.join(storage, 'bin'), { recursive: true });
	await fs.writeFile(path.join(directory, 'problem.json'), '{"version":2,"problem":{},"tests":[]}');
	await fs.writeFile(path.join(directory, 'samples/0.in'), 'sample');
	await fs.writeFile(path.join(directory, 'testcases/1.in'), 'case');
	await fs.writeFile(path.join(directory, 'notes.md'), 'note');
	await fs.writeFile(path.join(directory, 'tmp/a.bin'), 'binary');
	await fs.writeFile(path.join(directory, 'tmp/outputs/run.out'), 'output');
	await fs.writeFile(path.join(legacy, 'outputs/run.out'), 'output');
	await fs.writeFile(path.join(legacy, 'generation/0.in'), 'data');

	await cleanJudgerTempFiles([root]);

	expect([
		existsSync(path.join(directory, 'tmp')),
		existsSync(path.join(storage, 'bin')),
		existsSync(path.join(legacy, 'outputs')),
		existsSync(path.join(directory, 'samples/0.in')),
		existsSync(path.join(directory, 'testcases/1.in')),
		existsSync(path.join(directory, 'notes.md')),
		existsSync(path.join(directory, 'problem.json')),
		existsSync(path.join(legacy, 'generation/0.in')),
	]).toEqual([false, false, false, true, true, true, true, true]);
});
