/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { nativeRunnerName } from '../src/nativeRunnerName.ts';

const verify = process.argv[2] === '--verify';
const dist = verify ? path.resolve(process.argv[3]) : path.resolve(import.meta.dirname, '../dist');
const source = path.join(dist, 'static/tools/runner.cpp');
const name = nativeRunnerName(source, process.platform);
const destination = path.join(dist, 'native', name);

if (verify) {
	// With no program or input, the runner exits with its usage code.
	const result = spawnSync(destination, [], { windowsHide: true });
	if (result.error) { throw result.error; }
	if (result.status !== 2) { throw new Error(`Unexpected runner status: ${result.status} (${result.signal})`); }
} else {
	mkdirSync(path.dirname(destination), { recursive: true });
	const cwd = mkdtempSync(path.join(dist, '.runner-build-'));
	try {
		const staged = path.join(cwd, name);
		if (process.platform === 'win32') {
			execFileSync('cl.exe', ['/nologo', '/std:c++17', '/EHsc', '/O2', '/MT', '/utf-8',
				source, `/Fe${staged}`, 'Psapi.lib', 'Shell32.lib'], { cwd, stdio: 'inherit' });
		} else {
			execFileSync(process.env.CXX || 'c++', ['-std=c++17', '-O2', source, '-o', staged], { cwd, stdio: 'inherit' });
		}
		renameSync(staged, destination);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}
console.log(`${verify ? 'Verified' : 'Built'} ${destination}`);
