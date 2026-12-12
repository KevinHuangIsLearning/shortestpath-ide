/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { MANIFEST_FILE, STORAGE_DIRECTORY, TEMP_DIRECTORY } from './storageLayout';
import { readDirectory } from './directoryReader';

const IGNORED = new Set(['.git', 'node_modules', 'dist', 'out', '.vscode-test', '.build']);
const DATA_DIRECTORIES = new Set(['samples', 'testcases', 'tmp', 'drawing']);
/** System temporary directories earlier sessions may have left behind. */
const SYSTEM_TEMP = /^judger-(run|interactive|checker|tools)-/;

const remove = (target: string) => fs.rm(target, { recursive: true, force: true }).catch(() => undefined);

async function findStorageRoots(roots: readonly string[], listDirectory: typeof readDirectory): Promise<Set<string>> {
	const found = new Set<string>();
	const visited = roots.length > 1 ? new Set<string>() : undefined;
	const walk = async (directory: string): Promise<void> => {
		if (visited?.has(directory)) { return; }
		let entries;
		try { entries = await listDirectory(directory); } catch { return; }
		visited?.add(directory);
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.isSymbolicLink()) { continue; }
			const file = path.join(directory, entry.name);
			if (entry.name === STORAGE_DIRECTORY) { found.add(file); }
			else if (!IGNORED.has(entry.name)) { await walk(file); }
		}
	};
	for (const root of roots) { await walk(root); }
	return found;
}

/** Every file under tmp/ is regenerated on demand, so a start removes the whole directory. */
async function cleanStorage(storage: string, listDirectory: typeof readDirectory): Promise<void> {
	// Compiled output lived in a shared bin/ tree before artifacts moved into tmp/.
	await remove(path.join(storage, 'bin'));
	const walk = async (directory: string): Promise<void> => {
		let entries;
		try { entries = await listDirectory(directory); } catch { return; }
		let problem = false;
		for (const entry of entries) {
			const file = path.join(directory, entry.name);
			if (entry.isSymbolicLink()) { continue; }
			if (entry.isDirectory()) {
				if (entry.name.endsWith('.prob.judger')) {
					// Storage of an earlier release: drop its temporary trees only.
					for (const legacy of ['outputs', 'stress', 'bin', TEMP_DIRECTORY]) { await remove(path.join(file, legacy)); }
					continue;
				}
				if (!DATA_DIRECTORIES.has(entry.name)) { await walk(file); }
			} else if (entry.isFile() && entry.name === MANIFEST_FILE) {
				problem = true;
			}
		}
		if (problem && entries.some(entry => entry.name.toLowerCase() === TEMP_DIRECTORY)) {
			await remove(path.join(directory, TEMP_DIRECTORY));
		}
	};
	await walk(storage);
}

/**
 * Drop temporary files left by an earlier session: compiled artifacts, program
 * output and staged imports for every problem in the workspace.
 */
export async function cleanJudgerTempFiles(roots: string[], saveLocation?: string, listDirectory = readDirectory): Promise<void> {
	const storages = await findStorageRoots(roots, listDirectory);
	if (saveLocation) { storages.add(path.resolve(saveLocation)); }
	await Promise.all([...storages].map(storage => cleanStorage(storage, listDirectory)));
	let systemTemporary: string[] = [];
	try { systemTemporary = await fs.readdir(os.tmpdir()); } catch { /* unusable temporary directory */ }
	await Promise.all(systemTemporary.filter(name => SYSTEM_TEMP.test(name)).map(name => remove(path.join(os.tmpdir(), name))));
}
