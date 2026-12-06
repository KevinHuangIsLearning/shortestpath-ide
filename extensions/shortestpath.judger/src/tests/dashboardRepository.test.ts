/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { readDashboard } from '../dashboardRepository';

let directory: string;
beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-')); });
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });
/** Write a problem in the current layout; its directory mirrors the source path. */
async function fixture(root: string, source: string, patch = {}, storage = path.join(root, '.shortestpath')) {
	const directory = path.join(storage, source);
	await fs.mkdir(directory, { recursive: true });
	await fs.mkdir(root, { recursive: true });
	await fs.writeFile(path.join(root, source), 'solution');
	const metadata = { name: '题目', group: 'Contest', url: 'https://oj.test/a', srcPath: path.join(root, source), ...patch };
	await fs.writeFile(path.join(directory, 'problem.json'), JSON.stringify({ version: 2, problem: metadata, tests: [] }));
	return directory;
}
test('multiple roots, mirrored source resolution, metadata only and corrupt isolation', async () => {
	const one = path.join(directory, 'one'), two = path.join(directory, 'two');
	const target = await fixture(one, 'a.cpp', { srcPath: '/previous/workspace/a.cpp', timeAcceptedAtUnixMs: 123 });
	await fixture(two, 'b.py');
	const manifest = path.join(target, 'problem.json');
	await fs.writeFile(path.join(one, '.shortestpath', 'broken.prob'), '{');
	const before = await fs.readFile(manifest, 'utf8');
	const data = await readDashboard([one, two]);
	expect([data.records.map(record => record.srcPath), data.skipped, await fs.readFile(manifest, 'utf8')]).toEqual([[path.join(one, 'a.cpp'), path.join(two, 'b.py')], 1, before]);
});
