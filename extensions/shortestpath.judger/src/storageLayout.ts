/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';
import fs from 'fs';

/**
 * One directory per source file holds everything Judger owns for that problem.
 * The directory mirrors the source path, so the layout stays readable:
 *
 *     .shortestpath/Luogu/P1145.cpp/
 *         problem.json
 *         notes.md
 *         drawing/
 *         samples/0.in 0.out 1.in 1.out
 *         testcases/…
 *         tmp/…                    (compiled output, run results; swept on start)
 */
export const STORAGE_DIRECTORY = '.shortestpath';
export const MANIFEST_FILE = 'problem.json';
export const SAMPLES_DIRECTORY = 'samples';
export const TESTCASES_DIRECTORY = 'testcases';
export const TEMP_DIRECTORY = 'tmp';
export const NOTES_FILE = 'notes.md';
export const DRAWING_DIRECTORY = 'drawing';

export type ProblemPaths = {
	directory: string;
	manifest: string;
	samples: string;
	testcases: string;
	temp: string;
	notes: string;
	drawing: string;
};

export function problemPaths(directory: string): ProblemPaths {
	return {
		directory,
		manifest: path.join(directory, MANIFEST_FILE),
		samples: path.join(directory, SAMPLES_DIRECTORY),
		testcases: path.join(directory, TESTCASES_DIRECTORY),
		temp: path.join(directory, TEMP_DIRECTORY),
		notes: path.join(directory, NOTES_FILE),
		drawing: path.join(directory, DRAWING_DIRECTORY),
	};
}

/** True when `file` is strictly inside `root`; the root itself does not count. */
export function isInside(root: string, file: string): boolean {
	const relative = path.relative(root, file);
	return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Move a problem directory onto a destination another surface may have created first. */
export function moveDirectoryInto(source: string, destination: string): void {
	if (source === destination || !fs.existsSync(source)) { return; }
	if (!fs.existsSync(destination)) {
		fs.mkdirSync(path.dirname(destination), { recursive: true });
		fs.renameSync(source, destination);
		return;
	}
	for (const entry of fs.readdirSync(source)) {
		const from = path.join(source, entry), to = path.join(destination, entry);
		if (!fs.existsSync(to)) { fs.renameSync(from, to); }
	}
	fs.rmSync(source, { recursive: true, force: true });
}
