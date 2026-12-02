/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { createEmbeddedDrawing } from '../embeddedDrawing';
import { HostMessage } from '../protocol';

test('embedded drawings persist independently, acknowledge saves, and preserve legacy files', async () => {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'embedded-draw-'));
	try {
		const legacy = path.join(root, 'a.drawing.json');
		await fs.writeFile(legacy, 'old canvas');
		const messages: HostMessage[] = [];
		const one = createEmbeddedDrawing(path.join(root, 'a.drawing'), value => messages.push(value), 'en');
		const two = createEmbeddedDrawing(path.join(root, 'b.drawing'), () => {}, 'en');
		const snapshot = { scene: '{"type":"excalidraw","elements":[{"id":"a"}]}', library: '{"type":"excalidrawlib","libraryItems":[]}' };
		await one.handleMessage({ type: 'save', snapshot, revision: 3 });
		await one.handleMessage({ type: 'ready' });
		assert.deepEqual(messages, [{ type: 'saved', revision: 3 }, { type: 'init', snapshot }]);
		assert.equal(await fs.readFile(legacy, 'utf8'), 'old canvas');
		await two.handleMessage({ type: 'ready' });
		await assert.rejects(fs.access(path.join(root, 'b.drawing', 'draft.json')));
	} finally { await fs.rm(root, { recursive: true, force: true }); }
});
