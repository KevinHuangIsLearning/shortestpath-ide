/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { getCurrentEditorialRemainingMs, } from '../editorialAccess';


suite('ShortestPath OJ editorial access', () => {

	test('counts down an editorial lock from the last website response', () => {
		assert.equal(getCurrentEditorialRemainingMs(90_000, 10_000, 40_000), 60_000);
		assert.equal(getCurrentEditorialRemainingMs(90_000, 10_000, 120_000), 0);
		assert.equal(getCurrentEditorialRemainingMs(90_000, 10_000, 5_000), 90_000);
	});

});
