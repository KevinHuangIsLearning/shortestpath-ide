/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from 'crypto';
import type { SessionLinkPage } from './sessionLinkPage';

interface Peer {
	id: number;
	origin: string;
	integrated: boolean;
	userId: string | null;
	sessionRef: string;
	challenge: string;
	send: (type: string, data: object) => void;
}
interface PendingLink { source: number; challenge: string; expiresAt: number }
const proofPattern = /^[A-Za-z0-9_-]{43}$/;

/** Routes scoped authorization codes; it never receives a cookie or PKCE verifier. */
export class SessionLinkRelay {
	readonly token = randomUUID();
	private readonly peers = new Map<number, Peer>();
	private readonly pending = new Map<number, PendingLink>();
	private readonly paused = new Map<number, Set<number>>();
	private association?: { origin: string; page: SessionLinkPage };

	attachPage(origin: string, page: SessionLinkPage): void {
		this.association = { origin, page };
	}

	nativeSessionChanged(): void {
		const association = this.association;
		if (!association || !this.hasExternal(association.origin)) { return; }
		const native = [...this.peers.values()].find(peer => peer.integrated && peer.origin === association.origin);
		if (!native) { association.page.start(); return; }
		// Redemption itself changes the cookie. Don't cancel the scheduled close
		// or rotate a challenge while the target is still redeeming its grant.
		if (!this.pending.has(native.id)) { native.send('session.link.changed', {}); }
	}

	private hasExternal(origin: string): boolean {
		return [...this.peers.values()].some(peer => !peer.integrated && peer.origin === origin && peer.challenge);
	}

	private updatePage(origin: string, wake: boolean): void {
		if (this.association?.origin !== origin) { return; }
		const { page } = this.association;
		if (!this.hasExternal(origin)) { page.stop(); return; }
		const native = [...this.peers.values()].find(peer => peer.integrated && peer.origin === origin);
		if (!native) {
			if (wake) { page.start(); }
			return;
		}
		// A grant is not completion. Wait for the recipient's new state after redemption.
		if (!native.challenge || [...this.pending].some(([id, link]) => id === native.id || link.source === native.id)
			|| [...this.paused].some(([id, targets]) => id === native.id || targets.has(native.id))) {
			page.start();
		} else { page.settle(); }
	}

	handle(id: number, origin: string, type: string, data: unknown, send: Peer['send']): boolean {
		if (!type.startsWith('session.link.')) { return false; }
		if (!data || typeof data !== 'object' || Array.isArray(data)) { return true; }
		const value = data as Record<string, unknown>;
		if (type === 'session.link.hello') {
			if (value.token !== undefined && value.token !== this.token) { send('session.link.error', { code: 'invalid_bootstrap' }); return true; }
			const integrated = value.token === this.token;
			if (integrated && [...this.peers.values()].some(peer => peer.integrated && peer.id !== id)) { send('session.link.error', { code: 'already_connected' }); return true; }
			this.peers.set(id, { id, origin, integrated, userId: null, sessionRef: '', challenge: '', send });
			send('session.link.ready', {});
			return true;
		}
		const peer = this.peers.get(id);
		if (!peer) { return true; }
		if (type === 'session.link.state') {
			if (!(value.userId === null || typeof value.userId === 'string' && /^[1-9]\d*$/.test(value.userId)) || typeof value.sessionRef !== 'string' || !/^(?:\d+:\d+)?$/.test(value.sessionRef) || typeof value.challenge !== 'string' || !proofPattern.test(value.challenge)) { return true; }
			const first = !peer.challenge;
			const changed = peer.userId !== value.userId || peer.sessionRef !== value.sessionRef;
			if (changed || peer.challenge !== value.challenge) { this.pending.delete(id); }
			if (changed) {
				// Offers from the previous session cannot be redeemed after a switch.
				for (const [target, link] of this.pending) {
					if (link.source === id) { this.pending.delete(target); }
				}
			}
			peer.userId = value.userId; peer.sessionRef = value.sessionRef; peer.challenge = value.challenge;
			if (changed || (first && peer.integrated)) {
				for (const other of this.peers.values()) { if (this.paired(peer, other)) { other.send('session.link.changed', {}); } }
			}
			this.link();
			this.updatePage(origin, !peer.integrated && (first || changed));
		} else if (type === 'session.link.grant') {
			if (typeof value.targetId !== 'number' || typeof value.code !== 'string' || !proofPattern.test(value.code)) { return true; }
			const pending = this.pending.get(value.targetId);
			const target = this.peers.get(value.targetId);
			if (target && pending?.source === id && pending.expiresAt > Date.now() && this.paired(peer, target)) {
				target.send('session.link.redeem', { code: value.code, challenge: pending.challenge });
			}
		} else if (type === 'session.link.failed') {
			const targetId = typeof value.targetId === 'number' ? value.targetId : id;
			const pending = this.pending.get(targetId);
			if (pending && (pending.source === id || targetId === id)) { pending.expiresAt = Date.now() + 1000; }
		} else if (type === 'session.link.pause') {
			const targets = this.paused.get(id) ?? new Set<number>();
			for (const other of this.peers.values()) { if (this.paired(peer, other) && (!other.userId || other.userId === peer.userId)) { targets.add(other.id); other.send('session.link.pause', {}); } }
			this.paused.set(id, targets);
			this.updatePage(origin, false);
		} else if (type === 'session.link.resume') {
			this.resume(id);
			this.updatePage(origin, false);
		}
		return true;
	}

	remove(id: number): void {
		const peer = this.peers.get(id);
		this.resume(id);
		for (const targets of this.paused.values()) { targets.delete(id); }
		this.peers.delete(id); this.pending.delete(id);
		for (const [target, pending] of this.pending) { if (pending.source === id) { this.pending.delete(target); } }
		if (peer && !peer.integrated) { this.updatePage(peer.origin, false); }
	}

	private resume(id: number): void {
		for (const target of this.paused.get(id) ?? []) { this.peers.get(target)?.send('session.link.resume', {}); }
		this.paused.delete(id);
	}

	private paired(a: Peer, b: Peer): boolean {
		return a.id !== b.id && a.origin === b.origin && a.integrated !== b.integrated;
	}

	private link(): void {
		for (const target of this.peers.values()) {
			if (!target.challenge || (this.pending.get(target.id)?.expiresAt ?? 0) > Date.now()) { continue; }
			const source = [...this.peers.values()].find(peer => this.paired(peer, target) && peer.userId && peer.sessionRef && peer.sessionRef !== target.sessionRef && (!target.userId || target.userId === peer.userId));
			if (!source) { continue; }
			this.pending.set(target.id, { source: source.id, challenge: target.challenge, expiresAt: Date.now() + 30_000 });
			target.send('session.link.wait', {});
			source.send('session.link.offer', { targetId: target.id, challenge: target.challenge });
		}
	}
}
