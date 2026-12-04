/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { $, append } from '../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { timeout } from '../../../../../base/common/async.js';
import { bufferToStream, VSBuffer } from '../../../../../base/common/buffer.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { toDisposable } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IEnvironmentService } from '../../../../../platform/environment/common/environment.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { NullHoverService } from '../../../../../platform/hover/test/browser/nullHoverService.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { ILogService, NullLogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { IRequestService } from '../../../../../platform/request/common/request.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { IShortestPathUpdateIndicator, ShortestPathUpdateBlocker, ShortestPathUpdateChecker, ShortestPathUpdateContribution, ShortestPathUpdateIndicator } from '../../browser/shortestPathUpdate.contribution.js';

suite('ShortestPath update interaction', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setupUpdate(currentVersion = '0.3.17', minimumSupportedVersion = '0.3.17') {
		const root = append(mainWindow.document.body, $('.monaco-workbench'));
		const navigation = append(root, $('.workbench-navigation'));
		const layout = store.add(new Emitter<{ width: number; height: number }>());
		const instantiation = store.add(new TestInstantiationService());
		const storage = store.add(new TestStorageService());
		instantiation.stub(IWorkbenchLayoutService, { mainContainer: root, mainWindowNavigationContainer: navigation, getContainer: () => root, onDidChangePartVisibility: Event.None, onDidLayoutMainContainer: layout.event });
		instantiation.stub(IHoverService, NullHoverService);
		instantiation.stub(IProductService, { shortestPathVersion: currentVersion, shortestPathUpdateUrl: 'https://example.test/latest.json' });
		instantiation.stub(IStorageService, storage);
		instantiation.stub(ILogService, new NullLogService());
		instantiation.stub(ILifecycleService, { onWillShutdown: Event.None });
		instantiation.stub(IOpenerService, { open: async () => true });
		instantiation.stub(IDialogService, { confirm: async () => ({ confirmed: true }) });
		instantiation.stub(INotificationService, { info: () => undefined });
		instantiation.stubInstance(ShortestPathUpdateChecker, { check: async () => ({ release: { version: '0.3.18', minimumSupportedVersion, downloadUrl: 'https://github.com/KevinHuangIsLearning/shortestpath-ide/releases/latest/download/ShortestPath-IDE-macos-arm64.zip' }, target: { downloadUrl: 'https://github.com/KevinHuangIsLearning/shortestpath-ide/releases/latest/download/ShortestPath-IDE-macos-arm64.zip', allowsMinimumVersionLock: true }, fastDownloadUrl: undefined }) });
		const indicator = store.add(instantiation.createInstance(ShortestPathUpdateIndicator));
		instantiation.set(IShortestPathUpdateIndicator, indicator);
		store.add(toDisposable(() => { ShortestPathUpdateBlocker.dismiss(); root.remove(); }));
		return { root, navigation, instantiation, storage, indicator, layout };
	}


	test('falls back for malformed JSON or missing required fields', async () => {
		for (const primaryBody of ['not JSON', '{"version":"0.4.8"}', 'null']) {
			const instantiation = store.add(new TestInstantiationService());
			instantiation.stub(IProductService, { shortestPathVersion: '0.4.8', shortestPathUpdateUrl: 'https://example.test/latest.json' });
			instantiation.stub(IEnvironmentService, {});
			instantiation.stub(IFileService, {});
			let requests = 0;
			instantiation.stub(IRequestService, { request: async () => ({ res: { statusCode: 200, headers: {} }, stream: bufferToStream(VSBuffer.fromString(++requests === 1 ? primaryBody : '{"version":"0.4.8-hotfix","downloadUrl":"download"}')) }) });
			const result = await instantiation.createInstance(ShortestPathUpdateChecker).check();
			assert.deepStrictEqual({ requests, release: result?.release }, { requests: 2, release: { version: '0.4.8-hotfix', downloadUrl: 'download' } });
		}
	});

	test('minimum version enforcement replaces an open ordinary card after grace expires', async () => {
		const { root, navigation, instantiation, storage } = setupUpdate('0.3.16');
		const contribution = store.add(instantiation.createInstance(ShortestPathUpdateContribution));
		await timeout(0);
		assert.strictEqual(ShortestPathUpdateBlocker.hasRequiredUpdate, true);
		root.querySelector<HTMLButtonElement>('.shortestpath-update-required-network')!.click();
		await timeout(0);
		assert.strictEqual(navigation.querySelector<HTMLButtonElement>('button')!.hidden, false);
		navigation.querySelector<HTMLButtonElement>('button')!.click();
		assert.strictEqual(root.querySelector('[role=dialog]')?.getAttribute('aria-modal'), 'false');
		storage.store('shortestpath.update.networkGrace', { version: '0.3.16', minimumSupportedVersion: '0.3.17', downloadUrl: 'https://github.com/KevinHuangIsLearning/shortestpath-ide/releases/latest/download/ShortestPath-IDE-macos-arm64.zip', graceUntil: Date.now() - 1 }, StorageScope.APPLICATION, StorageTarget.MACHINE);
		await timeout(0);
		await timeout(0);
		assert.deepStrictEqual({ required: ShortestPathUpdateBlocker.hasRequiredUpdate, modal: root.querySelector('[role=dialog]')?.getAttribute('aria-modal'), hidden: navigation.querySelector<HTMLButtonElement>('button')!.hidden }, { required: true, modal: 'true', hidden: true });
		contribution.dispose();
	});
});
