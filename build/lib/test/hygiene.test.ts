/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { spawnSync } from 'child_process';
import { suite, test } from 'node:test';
import path from 'path';

suite('hygiene', () => {
	const repositoryRoot = path.join(import.meta.dirname, '../../..');


	test('rejects requested files that enter no hygiene checker', () => {
		for (const file of [
			'src/vs/editor/contrib/colorPicker/browser/images/opacity-background.png',
			'src/vs/workbench/browser/media/fonts/FiraCode-VF.ttf',
			'src/vs/workbench/contrib/externalTerminal/node/TerminalHelper.scpt',
		]) {
			const result = spawnSync(process.execPath, [
				'--experimental-strip-types',
				'build/hygiene.ts',
				file,
			], {
				cwd: repositoryRoot,
				encoding: 'utf8',
			});

			assert.deepStrictEqual({
				status: result.status,
				hasNoMatchError: result.stderr.includes('No hygiene-eligible files matched the requested paths'),
			}, {
				status: 1,
				hasNoMatchError: true,
			});
		}
	});
});
