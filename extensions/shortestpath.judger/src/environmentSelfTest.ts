/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { compileFile } from './compiler';
import { getLanguage } from './utils';
import { executeAndJudgeTestCase } from './testCaseExecution';
import { getIgnoreSTDERRORPref } from './preferences';
import * as vscode from 'vscode';
import { prepareNativeRunner } from './nativeRunner';

export type EnvironmentSelfTestSample = { input: string; output: string };
export type EnvironmentSelfTestProgress =
	| { type: 'compilerOutput'; text: string }
	| { type: 'sample'; index: number; input: string; expected: string; actual: string; pass: boolean };
export type EnvironmentSelfTestResult = { success: boolean; reason?: 'compile' | 'sample' | 'judge'; detail?: string };

/** Exercise the same compiler, process runner, and judge as CPH's Run All. */
export async function runEnvironmentSelfTest(options: {
	sourcePath: string;
	samples: EnvironmentSelfTestSample[];
	reportProgress?: (event: EnvironmentSelfTestProgress) => void;
	/** Optional timing boundaries. Index -1 identifies the final wrong-answer check. */
	onPhase?: (phase: 'compile' | 'prepareRunner' | 'execute' | 'judge' | 'cleanup', index?: number) => void;
}): Promise<EnvironmentSelfTestResult> {
	if (!options || typeof options.sourcePath !== 'string' || !path.isAbsolute(options.sourcePath)
		|| !Array.isArray(options.samples) || !options.samples.length
		|| options.samples.some(sample => typeof sample?.input !== 'string' || typeof sample?.output !== 'string')) {
		throw new Error('Invalid CPH self-test options');
	}
	// Keep every generated binary inside the caller's temporary test directory.
	const binary = path.join(path.dirname(options.sourcePath), process.platform === 'win32' ? 'cph-check.exe' : 'cph-check.bin');
	try {
		options.onPhase?.('compile');
		const compiled = await compileFile(options.sourcePath, {
			silent: true, outputPath: binary, timeout: 60000,
			reportProgress: text => options.reportProgress?.({ type: 'compilerOutput', text })
		});
		if (!compiled) { return { success: false, reason: 'compile' }; }
		options.onPhase?.('prepareRunner');
		const language = getLanguage(options.sourcePath);
		if (vscode.workspace.getConfiguration('judger.execution').get('mode', 'native') === 'native' && !language.skipCompile && !['java', 'csharp'].includes(language.name)) {
			await prepareNativeRunner(text => options.reportProgress?.({ type: 'compilerOutput', text }));
		}
		const executable = language.skipCompile ? options.sourcePath : binary;
		const runSample = (index: number, sample: EnvironmentSelfTestSample) => {
			options.onPhase?.('execute', index);
			return executeAndJudgeTestCase(language, executable, {
				id: index, input: sample.input, expectedOutput: sample.output,
				onDidRun: () => options.onPhase?.('judge', index),
				failOnStderr: !getIgnoreSTDERRORPref(), maxOutputSize: 64 * 1024
			});
		};
		for (const [index, sample] of options.samples.entries()) {
			const result = await runSample(index, sample);
			options.reportProgress?.({ type: 'sample', index, input: sample.input, expected: sample.output, actual: result.stdout, pass: result.pass === true });
			if (result.pass !== true) { return { success: false, reason: 'sample', detail: result.stderr }; }
		}
		// Confirm a deliberately wrong expected answer is rejected as WA.
		const sample = options.samples[0];
		const result = await runSample(-1, { input: sample.input, output: 'SHORTESTPATH_WRONG_ANSWER' });
		if (result.pass !== false || result.code !== 0 || result.signal || result.timeOut || result.outputLimitExceeded || result.stdout.trim() !== sample.output.trim()) {
			return { success: false, reason: 'judge', detail: result.stderr };
		}
		options.onPhase?.('cleanup');
		return { success: true };
	} finally {
		await fs.promises.rm(binary, { force: true });
	}
}
