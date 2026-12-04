/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getTestCaseTime, killTestCaseProcess, spawnTestCaseProcess } from '../cpuTimedProcess';

jest.mock('vscode', () => ({ window: { showErrorMessage: jest.fn() } }), { virtual: true });
jest.mock('../compiler', () => ({ onlineJudgeEnv: false, runningCompilers: [] }));
jest.mock('../preferences', () => ({ getTimeOutPref: jest.fn(() => 5000) }));

globalThis.logger = { ...console, log: jest.fn(), error: jest.fn() };

const macTest = process.platform === 'darwin' ? test : test.skip;

async function run(command: string, args: string[], input = '') {
	const started = performance.now();
	const child = spawnTestCaseProcess(command, args, {});
	let stdout = '';
	let stderr = '';
	child.stdout.on('data', data => { stdout += data.toString(); });
	child.stderr.on('data', data => { stderr += data.toString(); });
	const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
		child.once('error', reject);
		child.once('close', (code, signal) => resolve({ code, signal }));
	});
	child.stdin.end(input);
	const status = await closed;
	const wall = performance.now() - started;
	return { ...status, stdout, stderr, wall, cpu: getTestCaseTime(child, Math.round(wall)) };
}


macTest('passes arguments literally and drains all program output before completion', async () => {
	const argument = 'spaces; $(echo injected) `echo injected` "quotes" 中文';
	const output = 'x'.repeat(1024 * 1024);
	const result = await run(process.execPath, ['-e', 'process.stdout.write(process.argv[1] + "x".repeat(1024 * 1024)); process.stderr.write("stderr"); process.exitCode = 7;', argument]);
	expect({ stdout: result.stdout, stderr: result.stderr, code: result.code }).toEqual({ stdout: argument + output, stderr: 'stderr', code: 7 });
});

macTest('stopping a timed run also terminates its program', async () => {
	const child = spawnTestCaseProcess(process.execPath, ['-e', 'console.log(process.pid); setInterval(() => {}, 1000);'], {});
	const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
	try {
		const pid = await new Promise<number>(resolve => child.stdout.once('data', data => resolve(Number(data.toString().trim()))));
		killTestCaseProcess(child);
		await closed;
		await new Promise(resolve => setTimeout(resolve, 50));
		expect(() => process.kill(pid, 0)).toThrow();
	} finally {
		killTestCaseProcess(child);
		child.stdin.end();
	}
});
