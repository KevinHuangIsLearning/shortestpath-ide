/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { DraftStorage } from '../draftStorage';
import { ClientMessage, DraftSnapshot, } from '../protocol';
import { SaveSession } from '../webview/saveSession';

const snapshot = (text: string): DraftSnapshot => ({ scene: JSON.stringify({ type: 'excalidraw', elements: [{ id: 'text', type: 'text', text }], appState: {}, files: {} }), library: '{"type":"excalidrawlib","libraryItems":[]}' });

test('serializes overlapping saves, restores external labels verbatim and leaves no temporary files', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'shortestpath-draw-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	const storage = new DraftStorage(folder);
	await Promise.all([storage.save(snapshot('first')), storage.save(snapshot('代码片段 <script> DP[i] = 题意原文')), storage.save(snapshot('last'))]);
	assert.deepEqual({ draft: await storage.read(), files: await fs.readdir(folder) }, { draft: snapshot('last'), files: ['draft.json'] });
	await storage.save(snapshot('代码片段 <script> DP[i] = 题意原文'));
	assert.deepEqual(await new DraftStorage(folder).read(), snapshot('代码片段 <script> DP[i] = 题意原文'));
});

test('preserves the previous draft after a rejected save and recovers from filesystem failures', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'shortestpath-draw-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	const storage = new DraftStorage(folder);
	await storage.save(snapshot('kept'));
	await assert.rejects(storage.save({ scene: '{', library: '{}' }));
	assert.deepEqual(await storage.read(), snapshot('kept'));
	const blocked = path.join(folder, 'blocked');
	await fs.writeFile(blocked, 'not a directory');
	const recovery = new DraftStorage(blocked);
	await assert.rejects(recovery.save(snapshot('failed')));
	await fs.unlink(blocked);
	await recovery.save(snapshot('recovered'));
	assert.deepEqual(await recovery.read(), snapshot('recovered'));
});

test('reports damaged storage and distinguishes a missing draft from an unreadable draft', async t => {
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'shortestpath-draw-'));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	const storage = new DraftStorage(folder);
	assert.equal(await storage.read(), undefined);
	await fs.writeFile(path.join(folder, 'draft.json'), '{"broken":true}');
	await assert.rejects(storage.read());
	assert.equal(await fs.readFile(path.join(folder, 'draft.json'), 'utf8'), '{"broken":true}');
});

test('flushes the latest edit on a mode transfer and ignores stale save acknowledgements', () => {
	const messages: ClientMessage[] = [];
	const session = new SaveSession(message => messages.push(message), 60_000);
	session.accept(snapshot('initial'));
	session.change(snapshot('drag'));
	session.change(snapshot('final'));
	session.flush();
	session.change(snapshot('next'));
	session.acknowledge(2);
	assert.equal(session.status, 'saving');
	session.flush();
	session.acknowledge(2, 'old failure');
	assert.equal(session.status, 'saving');
	session.acknowledge(3);
	assert.deepEqual({ status: session.status, messages }, { status: 'saved', messages: [{ type: 'save', snapshot: snapshot('final'), revision: 2 }, { type: 'save', snapshot: snapshot('next'), revision: 3 }] });
	session.dispose();
});

test('retry keeps unsaved data and accepting a remote scene cancels obsolete local saves', () => {
	const messages: ClientMessage[] = [];
	const session = new SaveSession(message => messages.push(message), 60_000);
	session.accept(snapshot('initial'));
	session.change(snapshot('unsaved'));
	session.flush();
	session.acknowledge(2, 'disk full');
	assert.equal(session.status, 'failed');
	session.retry();
	session.acknowledge(3);
	session.change(snapshot('obsolete'));
	session.accept(snapshot('imported'));
	session.acknowledge(3, 'stale');
	session.dispose();
	assert.deepEqual({ status: session.status, messages }, { status: 'saved', messages: [{ type: 'save', snapshot: snapshot('unsaved'), revision: 2 }, { type: 'save', snapshot: snapshot('unsaved'), revision: 3 }] });
});
