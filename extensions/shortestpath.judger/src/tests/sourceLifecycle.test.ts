/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import os from 'os';
import path from 'path';
import { readDashboard } from '../dashboardRepository';
import { reconcileSourceRecords } from '../sourceLifecycle';
let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'source-lifecycle-')); fs.mkdirSync(path.join(root, '.shortestpath')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const storage = (source: string) => path.join(root, '.shortestpath', path.relative(root, source));
function fixture(source: string) {
	fs.mkdirSync(path.dirname(source), { recursive: true }); fs.writeFileSync(source, 'code');
	const directory = storage(source);
	fs.mkdirSync(path.join(directory, 'testcases'), { recursive: true });
	fs.writeFileSync(path.join(directory, 'testcases', '1.in'), 'input');
	const metadata = { srcPath: source, workspaceRelativeSourcePath: path.relative(root, source), timeSpentMs: 1234, storageRevision: 'old', name: 'Problem', url: '' };
	fs.writeFileSync(path.join(directory, 'problem.json'), JSON.stringify({ version: 2, problem: metadata, tests: [{ id: 1, input: 'testcases/1.in', output: path.join(root, 'external.out') }] }));
	return directory;
}
test('deleted source removes the problem directory and legacy backups but preserves other sources and external tests', async () => {
	const source = path.join(root, 'a.cpp'), directory = fixture(source);
	const other = fixture(path.join(root, 'b.cpp'));
	fs.writeFileSync(path.join(root, 'external.out'), 'external');
	fs.mkdirSync(path.join(root, '.cph'));
	fs.writeFileSync(path.join(root, '.cph/backup.prob'), JSON.stringify({ name: 'Backup', srcPath: source }));
	fs.unlinkSync(source);
	const { records } = await readDashboard([root], undefined, true);
	expect(reconcileSourceRecords(records, [root], [], storage).deleted).toEqual([source]);
	expect(fs.existsSync(directory)).toBe(false);
	expect(fs.existsSync(path.join(root, '.cph/backup.prob'))).toBe(false);
	expect(fs.existsSync(path.join(other, 'problem.json'))).toBe(true);
	expect(fs.readFileSync(path.join(root, 'external.out'), 'utf8')).toBe('external');
	expect((await readDashboard([root])).records).toHaveLength(1);
});
test('a source deleted after the scan is still removed from the problem list', async () => {
	const source = path.join(root, 'late.cpp');
	const directory = fixture(source);
	const { records } = await readDashboard([root], undefined, true);
	fs.unlinkSync(source);
	expect(reconcileSourceRecords(records, [root], [], storage).deleted).toEqual([source]);
	expect(fs.existsSync(directory)).toBe(false);
});
test('directory rename moves the problem directory and keeps timing, tests and external paths', async () => {
	const source = path.join(root, 'old/a.cpp'), directory = fixture(source);
	const records = (await readDashboard([root], undefined, true)).records;
	fs.renameSync(path.join(root, 'old'), path.join(root, 'new'));
	const next = path.join(root, 'new/a.cpp'), destination = storage(next);
	expect(reconcileSourceRecords(records, [root], [{ oldPath: path.join(root, 'old'), newPath: path.join(root, 'new') }], storage).renamed).toEqual([{ oldPath: source, newPath: next }]);
	const stored = JSON.parse(fs.readFileSync(path.join(destination, 'problem.json'), 'utf8'));
	expect(stored.problem).toMatchObject({ srcPath: next, workspaceRelativeSourcePath: 'new/a.cpp', timeSpentMs: 1234 });
	expect(stored.problem.storageRevision).not.toBe('old');
	expect(stored.tests[0]).toEqual({ id: 1, input: 'testcases/1.in', output: path.join(root, 'external.out') });
	expect(fs.readFileSync(path.join(destination, stored.tests[0].input), 'utf8')).toBe('input');
	expect(fs.existsSync(directory)).toBe(false);
});
