/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DashboardRecord } from './dashboardStats';
import { dashboardContains } from './dashboardRepository';
import { MANIFEST_FILE, moveDirectoryInto } from './storageLayout';

export type SourceRename = { oldPath: string; newPath: string };

/** Directory renames retain the suffix of each bound source. */
export function renamedSource(source: string, renames: SourceRename[]): string | undefined {
	let current = path.resolve(source), changed = false;
	for (const rename of renames) {
		if (current === path.resolve(rename.oldPath) || dashboardContains(rename.oldPath, current)) {
			current = path.resolve(rename.newPath, path.relative(rename.oldPath, current)); changed = true;
		}
	}
	return changed ? current : undefined;
}

function missing(source: string): boolean {
	try { fs.statSync(source); return false; }
	catch (error) { return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''); }
}

/** Resolve the nearest existing parent before trusting a missing filesystem path. */
function owned(file: string, roots: string[]): boolean {
	let parent = file;
	while (!fs.existsSync(parent) && path.dirname(parent) !== parent) { parent = path.dirname(parent); }
	try {
		const real = fs.realpathSync(parent);
		return roots.some(root => dashboardContains(root, file) && (real === fs.realpathSync(root) || dashboardContains(fs.realpathSync(root), real)));
	} catch { return false; }
}

function writeAtomically(file: string, contents: string): void {
	const temporary = `${file}.${crypto.randomBytes(16).toString('hex')}.tmp`;
	try { fs.writeFileSync(temporary, contents); fs.renameSync(temporary, file); }
	finally { fs.rmSync(temporary, { force: true }); }
}

/**
 * Delete problem data whose source disappeared, or move it along with a renamed
 * source. A record is the manifest; its problem directory holds every artifact,
 * so a rename is one directory move and nothing inside it needs rebasing.
 */
export function reconcileSourceRecords(
	records: DashboardRecord[],
	roots: string[],
	renames: SourceRename[],
	problemDirectory: (source: string) => string,
	saveLocation?: string,
	migrateLegacy?: (recordId: string, source: string) => boolean,
): { deleted: string[]; renamed: SourceRename[] } {
	// Recheck sources after the asynchronous scan. A single offline deletion
	// or rename should not synchronously reopen every other problem. Include
	// all backups of affected sources and validate them before any mutation.
	const ordered = records.filter(({ srcPath, recordId }) =>
		srcPath && recordId && ((renames.length && renamedSource(srcPath, renames)) || missing(srcPath))
	);
	if (!ordered.length) {
		return { deleted: [], renamed: [] };
	}

	const deleted = new Set<string>(), moved = new Map<string, string>();
	const storageRoots = [...roots, ...(saveLocation ? [saveLocation] : [])];
	const rank = (record: DashboardRecord) => {
		if (!record.recordId || !record.srcPath) { return 0; }
		if (path.basename(record.recordId) !== MANIFEST_FILE) { return 1; }
		return path.dirname(record.recordId) === problemDirectory(record.srcPath) ? 4 : 2;
	};
	ordered.sort((a, b) => rank(b) - rank(a));
	// Reject stale batches before any deletion or relocation can escape notification.
	for (const record of ordered) {
		if (record.recordFingerprint && record.recordId && record.srcPath && owned(record.srcPath, roots) && owned(record.recordId, storageRoots) && fs.existsSync(record.recordId)) {
			const contents = fs.readFileSync(record.recordId, 'utf8');
			if (crypto.createHash('sha256').update(contents).digest('hex') !== record.recordFingerprint) { throw Object.assign(new Error('Source record changed during reconciliation'), { code: 'SOURCE_RECORD_CHANGED' }); }
		}
	}
	for (const record of ordered) {
		const source = record.srcPath, manifest = record.recordId;
		if (!source || !manifest) { continue; }
		if (!owned(source, roots) || !owned(manifest, storageRoots) || !fs.existsSync(manifest)) { continue; }
		const stat = fs.lstatSync(manifest);
		if (!stat.isFile() || stat.isSymbolicLink()) { continue; }
		const contents = fs.readFileSync(manifest, 'utf8');
		const stored = JSON.parse(contents);
		const directory = path.dirname(manifest);
		const versioned = path.basename(manifest) === MANIFEST_FILE && stored?.version === 2;
		const next = renamedSource(source, renames);
		if (!next) {
			if (!missing(source)) { continue; }
			if (versioned) {
				fs.rmSync(directory, { recursive: true, force: true });
			} else if (path.basename(manifest) === MANIFEST_FILE) {
				fs.rmSync(directory, { recursive: true, force: true });
			} else {
				fs.rmSync(manifest, { force: true });
			}
			deleted.add(source);
			continue;
		}
		if (next === source) { continue; }
		if (!owned(next, roots) || !fs.existsSync(next) || !fs.statSync(next).isFile()) { continue; }
		if (!versioned) {
			if (migrateLegacy?.(manifest, next)) { moved.set(source, next); }
			continue;
		}
		const destination = problemDirectory(next);
		const target = path.join(destination, MANIFEST_FILE);
		// An existing manifest belongs to another record; never overwrite it.
		if (destination === directory || fs.existsSync(target)) { continue; }
		const metadata = stored.problem;
		if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) { continue; }
		const owner = [...roots].sort((a, b) => b.length - a.length).find(root => dashboardContains(root, next))!;
		metadata.srcPath = next;
		metadata.workspaceRelativeSourcePath = path.relative(owner, next);
		metadata.storageRevision = crypto.randomUUID();
		moveDirectoryInto(directory, destination);
		writeAtomically(target, JSON.stringify({ ...stored, problem: metadata }));
		moved.set(source, next);
	}
	return { deleted: [...deleted], renamed: [...moved].map(([oldPath, newPath]) => ({ oldPath, newPath })) };
}
