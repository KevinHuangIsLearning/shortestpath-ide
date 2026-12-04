jest.mock('vscode', () => ({ workspace: { getConfiguration: jest.fn(() => ({ get: (_key: string, fallback: unknown) => fallback })) } }), {
	virtual: true,
});
jest.mock('../executions', () => ({
	runTestCase: jest.fn(),
	runInteractiveTestCase: jest.fn(),
	runCustomChecker: jest.fn(),
}));
import { runInteractiveTestCase, runTestCase } from '../executions';
import { executeAndJudgeTestCase } from '../testCaseExecution';
import { Language } from '../types';

test('invalid checker configuration fails before starting an interactive solution', async () => {
	const result = await executeAndJudgeTestCase({} as Language, '/solution', {
		id: 1,
		input: '',
		expectedOutput: '',
		interactorPath: '/interactor',
		configurationError: 'Checker does not exist',
		failOnStderr: false,
	});
	expect(result.pass).toBe(false);
	expect(result.stderr).toBe('Checker does not exist');
	expect(runTestCase).not.toHaveBeenCalled();
	expect(runInteractiveTestCase).not.toHaveBeenCalled();
});

test('interactor WA cleanup does not become a solution RE; an actual solution crash still does', async () => {
    const run = { stdout: '', stderr: '', code: null, signal: 'SIGKILL', time: 1, timeOut: false };
    const checker = { ...run, code: 1, signal: null };
    (runInteractiveTestCase as jest.Mock).mockResolvedValue({ run, checker, solutionTerminatedByJudge: true });
    const options = { id: 1, input: '', expectedOutput: '', interactorPath: '/interactor', failOnStderr: false };
    expect((await executeAndJudgeTestCase({} as Language, '/solution', options)).verdict).toBe('WA');
    (runInteractiveTestCase as jest.Mock).mockResolvedValue({ run: { ...run, signal: 'SIGSEGV' }, checker: { ...checker, code: 0 }, solutionTerminatedByJudge: false });
    expect((await executeAndJudgeTestCase({} as Language, '/solution', options)).verdict).toBe('RE');
});
