import { retainExecutable } from '../executableCleanup';
import { AuxiliaryPrograms } from '../auxiliaryPrograms';
import { problemLanguage } from '../problemOptions';
import { Problem, TestCase } from '../types';
import { runSingleAndSave } from './processRunSingle';
import { compileFile, getBinSaveLocation } from '../compiler';
import { wasKillRequested } from '../executions';
import { getLanguage } from '../utils';
import { getJudgeViewProvider } from '../extension';

/**
 * Run every testcase in a problem one by one. Waits for the first to complete
 * before running next. `runSingleAndSave` takes care of saving.
 **/
export default async (problem: Problem) => {
    globalThis.logger.log('Run all started', problem);
    const language = problemLanguage(getLanguage(problem.srcPath), problem);
    const executable = retainExecutable(getBinSaveLocation(problem.srcPath, language), problem.srcPath);
    try {
        const didCompile = await compileFile(problem.srcPath, { instrumentation: !problem.interactorPath, language });
        // Keep the first record for each ID, matching single-run lookup for older records.
        const testsById = new Map<number, TestCase>();
        for (const testCase of problem.tests) {
            if (!testsById.has(testCase.id)) { testsById.set(testCase.id, testCase); }
        }
        if (!didCompile) {
            // One compilation, one notification. Keep the executed snapshots so
            // edits made while the compiler was running still invalidate results.
            const tests = problem.tests.filter(test => !test.disabled).map(test => testsById.get(test.id) ?? test);
            if (tests.length) {
                getJudgeViewProvider().extensionToJudgeViewMessage({
                    command: 'run-all-compile-failed',
                    srcPath: problem.srcPath,
                    name: problem.name,
                    tests,
                    result: { pass: false, verdict: wasKillRequested() ? 'STOP' : 'CE', stdout: '', stderr: '', code: 1, signal: null, time: 0, timeOut: false },
                });
            }
            return false;
        }
        const artifacts = new AuxiliaryPrograms();
        try {
            for (const testCase of problem.tests) {
                if (testCase.disabled) { continue; }
                if (wasKillRequested()) { break; }
                getJudgeViewProvider().extensionToJudgeViewMessage({
                    command: 'running',
                    id: testCase.id,
                    srcPath: problem.srcPath,
                });
                await runSingleAndSave(problem, testCase.id, true, true, artifacts, testsById.get(testCase.id));
            }
        } finally {
            artifacts.dispose();
        }
        globalThis.logger.log('Run all finished');
        return !wasKillRequested();
    } finally {
        executable.dispose();
    }
};
