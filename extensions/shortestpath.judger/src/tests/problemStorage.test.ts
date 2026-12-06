/*---------------------------------------------------------------------------------------------
 * Part of ShortestPath Judger.
 * Licensed under the GPL-3.0-or-later. See LICENSE for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
	readStoredProblem,
	readStoredProblemMetadata,
	writeStoredProblem,
	removeStoredProblem,
} from '../problemStorage';
import { Problem } from '../types';

describe('problem directory storage', () => {
	let folder: string, directory: string;
	beforeEach(() => {
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'judger-storage-'));
		directory = path.join(folder, 'Luogu', 'P1145.cpp');
	});
	afterEach(() => {
		fs.rmSync(folder, { recursive: true, force: true });
	});
	const problem: Problem = {
		name: '题目',
		url: '',
		srcPath: '/example.cpp',
		interactive: false,
		memoryLimit: 256,
		timeLimit: 1000,
		group: '',
		tests: [{ id: 9, input: 'a\r\n', output: '中\n' }],
	};
	const read = (file: string) => fs.readFileSync(path.join(directory, file), 'utf8');
	test('samples and cases are ordinary files next to a readable manifest', () => {
		writeStoredProblem(directory, {
			...problem, shortestPath: true,
			tests: [{ id: 1, origin: 'sample', sampleIndex: 0, input: '1 2\n', output: '3\n' }, { id: 9, input: 'a\r\n', output: '中\n' }],
		});
		expect([read('samples/0.in'), read('samples/0.out'), read('testcases/9.in'), read('testcases/9.out')]).toEqual(['1 2\n', '3\n', 'a\r\n', '中\n']);
		const manifest = JSON.parse(read('problem.json'));
		expect(manifest.version).toBe(2);
		expect(manifest.tests).toEqual([
			{ id: 1, origin: 'sample', sampleIndex: 0, input: 'samples/0.in', output: 'samples/0.out' },
			{ id: 9, input: 'testcases/9.in', output: 'testcases/9.out' },
		]);
		expect(readStoredProblem(directory)).toEqual({
			...problem, shortestPath: true,
			tests: [{ id: 1, origin: 'sample', sampleIndex: 0, input: '1 2\n', output: '3\n' }, { id: 9, input: 'a\r\n', output: '中\n' }],
		});
		const { tests: _tests, ...metadata } = { ...problem, shortestPath: true };
		expect(readStoredProblemMetadata(directory)).toEqual(metadata);
	});
	test('files the user picked outside the problem are referenced but never copied or removed', () => {
		const external = path.join(folder, 'data', 'a.in');
		fs.mkdirSync(path.dirname(external), { recursive: true });
		fs.writeFileSync(external, 'outside');
		writeStoredProblem(directory, { ...problem, tests: [{ id: 1, input: '', output: 'ok', inputPath: external }] });
		expect(JSON.parse(read('problem.json')).tests[0]).toEqual({ id: 1, input: external, output: 'testcases/1.out' });
		expect(fs.readFileSync(external, 'utf8')).toBe('outside');
		removeStoredProblem(directory);
		expect(fs.existsSync(external)).toBe(true);
	});
	test('rejects unsupported versions and missing test files instead of inventing data', () => {
		writeStoredProblem(directory, problem);
		fs.rmSync(path.join(directory, 'testcases/9.in'));
		expect(() => readStoredProblem(directory)).toThrow();
		fs.writeFileSync(path.join(directory, 'problem.json'), JSON.stringify({ version: 3, problem: {}, tests: [] }));
		expect(() => readStoredProblem(directory)).toThrow('Unsupported');
	});
});
