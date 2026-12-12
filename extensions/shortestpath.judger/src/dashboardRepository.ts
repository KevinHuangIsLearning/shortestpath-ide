/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { DashboardRecord } from './dashboardStats';
import { MANIFEST_FILE, STORAGE_DIRECTORY } from './storageLayout';
import { readDirectory } from './directoryReader';

/** Reject escape paths and symlinks; all editor actions must stay in the workspace. */
export function dashboardContains(root: string, file: string): boolean {
	const relative = path.relative(root, file);
	return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

const IGNORED = new Set(['.git', 'node_modules', 'dist', 'out', '.vscode-test', '.build']);
/** Judger storage roots, plus the pre-`.shortestpath` CPH layout. */
const STORAGE_NAMES = new Set([STORAGE_DIRECTORY, '.cph']);
/** Directories inside a problem that never hold another problem. */
const DATA_DIRECTORIES = new Set(['samples', 'testcases', 'tmp', 'drawing']);
const METADATA_KEYS = ['name', 'url', 'srcPath', 'workspaceRelativeSourcePath', 'timeAcceptedAtUnixMs', 'timePartialAcceptedAtUnixMs', 'timePausedAtUnixMs', 'timeSpentMs', 'timeStartedAtUnixMs', 'local', 'group', 'importedFrom', 'importedUrl', 'tests'];

type Manifest = { file: string; versioned: boolean; storage: string };

/**
 * Read metadata only: never load samples, migrate files or rewrite legacy
 * records. A problem is discovered through its `problem.json`, so the mirrored
 * directory layout is the only thing that has to be scanned.
 */
export async function readDashboard(roots: string[], saveLocation?: string, includeBackups = false, listDirectory = readDirectory): Promise<{ records: DashboardRecord[]; skipped: number }> {
	const selected = new Map<string, { record: DashboardRecord; rank: number; modified: number }>();
	const all: DashboardRecord[] = [];
	let skipped = 0;
	const readEntries = async (directory: string) => {
		try { return await listDirectory(directory); }
		catch { skipped++; return []; }
	};
	const preferred = saveLocation ? path.resolve(saveLocation) : undefined;
	const readManifest = async (root: string, manifest: Manifest, findUniqueMirror: (name: string) => string | null | undefined, resolveRoot: () => Promise<string>): Promise<{ record: DashboardRecord; key?: string; rank?: number; modified?: number; hasCreatedAt?: boolean } | undefined> => {
		try {
			const stat = await fs.lstat(manifest.file);
			if (!stat.isFile() || stat.isSymbolicLink()) { throw new Error('Invalid manifest'); }
			const contents = await fs.readFile(manifest.file, 'utf8');
			const stored = JSON.parse(contents);
			if (manifest.versioned && stored?.version !== 2) { throw new Error('Unsupported problem data'); }
			const metadata = manifest.versioned || path.basename(manifest.file) === MANIFEST_FILE ? stored?.problem : stored;
			if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || !Object.keys(metadata).some(key => METADATA_KEYS.includes(key))) { throw new Error('Invalid metadata'); }
			const text = (key: string): string => typeof metadata[key] === 'string' ? metadata[key] : '';
			// Shared custom storage must never assign another workspace's record to this root.
			if (includeBackups && !dashboardContains(root, manifest.file) && path.isAbsolute(text('srcPath')) && !dashboardContains(root, text('srcPath'))) { return; }
			const directory = path.dirname(manifest.file);
			const mirrored = manifest.versioned ? path.join(root, path.relative(manifest.storage, directory)) : '';
			const declared = text('workspaceRelativeSourcePath') ? path.resolve(root, text('workspaceRelativeSourcePath'))
				: text('srcPath') ? path.resolve(root, text('srcPath')) : '';
			// The mirrored directory names the source even when the metadata is stale.
			const candidate = declared && dashboardContains(root, declared) ? declared : mirrored;
			let source = candidate;
			let sourceAvailable = false;
			let sourceMissing = false;
			if (source && dashboardContains(root, source)) {
				try {
					sourceAvailable = dashboardContains(await resolveRoot(), await fs.realpath(source)) && (await fs.stat(source)).isFile();
					if (!sourceAvailable) { source = ''; }
				} catch (error) {
					sourceMissing = (error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR';
					if (!sourceMissing) { source = ''; }
				}
			} else { source = ''; }
			const birth = (manifest.versioned ? (await fs.stat(directory)).birthtimeMs : stat.birthtimeMs) || stat.mtimeMs;
			const started = metadata.timeStartedAtUnixMs;
			const createdFallback = typeof started === 'number' && Number.isFinite(started) && started > 0 && !Number.isNaN(new Date(started).getTime()) ? Math.min(birth, started) : birth;
			const legacyName = manifest.versioned || path.basename(manifest.file) === MANIFEST_FILE
				? path.basename(directory)
				: path.basename(manifest.file);
			const record: DashboardRecord = {
				name: text('name') || path.basename(source || legacyName).replace(/^\.(.+)_[a-f0-9]{32}\.prob(\.judger)?$/, '$1').replace(/\.prob$/, ''),
				url: text('url'), group: text('group'), srcPath: source, recordId: manifest.file, recordFingerprint: crypto.createHash('sha256').update(contents).digest('hex'), sourceAvailable, sourceMissing,
				interactive: false, timeLimit: 0, memoryLimit: 0,
				createdAtUnixMs: typeof metadata.dashboardCreatedAtUnixMs === 'number' && Number.isFinite(metadata.dashboardCreatedAtUnixMs) && metadata.dashboardCreatedAtUnixMs > 0 && !Number.isNaN(new Date(metadata.dashboardCreatedAtUnixMs).getTime()) ? metadata.dashboardCreatedAtUnixMs : createdFallback,
				dashboardTimeCapped: metadata.dashboardTimeCapped === true,
				dashboardCompletion: ['none', 'partial', 'accepted'].includes(metadata.dashboardCompletion) ? metadata.dashboardCompletion : undefined,
				local: typeof metadata.local === 'boolean' ? metadata.local : undefined,
				importedFrom: text('importedFrom') || undefined, importedUrl: text('importedUrl') || undefined,
			};
			for (const key of ['timeAcceptedAtUnixMs', 'timePartialAcceptedAtUnixMs', 'timePausedAtUnixMs', 'timeStartedAtUnixMs', 'timeSpentMs'] as const) {
				const value = metadata[key];
				if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && (key === 'timeSpentMs' || !Number.isNaN(new Date(value).getTime()))) { record[key] = value; }
			}
			if (includeBackups) { return { record }; }
			// One problem can leave a legacy record behind; the current layout wins.
			const singleFile = !manifest.versioned && path.basename(manifest.file) !== MANIFEST_FILE;
			const storageName = (singleFile ? path.basename(manifest.file) : path.basename(directory)).replace(/\.judger$/, '').replace(/\.prob$/, '');
			const encoded = /^\.(.+)_[a-f0-9]{32}$/.exec(storageName)?.[1] ?? storageName;
			const canonical = preferred ? path.resolve(manifest.storage) === preferred : dashboardContains(manifest.storage, directory);
			// A legacy record names its source by an absolute path that may no longer
			// exist. When exactly one mirrored problem carries that file name, they are
			// the same problem and the current layout replaces the legacy metadata.
			const named = path.basename(text('srcPath') || encoded);
			return {
				record,
				key: source || (manifest.versioned ? mirrored : findUniqueMirror(named) ?? path.join(root, encoded)),
				rank: manifest.versioned ? canonical ? 6 : 4 : singleFile ? 1 : 2,
				modified: stat.mtimeMs,
				hasCreatedAt: metadata.dashboardCreatedAtUnixMs !== undefined,
			};
		} catch { skipped++; }
	};
	for (const root of roots) {
		let resolvedRoot: Promise<string> | undefined;
		const resolveRoot = () => resolvedRoot ??= fs.realpath(root).catch(error => {
			resolvedRoot = undefined;
			throw error;
		});
		const storageRoots: string[] = [];
		const stray: Manifest[] = [];
		const findStorage = async (directory: string): Promise<void> => {
			for (const entry of await readEntries(directory)) {
				if (entry.isSymbolicLink()) { continue; }
				const file = path.join(directory, entry.name);
				if (entry.isDirectory()) {
					if (STORAGE_NAMES.has(entry.name)) { storageRoots.push(file); }
					else if (entry.name.endsWith('.prob.judger')) { stray.push({ file: path.join(file, MANIFEST_FILE), versioned: false, storage: file }); }
					else if (!IGNORED.has(entry.name)) { await findStorage(file); }
				} else if (entry.isFile() && entry.name.endsWith('.prob')) {
					// Records of earlier releases could sit next to the source.
					stray.push({ file, versioned: false, storage: root });
				}
			}
		};
		await findStorage(root);
		const external = saveLocation ? path.resolve(saveLocation) : undefined;
		if (external) { storageRoots.push(external); }
		const manifests: Manifest[] = [...stray];
		for (const storage of new Set(storageRoots)) {
			const scan = async (directory: string): Promise<void> => {
				for (const entry of await readEntries(directory)) {
					const file = path.join(directory, entry.name);
					if (entry.isSymbolicLink()) { continue; }
					if (entry.isDirectory()) {
						if (entry.name.endsWith('.prob.judger')) { manifests.push({ file: path.join(file, MANIFEST_FILE), versioned: false, storage }); }
						else if (!DATA_DIRECTORIES.has(entry.name)) { await scan(file); }
					} else if (entry.isFile()) {
						if (entry.name === MANIFEST_FILE) { manifests.push({ file, versioned: true, storage }); }
						else if (entry.name.endsWith('.prob')) { manifests.push({ file, versioned: false, storage }); }
					}
				}
			};
			await scan(storage);
		}
		const unique = [...new Map(manifests.map(manifest => [manifest.file, manifest])).values()];
		let mirrorsByName: Map<string, string | null> | undefined;
		const findUniqueMirror = (name: string) => {
			if (!mirrorsByName) {
				mirrorsByName = new Map();
				for (const manifest of unique) {
					if (!manifest.versioned) { continue; }
					const mirror = path.join(root, path.relative(manifest.storage, path.dirname(manifest.file)));
					const basename = path.basename(mirror);
					mirrorsByName.set(basename, mirrorsByName.has(basename) ? null : mirror);
				}
			}
			return mirrorsByName.get(name);
		};
		const batchSize = 16;
		for (let offset = 0; offset < unique.length; offset += batchSize) {
			const batch = await Promise.all(unique.slice(offset, offset + batchSize).map(manifest => readManifest(root, manifest, findUniqueMirror, resolveRoot)));
			for (const entry of batch) {
				if (!entry) { continue; }
				if (entry.key === undefined) { all.push(entry.record); continue; }
				const { record, key, rank = 0, modified = 0, hasCreatedAt } = entry;
				const previous = selected.get(key);
				if (previous?.record.createdAtUnixMs !== undefined && !hasCreatedAt) { record.createdAtUnixMs = Math.min(record.createdAtUnixMs!, previous.record.createdAtUnixMs); }
				if (previous && rank < previous.rank && previous.record.createdAtUnixMs !== undefined) { previous.record.createdAtUnixMs = Math.min(previous.record.createdAtUnixMs, record.createdAtUnixMs!); }
				if (!previous || rank > previous.rank || rank === previous.rank && modified > previous.modified) {
					selected.set(key, { record, rank, modified });
				}
			}
		}
	}
	return { records: includeBackups ? all : [...selected.values()].map(value => value.record), skipped };
}
