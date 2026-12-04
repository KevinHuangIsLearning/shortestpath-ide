/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewLineSegments } from '../firstRunPreview';

test('preview hints split styled tokens at original UTF-16 positions, including boundaries', () => {
	assert.deepEqual(previewLineSegments([{ text: 'auto ', style: 'keyword' }, { text: '值 = 1;', style: 'variable' }], [
		{ line: 0, character: 6, label: ': int' }, { line: 0, character: 5, label: 'hint', paddingRight: true }
	]), [
		{ text: 'auto ', style: 'keyword' }, { text: 'hint ', style: '', hint: true }, { text: '值', style: 'variable' },
		{ text: ': int', style: '', hint: true }, { text: ' = 1;', style: 'variable' }
	]);
});
