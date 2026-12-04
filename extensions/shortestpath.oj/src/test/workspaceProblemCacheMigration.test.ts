/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateLegacyWorkspaceCache } from '../workspaceProblemCacheMigration';


test('does not delete the legacy aggregate when writing new records fails', async () => {
	type Cache = { old?: string; current?: string };
	let deleted = false;
	await assert.rejects(migrateLegacyWorkspaceCache<Cache>({
		readLegacy: async () => ({ old: 'legacy', current: undefined }),
		readCurrent: async () => ({ old: undefined, current: 'new' }),
		merge: current => current,
		writeCurrent: async () => { throw new Error('write failed'); },
		deleteLegacy: async () => { deleted = true; },
	}), /write failed/);
	assert.equal(deleted, false);
});
