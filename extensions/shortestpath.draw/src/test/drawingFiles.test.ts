/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { DraftStorage } from '../draftStorage';
import { DrawingFiles } from '../drawingFiles';
import { DraftSnapshot } from '../protocol';

const snapshot = (text: string): DraftSnapshot => ({ scene: JSON.stringify({ type: 'excalidraw', elements: [{ text }] }), library: '{"type":"excalidrawlib","libraryItems":[]}' });

test('migrates the legacy draft, persists folders and restores the active drawing independently', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'draw-files-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	await new DraftStorage(folder).save(snapshot('legacy'));
	const files = new DrawingFiles(folder, 'Untitled');
	assert.deepEqual(await files.load(), snapshot('legacy'));
	await files.create('', '题目', 'folder');
	const directory = files.state().entries.find(entry => entry.kind === 'folder')!.id;
	await files.create(directory, '图', 'file');
	const drawing = files.state().active;
	await files.save(snapshot('second'));
	await files.saveMarkdown(drawing, '正文');
	await files.website(drawing, 'save', 'https://example.org/');
	await files.rename(directory, '树');
	assert.equal(await fs.readFile(path.join(folder, '树', '图', 'notes.md'), 'utf8'), '正文');
	await files.move(drawing, '');
	const restored = new DrawingFiles(folder, 'Untitled');
	assert.deepEqual(await restored.load(), snapshot('second'));
	assert.equal(restored.state().active, drawing);
	assert.equal(restored.markdown(drawing), '正文');
	assert.equal(await restored.website(drawing, 'read'), 'https://example.org/');
	assert.deepEqual(await restored.open('draft'), snapshot('legacy'));
	assert.deepEqual(await new DraftStorage(folder).read(), snapshot('legacy'));
	assert.deepEqual(await new DraftStorage(path.join(folder, '图', 'drawing')).read(), snapshot('second'));
});

test('rejects invalid names, duplicate siblings and moving folders into descendants; deletes recursively', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'draw-files-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	const files = new DrawingFiles(folder, 'Untitled');
	await files.load();
	await files.create('', 'A', 'folder');
	const a = files.state().entries.find(entry => entry.name === 'A')!.id;
	await files.create(a, 'B', 'folder');
	const b = files.state().entries.find(entry => entry.name === 'B')!.id;
	await files.create(b, 'drawing', 'file');
	await files.save(snapshot('nested'));
	const before = files.state();
	await assert.rejects(files.move(a, b));
	await assert.rejects(files.create('', '../outside', 'file'));
	await assert.rejects(files.create('', 'a', 'folder'));
	await assert.rejects(files.move(before.active, 'missing'));
	assert.deepEqual(files.state(), before);
	assert.equal(await files.remove(a), true);
	assert.deepEqual(files.state().entries, []);
	const restored = new DrawingFiles(folder, 'Untitled');
	assert.equal(await restored.load(), undefined);
	assert.deepEqual(restored.state().entries, []);
});

test('preserves corrupted catalogs and leaves the prior catalog intact on failed writes', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'draw-files-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	await fs.writeFile(path.join(folder, 'files.json'), 'broken');
	await assert.rejects(new DrawingFiles(folder, 'Untitled').load());
	assert.equal(await fs.readFile(path.join(folder, 'files.json'), 'utf8'), 'broken');
	await fs.unlink(path.join(folder, 'files.json'));
	const files = new DrawingFiles(folder, 'Untitled');
	await files.load();
	await files.create('', 'Drawing', 'file');
	await files.save(snapshot('kept'));
	const drawing = path.join(folder, 'Drawing', 'drawing', 'draft.json');
	await fs.rename(drawing, path.join(folder, 'backup.json'));
	await fs.mkdir(drawing);
	await assert.rejects(files.save(snapshot('failed')));
	assert.deepEqual(await files.load(), snapshot('kept'));
	await fs.rmdir(drawing);
	await fs.rename(path.join(folder, 'backup.json'), drawing);
	assert.deepEqual(await new DrawingFiles(folder, 'Untitled').load(), snapshot('kept'));
});
