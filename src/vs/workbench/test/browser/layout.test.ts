/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Dimension } from '../../../base/browser/dom.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { TestConfigurationService } from '../../../platform/configuration/test/common/testConfigurationService.js';
import { StorageScope, StorageTarget } from '../../../platform/storage/common/storage.js';
import { LayoutStateKeys, LayoutStateModel } from '../../browser/layout.js';
import { TestContextService, TestStorageService } from '../common/workbenchTestServices.js';


suite('ShortestPath secondary side bar', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	function load(stored: Record<string, boolean | object> = {}, resetLayout = false): LayoutStateModel {
		const storage = disposables.add(new TestStorageService());
		for (const [key, value] of Object.entries(stored)) {
			storage.store(`workbench.${key}`, typeof value === 'object' ? JSON.stringify(value) : value, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		}
		const configuration = new TestConfigurationService({
			workbench: { secondarySideBar: { defaultVisibility: 'maximized', forceMaximized: true } }
		});
		const model = disposables.add(new LayoutStateModel(storage, configuration, new TestContextService()));
		model.load({ mainContainerDimension: new Dimension(1200, 800), resetLayout });
		return model;
	}

	test('restored maximized side bar recovers the previous editor and panel layout', () => {
		const model = load({
			'auxiliaryBar.hidden': false,
			'auxiliaryBar.wasLastMaximized': true,
			'auxiliaryBar.lastNonMaximizedVisibility': { sideBarVisible: true, editorVisible: true, panelVisible: false, auxiliaryBarVisible: true },
			'editor.hidden': true, 'panel.hidden': true, 'sideBar.hidden': true
		});
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.AUXILIARYBAR_HIDDEN), true);
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.AUXILIARYBAR_WAS_LAST_MAXIMIZED), false);
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.EDITOR_HIDDEN), false);
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.SIDEBAR_HIDDEN), false);
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.PANEL_HIDDEN), true);
	});

	test('incomplete old maximized layout cannot leave both editor and panel hidden', () => {
		const model = load({ 'auxiliaryBar.wasLastMaximized': true, 'editor.hidden': true, 'panel.hidden': true });
		assert.strictEqual(model.getRuntimeValue(LayoutStateKeys.EDITOR_HIDDEN), false);
	});

});
