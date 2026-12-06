import fs from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
jest.mock('vscode', () => ({ workspace: { workspaceFolders: [] } }), { virtual: true });
jest.mock('../preferences', () => ({ getSaveLocationPref: jest.fn(() => ''), getCollectProblemsInRoot: jest.fn(() => false) }));
import { getProblem, getProblemDirectory, migrateAllLegacyStorage } from '../parser';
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
