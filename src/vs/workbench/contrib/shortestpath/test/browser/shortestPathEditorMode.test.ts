/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ITestInstantiationService, workbenchTeardown } from '../../../../test/browser/workbenchTestServices.js';
import { ShortestPathNavigation } from '../../common/shortestPathNavigation.js';

suite('ShortestPath editor mode', () => {
	const store = new DisposableStore();
	let instantiation: ITestInstantiationService | undefined;

	teardown(async () => {
		if (instantiation) {
			await workbenchTeardown(instantiation);
			instantiation = undefined;
		}
		store.clear();
	});
	ensureNoDisposablesAreLeakedInTestSuite();

	test('a recovery return lease expires after switching modes, tabs or groups, including switching back', () => {
		const navigation = new ShortestPathNavigation();
		const login = {};
		const lease = navigation.observe('browse', login, 1);
		assert.strictEqual(navigation.observe('browse', login, 1), lease);
		navigation.observe('draw', {}, 2);
		assert.notStrictEqual(navigation.observe('browse', login, 1), lease);
		const next = navigation.observe('browse', login, 1);
		navigation.observe('browse', {}, 1);
		assert.notStrictEqual(navigation.observe('browse', login, 1), next);
		const groupLease = navigation.observe('browse', login, 1);
		assert.notStrictEqual(navigation.observe('browse', login, 2), groupLease);
	});

});
