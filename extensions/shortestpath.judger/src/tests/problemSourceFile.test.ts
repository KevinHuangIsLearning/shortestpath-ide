/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { initializeProblemSourceFile } from '../problemSourceFile';

describe('CPH problem source templates', () => {
	let directory: string;
	beforeEach(() => { directory = mkdtempSync(path.join(os.tmpdir(), 'cph-template-test-')); });
	afterEach(() => { rmSync(directory, { recursive: true, force: true }); });
	test('reimporting a problem preserves edited source', () => {
		const file = path.join(directory, 'A.cpp');
		writeFileSync(file, 'user solution');
		expect(initializeProblemSourceFile(file, 'new template')).toBe(false);
		expect(readFileSync(file, 'utf8')).toBe('user solution');
	});
});
