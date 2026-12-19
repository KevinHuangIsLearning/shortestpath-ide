/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The packaged runner and the local build cache must match the same source.
export function nativeRunnerName(source: string, platform: NodeJS.Platform): string {
	const hash = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 16);
	return `runner-v2-${platform}-${process.arch}-${hash}${platform === 'win32' ? '.exe' : ''}`;
}
