/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Dirent } from 'fs';
import fs from 'fs/promises';

export function readDirectory(directory: string): Promise<Dirent[]> {
	return fs.readdir(directory, { withFileTypes: true });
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
