import fs from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
jest.mock('vscode', () => ({ workspace: { workspaceFolders: [] } }), { virtual: true });
jest.mock('../preferences', () => ({ getSaveLocationPref: jest.fn(() => ''), getCollectProblemsInRoot: jest.fn(() => false) }));
import { getProblem, getProblemDirectory, migrateAllLegacyStorage, removeProblem, saveProblem } from '../parser';
import { readDashboard } from '../dashboardRepository';
import { cleanJudgerTempFiles } from '../tempCleanup';
import * as vscode from 'vscode';

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'judger-migrate-'));
	Object.defineProperty(vscode.workspace, 'workspaceFolders', { value: [{ uri: { fsPath: root } }], configurable: true });
});
afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
	Object.defineProperty(vscode.workspace, 'workspaceFolders', { value: [], configurable: true });
	jest.clearAllMocks();
});
const legacyBase = (source: string) => path.join(path.dirname(source), '.shortestpath', `.${path.basename(source)}_${crypto.createHash('md5').update(source).digest('hex')}.prob`);

test('opening the parent leaves the child workspace records, samples and AC status intact', async () => {
	const child = path.join(root, 'round');
	const source = path.join(child, 'task.cpp');
	const useWorkspace = (folder: string) => Object.defineProperty(vscode.workspace, 'workspaceFolders', { value: [{ uri: { fsPath: folder } }], configurable: true });
	fs.mkdirSync(child);
	fs.writeFileSync(source, 'int main(){}');
	useWorkspace(child);
	const problem = {
		srcPath: source, name: 'Child', group: '', url: '', interactive: false, timeLimit: 1000, memoryLimit: 256,
		timeAcceptedAtUnixMs: 123, tests: [{ id: 1, input: '42', output: '84', origin: 'sample' as const, sampleIndex: 0 }],
	};
	saveProblem(source, problem);
	const temp = path.join(getProblemDirectory(source), 'tmp', 'run.out');
	fs.mkdirSync(path.dirname(temp), { recursive: true });
	fs.writeFileSync(temp, '84');
	const legacy = path.join(child, '.cph', path.basename(legacyBase(source)));
	fs.mkdirSync(path.dirname(legacy));
	fs.writeFileSync(legacy, JSON.stringify(problem));

	useWorkspace(root);
	saveProblem(path.join(root, 'task.cpp'), { ...problem, srcPath: path.join(root, 'task.cpp'), name: 'Parent' });
	await migrateAllLegacyStorage([root]);
	await cleanJudgerTempFiles([root]);
	expect((await readDashboard([root])).records.map(record => record.name)).toEqual(['Parent']);
	expect(getProblem(source)).toBeNull();
	removeProblem(source);
	useWorkspace(child);
	expect(fs.readFileSync(legacy, 'utf8')).toBe(JSON.stringify(problem));
	expect(fs.readFileSync(temp, 'utf8')).toBe('84');
	expect(getProblem(source)).toMatchObject({ name: 'Child', timeAcceptedAtUnixMs: 123, tests: [{ input: '42', output: '84' }] });
});

test('a start migrates every legacy record into the problem directory without changing external references', async () => {
	const source = path.join(root, 'legacy-large.cpp');
	const legacy = legacyBase(source);
	const snapshot = path.join(`${legacy}.judger`, 'b'.repeat(32));
	const managed = path.join(`${legacy}.judger`, 'files', 'old.in');
	const external = path.join(root, 'external.out');
	fs.mkdirSync(snapshot, { recursive: true });
	fs.mkdirSync(path.dirname(managed), { recursive: true });
	fs.writeFileSync(path.join(snapshot, '0.out'), 'ok');
	fs.writeFileSync(managed, 'x'.repeat(70000)); fs.writeFileSync(external, 'answer');
	fs.writeFileSync(path.join(`${legacy}.judger`, 'problem.json'), JSON.stringify({
		version: 1, generation: 'b'.repeat(32),
		problem: { srcPath: source, name: 'A', url: '', interactive: false, timeLimit: 1000, memoryLimit: 256, group: '' },
		tests: [{ id: 1, input: '0.in', output: '0.out', inputPath: managed, outputPath: external }],
	}));
	fs.writeFileSync(source, 'int main(){}');

	expect(await migrateAllLegacyStorage([root])).toBe(1);

	const migrated = getProblem(source)!;
	expect([migrated.tests[0].inputPath!.startsWith(getProblemDirectory(source)), migrated.tests[0].outputPath, fs.readFileSync(migrated.tests[0].inputPath!, 'utf8').length]).toEqual([true, external, 70000]);
	expect(fs.existsSync(`${legacy}.judger`)).toBe(false);
});
