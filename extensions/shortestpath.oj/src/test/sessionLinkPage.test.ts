/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { SessionLinkPage } from '../sessionLinkPage';
import { SessionLinkRelay } from '../sessionLinkRelay';

test('session page retries failed opens, reopens closed pages, and closes late disposed results', async context => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	let attempts = 0;
	let closes = 0;
	let resolveLate: ((page: { id: string; close: () => Promise<void> }) => void) | undefined;
	const page = new SessionLinkPage('https://shortestpath.cn/ide/session', async () => {
		attempts++;
		if (attempts === 1) { throw new Error('offline'); }
		if (attempts === 3) { return new Promise(resolve => { resolveLate = resolve; }); }
		return { id: 'page', close: async () => { closes++; } };
	}, () => { });
	page.start(); await setImmediate();
	context.mock.timers.tick(1000); await setImmediate();
	assert.equal(attempts, 2);
	page.pageClosed('unrelated'); context.mock.timers.tick(1000); assert.equal(attempts, 2);
	page.pageClosed('page'); context.mock.timers.tick(2000); await setImmediate();
	assert.equal(attempts, 3);
	page.dispose(); resolveLate?.({ id: 'late', close: async () => { closes++; } });
	await setImmediate();
	assert.equal(closes, 1);
	context.mock.timers.tick(60_000); assert.equal(attempts, 3);
});

test('failed navigation retries are bounded and a later exchange can still start', async context => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	let opens = 0;
	let closes = 0;
	const page = new SessionLinkPage('https://shortestpath.cn/ide/session', async () => ({ id: String(++opens), close: async () => { closes++; } }), () => { });
	page.start(); await setImmediate();
	for (let attempt = 0; attempt < 5; attempt++) {
		context.mock.timers.tick(35_000); context.mock.timers.tick(5000); await setImmediate();
	}
	assert.deepEqual([opens, closes], [4, 4]);
	page.start(); await setImmediate();
	page.dispose();
	assert.deepEqual([opens, closes], [5, 5]);
});

test('a completed exchange closes the page and a later native login can sync back', async context => {
	context.mock.timers.enable({ apis: ['setTimeout'] });
	const relay = new SessionLinkRelay();
	const origin = 'https://shortestpath.cn';
	const messages: string[] = [];
	const send = (id: number, type: string, data: object) => relay.handle(id, origin, 'session.link.' + type, data, event => messages.push(id + ':' + event));
	const state = (id: number, sessionRef: string) => send(id, 'state', { userId: sessionRef ? '7' : null, sessionRef, challenge: String(id).repeat(43) });
	let opens = 0;
	let closes = 0;
	const page = new SessionLinkPage(origin + '/ide/session', async () => {
		const id = ++opens;
		return { id: String(id), close: async () => { closes++; relay.remove(id); page.pageClosed(String(id)); } };
	}, () => {});
	relay.attachPage(origin, page);
	relay.nativeSessionChanged();
	await setImmediate();
	assert.equal(opens, 0);
	send(9, 'hello', {}); state(9, '10:1'); await setImmediate();
	assert.equal(opens, 1);
	send(1, 'hello', { token: relay.token }); state(1, '');
	send(9, 'grant', { targetId: 1, code: 'c'.repeat(43) });
	assert.equal(messages.at(-1), '1:session.link.redeem');
	context.mock.timers.tick(2000);
	assert.equal(closes, 0);
	state(1, '10:1'); relay.nativeSessionChanged();
	context.mock.timers.tick(1000);
	assert.equal(closes, 1);
	state(9, '10:1'); context.mock.timers.tick(60_000); await setImmediate();
	assert.equal(opens, 1);
	relay.nativeSessionChanged(); await setImmediate();
	assert.equal(opens, 2);
	send(2, 'hello', { token: relay.token }); state(2, '11:1');
	send(2, 'grant', { targetId: 9, code: 'd'.repeat(43) });
	assert.equal(messages.at(-1), '9:session.link.redeem');
	state(9, '11:1');
	context.mock.timers.tick(1000);
	assert.equal(closes, 2);
	page.dispose();
});
