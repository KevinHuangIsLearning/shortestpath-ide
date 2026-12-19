/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';

export const SECTION_COLLAPSE_STATE_KEY = 'sessionsListControl.sectionCollapseState';
/**
 * The user's last show more/show less choice per capped workspace section and
 * custom group: `true` lists every session, `false` caps the section.
 */
export const SESSION_GROUP_EXPANSION_STATE_KEY = 'sessionsListControl.sessionGroupExpansionState';

/**
 * Gives a section's collapse and show more state to its new id, such as the section a workspace lists under by name after
 * the workspace was renamed, unless the new id has a state of its own. The former id keeps its state with `keepFormer`.
 */
export function adoptSectionState(storageService: IStorageService, formerId: string, id: string, keepFormer: boolean): void {
	for (const key of [SECTION_COLLAPSE_STATE_KEY, SESSION_GROUP_EXPANSION_STATE_KEY]) {
		const state = readStoredBooleans(storageService, key);
		const value = state[formerId];
		if (value === undefined || (keepFormer && state[id] !== undefined)) {
			continue;
		}
		state[id] ??= value;
		if (!keepFormer) {
			delete state[formerId];
		}
		storageService.store(key, JSON.stringify(state), StorageScope.PROFILE, StorageTarget.USER);
	}
}

/** A stored JSON record of booleans, without its other values. */
export function readStoredBooleans(storageService: IStorageService, key: string): Record<string, boolean> {
	try {
		const parsed = JSON.parse(storageService.get(key, StorageScope.PROFILE) ?? '{}');
		if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
			return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
		}
	} catch {
		// Ignore corrupt persisted state.
	}
	return {};
}
