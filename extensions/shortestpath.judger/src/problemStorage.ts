/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Problem, TestCase } from './types';
import { usesIntegratedTests } from './integratedTests';
import { isInside, problemPaths } from './storageLayout';

/** Testcase data paths are relative to the problem directory unless the user picked an outside file. */
type StoredTestcase = {
	id: number;
	origin?: 'sample' | 'custom';
	sampleIndex?: number;
	disabled?: boolean;
	input: string;
	output: string;
};

type StoredProblem = {
	version: 2;
	problem: Omit<Problem, 'tests'>;
	tests: StoredTestcase[];
};

const MAX_INLINE_BYTES = 65536;

const toManifestPath = (directory: string, file: string): string => path.relative(directory, file).split(path.sep).join('/');
const fromManifestPath = (directory: string, value: string): string => path.join(directory, ...value.split('/'));

function restoreEditableSamples(problem: Problem): Problem {
	if (!usesIntegratedTests(problem)) {
		for (const test of problem.tests) {
			if (test.origin === 'sample') {
				delete test.origin;
				delete test.sampleIndex;
			}
		}
	}
	return problem;
}

function writeAtomically(tempDirectory: string, target: string, contents: string): void {
	fs.mkdirSync(tempDirectory, { recursive: true });
	fs.mkdirSync(path.dirname(target), { recursive: true });
	const temporary = path.join(tempDirectory, `${path.basename(target)}.${crypto.randomBytes(8).toString('hex')}.tmp`);
	try {
		fs.writeFileSync(temporary, contents, 'utf8');
		fs.renameSync(temporary, target);
	} finally {
		fs.rmSync(temporary, { force: true });
	}
}

function parseStoredProblem(directory: string): StoredProblem | undefined {
	const manifest = problemPaths(directory).manifest;
	if (!fs.existsSync(manifest)) { return undefined; }
	const stored = JSON.parse(fs.readFileSync(manifest, 'utf8')) as StoredProblem;
	if (stored.version !== 2 || !stored.problem || typeof stored.problem !== 'object' || !Array.isArray(stored.tests)) {
		throw new Error('Unsupported or invalid Judger problem data');
	}
	return stored;
}

/** Managed files are the ones this problem owns; outside files belong to the user. */
function managedFile(directory: string, value: unknown): string | undefined {
	if (typeof value !== 'string' || !value || path.isAbsolute(value)) { return undefined; }
	const file = fromManifestPath(directory, value);
	return isInside(directory, file) ? file : undefined;
}

type LoadedData = { text: string; file?: string };

function loadTestcaseData(directory: string, value: unknown, field: 'input' | 'output'): LoadedData {
	if (typeof value !== 'string' || !value) { throw new Error(`Invalid testcase ${field} path`); }
	// A path the user chose outside the problem directory stays file backed.
	if (path.isAbsolute(value)) { return { text: '', file: value }; }
	const file = managedFile(directory, value);
	if (!file) { throw new Error(`Invalid testcase ${field} path`); }
	// Large managed files stay file-backed. Avoid decoding the entire file just
	// to discard it, but still report inaccessible files when opening the problem.
	const stat = fs.statSync(file);
	if (stat.isFile() && stat.size > MAX_INLINE_BYTES) {
		fs.accessSync(file, fs.constants.R_OK);
		return { text: '', file };
	}
	const text = fs.readFileSync(file, 'utf8');
	return Buffer.byteLength(text) > MAX_INLINE_BYTES ? { text: '', file } : { text };
}

/** Read the manifest without touching testcase files; used when a save must preserve timers. */
export function readStoredProblemMetadata(directory: string): Omit<Problem, 'tests'> | null {
	const stored = parseStoredProblem(directory);
	return stored ? stored.problem : null;
}

export function readStoredProblem(directory: string): Problem | null {
	const stored = parseStoredProblem(directory);
	if (!stored) { return null; }
	return restoreEditableSamples({
		...stored.problem,
		tests: stored.tests.map(test => {
			const input = loadTestcaseData(directory, test.input, 'input');
			const output = loadTestcaseData(directory, test.output, 'output');
			return {
				id: test.id,
				...(test.origin ? { origin: test.origin } : {}),
				...(test.sampleIndex !== undefined ? { sampleIndex: test.sampleIndex } : {}),
				...(test.disabled !== undefined ? { disabled: test.disabled } : {}),
				input: input.text,
				output: output.text,
				...(input.file ? { inputPath: input.file } : {}),
				...(output.file ? { outputPath: output.file } : {}),
			};
		}),
	});
}

/** Samples keep their official index; every other case uses its stable id. */
function managedTarget(directory: string, test: TestCase, field: 'input' | 'output'): string {
	const paths = problemPaths(directory);
	const extension = field === 'input' ? 'in' : 'out';
	if (test.origin === 'sample' && test.sampleIndex !== undefined) {
		return path.join(paths.samples, `${test.sampleIndex}.${extension}`);
	}
	return path.join(paths.testcases, `${test.id}.${extension}`);
}

/**
 * Publish the manifest last: a reader either sees the previous revision or the
 * complete new one. Testcase files are replaced atomically one by one.
 */
export function writeStoredProblem(directory: string, problem: Problem): void {
	const paths = problemPaths(directory);
	const previous = parseStoredProblem(directory);
	const { tests, ...metadata } = problem;
	const manifest: StoredProblem = { version: 2, problem: metadata, tests: [] };
	const retained = new Set<string>();
	for (const test of tests) {
		const entry: StoredTestcase = {
			id: test.id,
			...(test.origin ? { origin: test.origin } : {}),
			...(test.sampleIndex !== undefined ? { sampleIndex: test.sampleIndex } : {}),
			...(test.disabled !== undefined ? { disabled: test.disabled } : {}),
			input: '',
			output: '',
		};
		for (const field of ['input', 'output'] as const) {
			const fileKey = field === 'input' ? 'inputPath' : 'outputPath';
			const existing = test[fileKey];
			if (existing) {
				const file = path.resolve(directory, existing);
				// Outside files are referenced as-is and never copied or deleted.
				entry[field] = isInside(directory, file) ? toManifestPath(directory, file) : file;
				if (isInside(directory, file)) { retained.add(file); }
				continue;
			}
			const target = managedTarget(directory, test, field);
			const contents = test[field] ?? '';
			let current: string | undefined;
			try { current = fs.readFileSync(target, 'utf8'); } catch { /* written below */ }
			if (current !== contents) { writeAtomically(paths.temp, target, contents); }
			entry[field] = toManifestPath(directory, target);
			retained.add(target);
		}
		manifest.tests.push(entry);
	}
	writeAtomically(paths.temp, paths.manifest, JSON.stringify(manifest, null, '\t'));
	if (!previous) { return; }
	// Drop managed files the new revision no longer references, such as a deleted case.
	for (const test of previous.tests) {
		for (const value of [test.input, test.output]) {
			const file = managedFile(directory, value);
			if (file && !retained.has(file)) { fs.rmSync(file, { recursive: true, force: true }); }
		}
	}
	for (const empty of [path.join(paths.samples), path.join(paths.testcases)]) {
		try { fs.rmdirSync(empty); } catch { /* still holds files or does not exist */ }
	}
}

export function removeStoredProblem(directory: string): void {
	fs.rmSync(directory, { recursive: true, force: true });
}

/**
 * Read a problem stored by an earlier Judger release. Only migration uses this:
 * inline text stays inline and file backed data keeps its absolute path, so the
 * caller can move everything into the current layout.
 */
export function readLegacyProblem(legacyBase: string): Problem | null {
	const directory = `${legacyBase}.judger`;
	const manifest = path.join(directory, 'problem.json');
	if (!fs.existsSync(manifest)) {
		if (!fs.existsSync(legacyBase)) { return null; }
		const legacy = JSON.parse(fs.readFileSync(legacyBase, 'utf8')) as Problem;
		if (!Array.isArray(legacy.tests)) { throw new Error('Invalid legacy problem data'); }
		return legacy;
	}
	const stored = JSON.parse(fs.readFileSync(manifest, 'utf8')) as {
		version?: number;
		generation?: string;
		problem?: Omit<Problem, 'tests'>;
		tests?: TestCase[];
	};
	if (stored.version !== 1 || typeof stored.generation !== 'string' || !/^[a-f0-9]{32}$/.test(stored.generation) || !stored.problem || !Array.isArray(stored.tests)) {
		throw new Error('Unsupported or invalid Judger problem data');
	}
	const snapshot = path.join(directory, stored.generation);
	const read = (file: unknown): string => {
		if (typeof file !== 'string' || !/^\d+\.(in|out)$/.test(file)) { throw new Error('Invalid testcase path'); }
		return fs.readFileSync(path.join(snapshot, file), 'utf8');
	};
	return {
		...stored.problem,
		tests: stored.tests.map(test => ({
			id: test.id,
			...(test.origin ? { origin: test.origin } : {}),
			...(test.sampleIndex !== undefined ? { sampleIndex: test.sampleIndex } : {}),
			...(test.disabled !== undefined ? { disabled: test.disabled } : {}),
			input: test.inputPath ? '' : read((test as unknown as { input: unknown }).input),
			output: test.outputPath ? '' : read((test as unknown as { output: unknown }).output),
			...(test.inputPath ? { inputPath: test.inputPath } : {}),
			...(test.outputPath ? { outputPath: test.outputPath } : {}),
		})),
	};
}
