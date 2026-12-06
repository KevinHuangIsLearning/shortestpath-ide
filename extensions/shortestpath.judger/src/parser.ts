/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { initializeProblemTimer } from './problemTimer';
import { preserveOfficialTestContents } from './integratedTests';
import fs from 'fs';
import path from 'path';
import { readStoredProblem, readStoredProblemMetadata, writeStoredProblem, removeStoredProblem, readLegacyProblem } from './problemStorage';
import { Problem } from './types';
import { getSaveLocationPref, getCollectProblemsInRoot } from './preferences';
import { DRAWING_DIRECTORY, MANIFEST_FILE, NOTES_FILE, SAMPLES_DIRECTORY, STORAGE_DIRECTORY, TEMP_DIRECTORY, TESTCASES_DIRECTORY, isInside, moveDirectoryInto, problemPaths } from './storageLayout';
import crypto from 'crypto';
import * as vscode from 'vscode';

/**
 * Get the directory holding everything Judger stores for one source file. The
 * directory mirrors the source path under `.shortestpath`, so
 * `Luogu/P1145.cpp` keeps its data in `.shortestpath/Luogu/P1145.cpp`.
 *
 * @param srcPath location of the source code
 */
export const getProblemDirectory = (srcPath: string): string => {
	const root = getSourceWorkspaceRoot(srcPath);
	const storage = getSaveLocationPref() || path.join(root ?? path.dirname(srcPath), STORAGE_DIRECTORY);
	return path.join(storage, path.relative(root ?? path.dirname(srcPath), srcPath));
};

/** Use the deepest owning folder in a multi-root workspace. */
function getSourceWorkspaceRoot(srcPath: string): string | undefined {
	return vscode.workspace.workspaceFolders?.map(folder => folder.uri.fsPath)
		.filter(root => {
			const relative = path.relative(root, srcPath);
			return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
		}).sort((left, right) => right.length - left.length)[0];
}

/** Storage locations written by earlier Judger releases, newest first. */
function legacyProblemBases(srcPath: string): string[] {
	const firstRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	const preference = getSaveLocationPref();
	const keys = [srcPath, ...(firstRoot ? [path.relative(firstRoot, srcPath)] : [])];
	const names = keys.map(key => `.${path.basename(srcPath)}_${crypto.createHash('md5').update(key).digest('hex')}.prob`);
	const bases = preference
		? names.map(name => path.join(preference, name))
		: names.flatMap(name => [path.join(path.dirname(srcPath), STORAGE_DIRECTORY, name), ...(firstRoot ? [path.join(firstRoot, STORAGE_DIRECTORY, name)] : [])]);
	const legacyRoot = getCollectProblemsInRoot() ? firstRoot : path.dirname(srcPath);
	if (legacyRoot) { bases.push(path.join(legacyRoot, '.cph', names[0])); }
	return [...new Set(bases)].filter(base => fs.existsSync(`${base}.judger`) || fs.existsSync(base));
}

/** Move a file or directory into place, merging directories that already exist. */
function moveInto(source: string, target: string): void {
	if (!fs.existsSync(source) || source === target) { return; }
	try {
		fs.mkdirSync(path.dirname(target), { recursive: true });
		if (!fs.existsSync(target)) { fs.renameSync(source, target); return; }
		if (!fs.statSync(source).isDirectory()) { return; }
		for (const entry of fs.readdirSync(source)) {
			const from = path.join(source, entry), to = path.join(target, entry);
			if (fs.existsSync(to)) { continue; }
			try { fs.renameSync(from, to); }
			catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EXDEV') { throw error; }
				fs.cpSync(from, to, { recursive: true });
				fs.rmSync(from, { recursive: true, force: true });
			}
		}
		fs.rmSync(source, { recursive: true, force: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
	}
}

/**
 * Point every stored path at the new directory. Testcase subtrees move as they
 * are; hashed blobs and snapshots are read back so they can be stored as
 * ordinary per-case files again.
 */
function rebaseLegacyProblem(problem: Problem, legacyDirectory: string, directory: string): Problem {
	const paths = problemPaths(directory);
	moveInto(path.join(legacyDirectory, TESTCASES_DIRECTORY), paths.testcases);
	const rebase = (value: string | undefined, keepFile: boolean): { file?: string; text?: string } => {
		if (!value) { return {}; }
		const absolute = path.resolve(value);
		if (!isInside(legacyDirectory, absolute)) { return { file: absolute }; }
		const relative = path.relative(legacyDirectory, absolute);
		if (relative.split(path.sep)[0] === TESTCASES_DIRECTORY) {
			return { file: path.join(paths.testcases, relative.slice(TESTCASES_DIRECTORY.length + 1)) };
		}
		if (!keepFile) { return {}; }
		return { text: fs.readFileSync(absolute, 'utf8') };
	};
	const tests = problem.tests.map(test => {
		const next: typeof test = { ...test };
		if (test.inputPath) {
			const input = rebase(test.inputPath, true);
			if (input.file) { next.inputPath = input.file; }
			else { delete next.inputPath; next.input = input.text ?? ''; }
		}
		if (test.outputPath) {
			const output = rebase(test.outputPath, true);
			if (output.file) { next.outputPath = output.file; }
			else { delete next.outputPath; next.output = output.text ?? ''; }
		}
		return next;
	});
	const metadata: Problem = { ...problem, tests };
	for (const key of ['customCheckerPath', 'interactorPath', 'stressGeneratorPath', 'stressStdPath'] as const) {
		const value = problem[key];
		if (!value) { continue; }
		const rebased = rebase(value, false);
		if (rebased.file) { metadata[key] = rebased.file; } else { delete metadata[key]; }
	}
	return metadata;
}

/** Move one legacy problem into the current layout and drop the old directory. */
function migrateLegacyBase(legacyBase: string, srcPath: string): Problem | null {
	const problem = readLegacyProblem(legacyBase);
	if (!problem) { return null; }
	const legacyDirectory = `${legacyBase}.judger`;
	const directory = getProblemDirectory(srcPath);
	const workspaceRoot = getSourceWorkspaceRoot(srcPath);
	const migrated = initializeProblemTimer({
		...rebaseLegacyProblem(problem, legacyDirectory, directory),
		srcPath,
		workspaceRelativeSourcePath: workspaceRoot ? path.relative(workspaceRoot, srcPath) : undefined,
	});
	writeStoredProblem(directory, migrated);
	moveInto(`${legacyBase}.notes.md`, path.join(directory, NOTES_FILE));
	moveInto(`${legacyBase}.drawing`, path.join(directory, DRAWING_DIRECTORY));
	try {
		fs.rmSync(legacyDirectory, { recursive: true, force: true });
		fs.rmSync(legacyBase, { force: true });
	} catch {
		/* the migrated copy stays authoritative; leftovers are ignored */
	}
	return readStoredProblem(directory) ?? migrated;
}

/** Storage locations the current layout may have used before the workspace settled. */
function previousProblemDirectories(srcPath: string): string[] {
	const directories = new Set<string>([path.join(path.dirname(srcPath), STORAGE_DIRECTORY, path.basename(srcPath))]);
	const preference = getSaveLocationPref();
	for (const folder of vscode.workspace.workspaceFolders ?? []) {
		const root = folder.uri.fsPath;
		if (!isInside(root, srcPath)) { continue; }
		const relative = path.relative(root, srcPath);
		directories.add(path.join(preference || path.join(root, STORAGE_DIRECTORY), relative));
	}
	return [...directories].filter(directory => directory !== getProblemDirectory(srcPath));
}

/** A problem saved before its workspace opened moves into the mirrored location on first use. */
function adoptStoredProblem(srcPath: string): boolean {
	const directory = getProblemDirectory(srcPath);
	if (fs.existsSync(path.join(directory, MANIFEST_FILE))) { return false; }
	for (const candidate of previousProblemDirectories(srcPath)) {
		const manifest = path.join(candidate, MANIFEST_FILE);
		if (!fs.existsSync(manifest)) { continue; }
		const stored = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version?: number; problem?: Problem };
		if (stored.version !== 2 || !stored.problem) { continue; }
		moveDirectoryInto(candidate, directory);
		return true;
	}
	return false;
}

/** Read a problem, migrating storage written by an earlier release on first use. */
export const getProblem = (srcPath: string): Problem | null => {
	adoptStoredProblem(srcPath);
	let stored = readStoredProblem(getProblemDirectory(srcPath));
	if (!stored) {
		for (const base of legacyProblemBases(srcPath)) {
			stored = migrateLegacyBase(base, srcPath);
			if (stored) { break; }
		}
		if (!stored) { return null; }
		return stored;
	}
	const problem = initializeProblemTimer(stored);
	if (problem.srcPath === srcPath) { return problem; }
	// The workspace moved: follow references to files stored outside the problem.
	const previous = problem.srcPath;
	const rebase = (file: string | undefined): string | undefined => {
		if (!file) { return file; }
		const moved = path.resolve(path.dirname(srcPath), path.relative(path.dirname(previous), file));
		return fs.existsSync(moved) ? moved : file;
	};
	problem.tests = problem.tests.map(test => ({
		...test,
		...(test.inputPath ? { inputPath: rebase(test.inputPath) } : {}),
		...(test.outputPath ? { outputPath: rebase(test.outputPath) } : {}),
	}));
	for (const key of ['customCheckerPath', 'interactorPath', 'stressGeneratorPath', 'stressStdPath'] as const) {
		if (problem[key]) { problem[key] = rebase(problem[key]); }
	}
	problem.srcPath = srcPath;
	return problem;
};

export const removeProblem = (srcPath: string): void => {
	removeStoredProblem(getProblemDirectory(srcPath));
	for (const base of legacyProblemBases(srcPath)) {
		removeStoredProblem(`${base}.judger`);
		fs.rmSync(base, { force: true });
		fs.rmSync(`${base}.notes.md`, { force: true });
		fs.rmSync(`${base}.drawing`, { recursive: true, force: true });
	}
};

export const saveProblem = (srcPath: string, problem: Problem, preserveRevision = false, updateCompletion = false, updateTimer = false): void => {
	const directory = getProblemDirectory(srcPath);
	// A delayed webview save must not undo AC or restart a persisted timer.
	const workspaceRoot = getSourceWorkspaceRoot(srcPath);
	const current = readStoredProblemMetadata(directory);
	const initialized = initializeProblemTimer({
		...problem,
		workspaceRelativeSourcePath: workspaceRoot ? path.relative(workspaceRoot, srcPath) : undefined,
		storageRevision: preserveRevision ? current?.storageRevision : crypto.randomUUID(),
		timeStartedAtUnixMs: updateCompletion || updateTimer ? problem.timeStartedAtUnixMs : current ? current.timeStartedAtUnixMs : problem.timeStartedAtUnixMs,
		timePausedAtUnixMs: updateCompletion || updateTimer ? problem.timePausedAtUnixMs : current ? current.timePausedAtUnixMs : problem.timePausedAtUnixMs,
		timeAcceptedAtUnixMs: updateCompletion ? problem.timeAcceptedAtUnixMs : current ? current.timeAcceptedAtUnixMs : problem.timeAcceptedAtUnixMs,
		timePartialAcceptedAtUnixMs: updateCompletion ? problem.timePartialAcceptedAtUnixMs : current ? current.timePartialAcceptedAtUnixMs : problem.timePartialAcceptedAtUnixMs,
	});
	Object.assign(problem, { storageRevision: initialized.storageRevision, timeStartedAtUnixMs: initialized.timeStartedAtUnixMs, timePausedAtUnixMs: initialized.timePausedAtUnixMs, timeAcceptedAtUnixMs: initialized.timeAcceptedAtUnixMs, timePartialAcceptedAtUnixMs: initialized.timePartialAcceptedAtUnixMs });
	writeStoredProblem(directory, initialized);
};

/** Reject autosaves queued before a host-side mutation. Ordinary autosaves retain the token. */
export const saveProblemFromWebview = (problem: Problem): boolean => {
	const current = readStoredProblem(getProblemDirectory(problem.srcPath));
	if (!current || current.storageRevision !== problem.storageRevision) { return false; }
	saveProblem(problem.srcPath, preserveOfficialTestContents(problem, current), true);
	return true;
};

/** Migrate a known legacy record after its source was renamed. */
export const migrateProblemRecord = (recordId: string, srcPath: string): boolean => {
	const directory = path.dirname(recordId);
	const base = path.basename(recordId) === 'problem.json' ? directory.slice(0, -'.judger'.length) : recordId;
	return migrateLegacyBase(base, srcPath) !== null;
};

const MIGRATION_SKIPPED = new Set(['.git', 'node_modules', 'dist', 'out', '.build', '.vscode-test', 'bin', SAMPLES_DIRECTORY, TESTCASES_DIRECTORY, TEMP_DIRECTORY, DRAWING_DIRECTORY]);
const LEGACY_STORAGE_NAME = /^\..+_[a-f0-9]{32}\.prob$/;

/** Recover the source a stored record belongs to from the paths it was written with. */
function recordedSource(record: Pick<Problem, 'srcPath' | 'workspaceRelativeSourcePath'>, root: string): string | undefined {
	const relative = record.workspaceRelativeSourcePath;
	if (relative && !path.isAbsolute(relative)) {
		const candidate = path.resolve(root, relative);
		if (isInside(root, candidate)) { return candidate; }
	}
	const srcPath = record.srcPath;
	return srcPath && path.isAbsolute(srcPath) && getSourceWorkspaceRoot(srcPath) ? srcPath : undefined;
}

/** Remove an old copy whose problem already lives in the current layout. */
function dropSupersededLegacy(base: string, directory: string): boolean {
	if (!readStoredProblemMetadata(directory)) { return false; }
	moveInto(`${base}.notes.md`, path.join(directory, NOTES_FILE));
	moveInto(`${base}.drawing`, path.join(directory, DRAWING_DIRECTORY));
	try {
		fs.rmSync(`${base}.judger`, { recursive: true, force: true });
		fs.rmSync(base, { force: true });
		fs.rmSync(`${base}.notes.md`, { force: true });
		fs.rmSync(`${base}.drawing`, { recursive: true, force: true });
	} catch {
		return false;
	}
	return true;
}

function migrateRecord(base: string, root: string): boolean {
	const problem = readLegacyProblem(base);
	const srcPath = problem && recordedSource(problem, root);
	if (!srcPath) { return false; }
	const directory = getProblemDirectory(srcPath);
	// Current data is authoritative; a leftover backup must not replace it.
	if (fs.existsSync(path.join(directory, MANIFEST_FILE))) { return dropSupersededLegacy(base, directory); }
	return migrateLegacyBase(base, srcPath) !== null;
}

/** A directory in the current layout that was written before the workspace root was known. */
function adoptRecord(directory: string, root: string): boolean {
	let metadata: Omit<Problem, 'tests'> | null;
	try { metadata = readStoredProblemMetadata(directory); } catch { return false; }
	const srcPath = metadata && recordedSource(metadata, root);
	if (!srcPath) { return false; }
	const target = getProblemDirectory(srcPath);
	if (target === directory) { return false; }
	if (fs.existsSync(path.join(target, MANIFEST_FILE))) {
		if (!readStoredProblemMetadata(target)) { return false; }
		removeStoredProblem(directory);
		return true;
	}
	moveDirectoryInto(directory, target);
	const manifest = path.join(target, MANIFEST_FILE);
	const stored = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { problem?: Problem };
	if (stored.problem) {
		const owning = getSourceWorkspaceRoot(srcPath);
		stored.problem.srcPath = srcPath;
		stored.problem.workspaceRelativeSourcePath = owning ? path.relative(owning, srcPath) : undefined;
		fs.writeFileSync(manifest, JSON.stringify(stored));
	}
	return true;
}

/** A legacy record found by a migration scan, handled one at a time. */
interface LegacyMigration { adopt: boolean; path: string; root: string; sidecar?: boolean }

/** Notes a release kept next to the record instead of inside it. */
const LEGACY_NOTES = /^\.(.+)_([a-f0-9]{32})\.prob\.notes\.md$/;
/** Drawings from the retired stroke canvas, which nothing reads any more. */
const LEGACY_DRAWING = /^\..+_[a-f0-9]{32}\.prob\.drawing\.json$/;

/** Map the hashed file names a stray notes file still carries back to workspace paths. */
function legacyPathHashes(root: string, names: Set<string>): Map<string, string> {
	const hashes = new Map<string, string>();
	const walk = (directory: string): void => {
		let entries: fs.Dirent[];
		try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
		for (const entry of entries) {
			if (entry.isSymbolicLink()) { continue; }
			const file = path.join(directory, entry.name);
			if (entry.isDirectory()) {
				if (!MIGRATION_SKIPPED.has(entry.name) && entry.name !== STORAGE_DIRECTORY && entry.name !== '.cph') { walk(file); }
				continue;
			}
			if (!names.has(entry.name)) { continue; }
			hashes.set(crypto.createHash('md5').update(path.relative(root, file)).digest('hex'), file);
		}
	};
	walk(root);
	return hashes;
}

/** Reunite a stray notes file with the problem it belongs to. */
function adoptLegacyNotes(file: string, hashes: Map<string, string>): boolean {
	const name = LEGACY_NOTES.exec(path.basename(file));
	if (!name) { return false; }
	// An untouched note carries nothing worth keeping, even without a home.
	let content: string;
	try { content = fs.readFileSync(file, 'utf8'); } catch { return false; }
	if (!content.trim()) {
		fs.rmSync(file, { force: true });
		return true;
	}
	const srcPath = hashes.get(name[2]);
	const directory = srcPath ? getProblemDirectory(srcPath) : undefined;
	if (!directory) { return false; }
	let stored: Omit<Problem, 'tests'> | null;
	try { stored = readStoredProblemMetadata(directory); } catch { return false; }
	if (!stored) { return false; }
	const notes = path.join(directory, NOTES_FILE);
	if (fs.existsSync(notes)) { fs.rmSync(file, { force: true }); }
	else { moveInto(file, notes); }
	return true;
}

/**
 * Move every record left by an earlier release into the current layout. An
 * update migrates the whole workspace at once instead of waiting for the first
 * access to each problem. Records are collected first so the caller can show
 * how far along the migration is; the scan yields between them to repaint.
 */
export async function migrateAllLegacyStorage(roots: string[], saveLocation?: string, onProgress?: (done: number, total: number, name: string) => void): Promise<number> {
	const visited = new Set<string>();
	const pending: LegacyMigration[] = [];
	const sidecarNames = new Set<string>();
	const walk = (directory: string, root: string, storage: boolean): void => {
		if (visited.has(directory)) { return; }
		visited.add(directory);
		if (storage && fs.existsSync(path.join(directory, MANIFEST_FILE))) {
			pending.push({ adopt: true, path: directory, root });
			return;
		}
		let entries: fs.Dirent[];
		try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
		for (const entry of entries) {
			if (entry.isSymbolicLink()) { continue; }
			const file = path.join(directory, entry.name);
			if (entry.isFile()) {
				const notes = LEGACY_NOTES.exec(entry.name);
				if (LEGACY_STORAGE_NAME.test(entry.name)) { pending.push({ adopt: false, path: file, root }); }
				else if (LEGACY_DRAWING.test(entry.name)) { fs.rmSync(file, { force: true }); }
				else if (notes) {
					sidecarNames.add(notes[1]);
					pending.push({ adopt: false, path: file, root, sidecar: true });
				}
				continue;
			}
			if (!entry.isDirectory()) { continue; }
			if (entry.name.endsWith('.prob.judger')) {
				let contents: string[];
				try { contents = fs.readdirSync(file); } catch { contents = []; }
				// Earlier releases moved the record out and left the empty shell behind.
				if (!contents.length) { fs.rmSync(file, { recursive: true, force: true }); }
				else { pending.push({ adopt: false, path: file.slice(0, -'.judger'.length), root }); }
				continue;
			}
			const nested = entry.name === STORAGE_DIRECTORY || entry.name === '.cph';
			if (!nested && MIGRATION_SKIPPED.has(entry.name)) { continue; }
			walk(file, root, storage || nested);
		}
	};
	for (const root of roots) { walk(root, root, false); }
	if (saveLocation) { walk(path.resolve(saveLocation), roots[0] ?? path.resolve(saveLocation), true); }
	const hashesByRoot = new Map<string, Map<string, string>>();
	let migrated = 0;
	for (let index = 0; index < pending.length; index += 1) {
		const item = pending[index];
		if (item.sidecar) {
			let hashes = hashesByRoot.get(item.root);
			if (!hashes) { hashes = legacyPathHashes(item.root, sidecarNames); hashesByRoot.set(item.root, hashes); }
			adoptLegacyNotes(item.path, hashes);
		} else if (item.adopt ? adoptRecord(item.path, item.root) : migrateRecord(item.path, item.root)) {
			migrated += 1;
		}
		onProgress?.(index + 1, pending.length, path.basename(item.path));
		await new Promise(resolve => setImmediate(resolve));
	}
	return migrated;
}
