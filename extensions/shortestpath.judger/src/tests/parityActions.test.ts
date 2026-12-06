import fs from 'fs';
import os from 'os';
import path from 'path';
import { saveProblem } from '../parser';
import { persistImportedTests, persistTestcaseAction } from '../testcaseRepository';
import { Problem } from '../types';
jest.mock('vscode', () => ({
	workspace: { workspaceFolders: [], getConfiguration: () => ({ get: (_: string, fallback: unknown) => fallback }) },
	window: { showQuickPick: jest.fn(), showOpenDialog: jest.fn(), showSaveDialog: jest.fn() },
	Uri: { file: (fsPath: string) => ({ fsPath }) }, commands: { executeCommand: jest.fn() },
}), { virtual: true });
jest.mock('../i18n', () => ({ __esModule: true, default: (_: string, value: string) => value }));
jest.mock('../preferences', () => ({ getSaveLocationPref: () => '', getCollectProblemsInRoot: () => false }));
let root: string;
let problem: Problem;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'judger-actions-'));
	problem = { name: 'A', srcPath: path.join(root, 'main.cpp'), url: '', timeLimit: 1000, memoryLimit: 512, tests: [{ id: 1, input: '1', output: '2' }] } as Problem;
	fs.writeFileSync(problem.srcPath, 'int main(){}');
	jest.clearAllMocks();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test('SPOJ samples reject editing, deletion and sorting, including custom cases crossing them', async () => {
	problem.tests[0] = { ...problem.tests[0], origin: 'sample', sampleIndex: 0 };
	problem.shortestPath = true;
	saveProblem(problem.srcPath, problem);
	for (const action of ['delete', 'answer', 'input', 'output', 'up', 'down', 'disable'] as const) {
		expect(await persistTestcaseAction(problem.srcPath, 1, action, 'empty')).toBeUndefined();
	}
	const imported = persistImportedTests(problem.srcPath, [{ id: 1, input: 'custom', output: 'answer' }], true)!;
	expect(imported.tests).toEqual([problem.tests[0], { id: 2, input: 'custom', output: 'answer', origin: 'custom', sampleIndex: undefined }]);
	expect(await persistTestcaseAction(problem.srcPath, 2, 'up')).toBeUndefined();
});
