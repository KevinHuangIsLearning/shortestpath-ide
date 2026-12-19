/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Dirent } from 'fs';
import fs from 'fs/promises';
import path from 'path';

export function readDirectory(directory: string): Promise<Dirent[]> {
	return fs.readdir(directory, { withFileTypes: true });
}

const dataDirectories = new Set(['samples', 'testcases', 'tmp', 'drawing']);

/** Read siblings in small batches, but visit files and legacy records in the
 * original depth-first order. Callers handle unreadable directories separately. */
export async function walkProblemStorage(
	storage: string,
	readEntries: typeof readDirectory,
	visitor: {
		file(directory: string, name: string, siblings: Dirent[]): void | Promise<void>;
		legacyDirectory(directory: string): void | Promise<void>;
	},
): Promise<void> {
	const batchSize = 8;
	async function walk(directory: string, entries: Dirent[]): Promise<void> {
		for (let offset = 0; offset < entries.length; offset += batchSize) {
			const batch = entries.slice(offset, offset + batchSize);
			const children = await Promise.all(batch.map(entry => {
				if (!entry.isDirectory() || entry.isSymbolicLink() || dataDirectories.has(entry.name) || entry.name.endsWith('.prob.judger')) { return; }
				return readEntries(path.join(directory, entry.name));
			}));
			for (const [index, entry] of batch.entries()) {
				if (entry.isSymbolicLink()) { continue; }
				const child = children[index];
				if (child) {
					await walk(path.join(directory, entry.name), child);
				} else if (entry.isFile()) {
					await visitor.file(directory, entry.name, entries);
				} else if (entry.isDirectory() && entry.name.endsWith('.prob.judger')) {
					await visitor.legacyDirectory(path.join(directory, entry.name));
				}
			}
		}
	}
	await walk(storage, await readEntries(storage));
}

/** Share overlapping startup listings without keeping a snapshot of the workspace. */
export function createSharedDirectoryReader(): typeof readDirectory {
	const inFlight = new Map<string, Promise<Dirent[]>>();
	return directory => {
		let pending = inFlight.get(directory);
		if (!pending) {
			pending = readDirectory(directory).finally(() => inFlight.delete(directory));
			inFlight.set(directory, pending);
		}
		return pending;
	};
}
