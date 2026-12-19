/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DraftStorage } from './draftStorage';
import { DraftSnapshot, DrawingEntry, DrawingFileState, isDraftSnapshot } from './protocol';

interface StoredEntry extends DrawingEntry { readonly snapshot?: DraftSnapshot; readonly markdown?: string; readonly website?: string }
interface Catalog { readonly version: 1; readonly revision?: string; readonly active: string; readonly entries: readonly StoredEntry[] }

const marker = '.entry.json';

// Preserve ordinary names literally. Escape reserved filenames and characters
// so a note created on one OS can be opened on another.
function diskName(name: string): string {
	if (/^(?:~|\.entry\.json$|active\.json$|files\.json$|draft\.json$|(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))|[<>:"|?*]|\.$/i.test(name)) {
		return '~' + Buffer.from(name).toString('base64url');
	}
	return name;
}

async function readText(file: string): Promise<string | undefined> {
	try { return await fs.readFile(file, 'utf8'); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return undefined; }
		throw error;
	}
}

async function writeText(file: string, value: string): Promise<void> {
	const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
	try {
		await fs.writeFile(temporary, value, { flag: 'wx' });
		await fs.rename(temporary, file);
	} finally { await fs.rm(temporary, { force: true }); }
}

/** The directory tree owns the hierarchy. Stable IDs keep open tabs bound across moves. */
export class DrawingFiles {
	private catalog: Catalog | undefined;
	constructor(private readonly folder: string, private readonly defaultName: string, private readonly previousFolder?: string) { }

	private async readLegacyCatalog(folder: string): Promise<Catalog | undefined> {
		let data: Catalog;
		try {
			data = JSON.parse(await fs.readFile(path.join(folder, 'files.json'), 'utf8')) as Catalog;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
			return undefined;
		}
		this.validate(data);
		const selection = await fs.readFile(path.join(folder, 'active.json'), 'utf8')
			.then(content => JSON.parse(content) as { revision?: string; id?: string } | null)
			.catch(() => undefined);
		return selection && selection.revision === data.revision && data.entries.some(entry => entry.id === selection.id && entry.kind === 'file')
			? { ...data, active: selection.id! } : data;
	}

	private async readTree(): Promise<Catalog | undefined> {
		const selection = JSON.parse(await readText(path.join(this.folder, 'active.json')) ?? 'null') as { version?: number; id?: string } | null;
		const entries: StoredEntry[] = [];
		const visit = async (directory: string, parent: string): Promise<void> => {
			for (const child of await fs.readdir(directory, { withFileTypes: true })) {
				if (!child.isDirectory()) { continue; }
				const location = path.join(directory, child.name);
				const raw = await readText(path.join(location, marker));
				if (!raw) { continue; }
				const { id, kind } = JSON.parse(raw);
				const decoded = child.name.startsWith('~') ? Buffer.from(child.name.slice(1), 'base64url').toString() : child.name;
				const name = diskName(decoded) === child.name ? decoded : child.name;
				const entry = { id, kind, name, parent };
				if (kind === 'folder') {
					entries.push(entry);
					await visit(location, id);
				} else {
					const markdown = await readText(path.join(location, 'notes.md'));
					const website = await readText(path.join(location, 'website.json'));
					const snapshot = await new DraftStorage(path.join(location, 'drawing')).read();
					entries.push({ ...entry, markdown, snapshot, website: website === undefined ? undefined : JSON.parse(website).url });
				}
			}
		};
		await visit(this.folder, '');
		if (selection?.version !== 2 && !entries.length) { return undefined; }
		const active = entries.find(entry => entry.kind === 'file' && entry.id === selection?.id) ?? entries.find(entry => entry.kind === 'file');
		const catalog: Catalog = { version: 1, entries, active: active?.id ?? '' };
		this.validate(catalog);
		return catalog;
	}

	private async createDirectory(parent: string, entry: StoredEntry): Promise<string> {
		const destination = path.join(parent, diskName(entry.name));
		const stage = await fs.mkdtemp(path.join(parent, '.new-'));
		try {
			if (entry.kind === 'file') {
				await fs.writeFile(path.join(stage, 'notes.md'), entry.markdown ?? '', 'utf8');
				if (entry.website !== undefined) { await fs.writeFile(path.join(stage, 'website.json'), JSON.stringify({ url: entry.website })); }
				if (entry.snapshot) { await new DraftStorage(path.join(stage, 'drawing')).save(entry.snapshot); }
			}
			await fs.writeFile(path.join(stage, marker), JSON.stringify({ id: entry.id, kind: entry.kind }));
			await this.checkDestination(destination);
			await fs.rename(stage, destination);
			return destination;
		} catch (error) {
			await fs.rm(stage, { recursive: true, force: true });
			throw error;
		}
	}

	private async checkDestination(destination: string, from?: string): Promise<void> {
		const existing = await fs.lstat(destination).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== 'ENOENT') { throw error; }
			return undefined;
		});
		if (!existing) { return; }
		if (from) {
			const current = await fs.lstat(from);
			if (current.dev === existing.dev && current.ino === existing.ino) { return; }
		}
		throw new Error('Note destination already exists');
	}

	private async migrate(): Promise<Catalog> {
		const local = await this.readLegacyCatalog(this.folder);
		const legacy = local ?? (this.previousFolder ? await this.readLegacyCatalog(this.previousFolder) : undefined);
		const snapshot = legacy ? undefined : await new DraftStorage(this.previousFolder ?? this.folder).read();
		const catalog: Catalog = legacy ?? (snapshot
			? { version: 1, active: 'draft', entries: [{ id: 'draft', parent: '', name: this.defaultName, kind: 'file', snapshot }] }
			: { version: 1, active: '', entries: [] });
		if (!legacy && !snapshot) { return catalog; }
		const stage = await fs.mkdtemp(path.join(this.folder, '.migration-'));
		const moved: string[] = [];
		try {
			const populate = async (parent: string, directory: string): Promise<void> => {
				for (const entry of catalog.entries) {
					if (entry.parent !== parent) { continue; }
					const location = await this.createDirectory(directory, entry);
					if (entry.kind === 'folder') { await populate(entry.id, location); }
				}
			};
			await populate('', stage);
			for (const child of await fs.readdir(stage)) {
				const destination = path.join(this.folder, child);
				await this.checkDestination(destination);
				await fs.rename(path.join(stage, child), destination);
				moved.push(destination);
			}
			await this.writeSelection(catalog.active);
		} catch (error) {
			for (const location of moved) { await fs.rename(location, path.join(stage, path.basename(location))); }
			throw error;
		} finally { await fs.rm(stage, { recursive: true, force: true }); }
		if (local) {
			await fs.rename(path.join(this.folder, 'files.json'), path.join(this.folder, `files-${randomUUID()}.json.bak`));
		}
		return catalog;
	}

	async load(): Promise<DraftSnapshot | undefined> {
		if (!this.catalog) {
			await fs.mkdir(this.folder, { recursive: true });
			this.catalog = await this.readTree() ?? await this.migrate();
		}
		return this.catalog.entries.find(entry => entry.id === this.catalog!.active)?.snapshot;
	}

	state(): DrawingFileState {
		return { active: this.catalog!.active, entries: this.catalog!.entries.map(({ id, parent, name, kind }) => ({ id, parent, name, kind })) };
	}

	snapshot(id = this.catalog!.active): DraftSnapshot | undefined {
		const entry = this.entry(id);
		if (entry.kind !== 'file') { throw new Error('Invalid drawing'); }
		return entry.snapshot;
	}

	async save(snapshot: DraftSnapshot, id = this.catalog!.active): Promise<void> {
		this.snapshot(id);
		if (!isDraftSnapshot(snapshot)) { throw new Error('Invalid drawing'); }
		const directory = await this.directory(id);
		const drawing = path.join(directory, 'drawing');
		await this.checkDirectory(drawing, true);
		await new DraftStorage(drawing).save(snapshot);
		this.update(id, { snapshot });
	}

	markdown(id: string): string | undefined { return this.entry(id).markdown; }

	async website(id: string, action: 'read' | 'save' | 'reset', url?: string): Promise<string | undefined> {
		const entry = this.catalog!.entries.find(item => item.id === id && item.kind === 'file');
		if (!entry) { return undefined; }
		const website = action === 'read' ? entry.website ?? url : action === 'reset' ? undefined : url;
		if (website !== entry.website) {
			const file = path.join(await this.directory(id), 'website.json');
			if (website === undefined) { await fs.rm(file, { force: true }); }
			else { await writeText(file, JSON.stringify({ url: website })); }
			this.update(id, { website });
		}
		return website;
	}

	async saveMarkdown(id: string, markdown: string): Promise<void> {
		const entry = this.entry(id);
		if (entry.kind !== 'file' || (entry.markdown ?? '') === markdown) { return; }
		await writeText(path.join(await this.directory(id), 'notes.md'), markdown);
		this.update(id, { markdown });
	}

	async open(id: string): Promise<DraftSnapshot | undefined> {
		const entry = this.entry(id);
		if (entry.kind !== 'file') { throw new Error('Invalid drawing'); }
		if (id !== this.catalog!.active) {
			await this.writeSelection(id);
			this.catalog = { ...this.catalog!, active: id };
		}
		return entry.snapshot;
	}

	async create(parent: string, name: string, kind: 'file' | 'folder', snapshot?: DraftSnapshot): Promise<void> {
		this.checkParent(parent);
		this.checkName(name, parent);
		const id = randomUUID();
		const entry = { id, parent, name, kind, snapshot };
		const active = kind === 'file' ? id : this.catalog!.active;
		const location = await this.createDirectory(await this.directory(parent), entry);
		try { await this.writeSelection(active); }
		catch (error) {
			await fs.rm(location, { recursive: true, force: true });
			throw error;
		}
		this.catalog = { ...this.catalog!, active, entries: [...this.catalog!.entries, entry] };
	}

	async rename(id: string, name: string): Promise<void> {
		const entry = this.entry(id);
		this.checkName(name, entry.parent, id);
		const from = await this.directory(id);
		const to = path.join(path.dirname(from), diskName(name));
		await this.checkDestination(to, from);
		await fs.rename(from, to);
		this.update(id, { name });
	}

	async move(id: string, parent: string): Promise<void> {
		const entry = this.entry(id);
		this.checkParent(parent);
		for (let ancestor = parent; ancestor; ancestor = this.entry(ancestor).parent) {
			if (ancestor === id) { throw new Error('Invalid folder'); }
		}
		this.checkName(entry.name, parent, id);
		if (entry.parent === parent) { return; }
		const from = await this.directory(id);
		const to = path.join(await this.directory(parent), diskName(entry.name));
		await this.checkDestination(to);
		await fs.rename(from, to);
		this.update(id, { parent });
	}

	async remove(id: string): Promise<boolean> {
		this.entry(id);
		const removed = new Set([id]);
		for (let changed = true; changed;) {
			changed = false;
			for (const entry of this.catalog!.entries) {
				if (removed.has(entry.parent) && !removed.has(entry.id)) { removed.add(entry.id); changed = true; }
			}
		}
		const entries = this.catalog!.entries.filter(entry => !removed.has(entry.id));
		const switched = removed.has(this.catalog!.active);
		const active = switched ? (entries.find(entry => entry.kind === 'file')?.id ?? '') : this.catalog!.active;
		const directory = await this.directory(id);
		await this.checkRemoval(id, directory);
		await this.writeSelection(active);
		await fs.rm(directory, { recursive: true });
		this.catalog = { ...this.catalog!, active, entries };
		return switched;
	}

	private entry(id: string): StoredEntry {
		const entry = this.catalog!.entries.find(entry => entry.id === id);
		if (!entry) { throw new Error('Drawing no longer exists'); }
		return entry;
	}
	private checkParent(id: string): void { if (id && this.entry(id).kind !== 'folder') { throw new Error('Invalid folder'); } }
	private checkName(name: string, parent: string, except?: string): void {
		if (!name.trim() || name !== name.trim() || name.length > 128 || /[\\/\x00-\x1f]/.test(name) || name === '.' || name === '..') { throw new Error('Invalid name'); }
		if (this.catalog!.entries.some(entry => entry.parent === parent && entry.id !== except && entry.name.toLowerCase() === name.toLowerCase())) { throw new Error('Name already exists'); }
	}
	private validate(data: Catalog): void {
		if (data?.version !== 1 || !Array.isArray(data.entries)) { throw new Error('Invalid drawing catalog'); }
		const ids = new Set<string>();
		const names = new Set<string>();
		for (const entry of data.entries) {
			if (entry?.website !== undefined && typeof entry.website !== 'string') { throw new Error('Invalid note website'); }
			if (entry?.markdown !== undefined && typeof entry.markdown !== 'string') { throw new Error('Invalid draft text'); }
			if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) || typeof entry.parent !== 'string' || typeof entry.name !== 'string' || !['file', 'folder'].includes(entry.kind) || (entry.snapshot !== undefined && (entry.kind !== 'file' || !isDraftSnapshot(entry.snapshot)))) { throw new Error('Invalid drawing catalog'); }
			const key = JSON.stringify([entry.parent, entry.name.toLowerCase()]);
			if (!entry.name.trim() || entry.name !== entry.name.trim() || entry.name.length > 128 || /[\\/\x00-\x1f]/.test(entry.name) || entry.name === '.' || entry.name === '..' || names.has(key)) { throw new Error('Invalid drawing catalog'); }
			ids.add(entry.id); names.add(key);
		}
		for (const entry of data.entries) {
			const seen = new Set([entry.id]);
			for (let parent = entry.parent; parent;) {
				const folder = data.entries.find(candidate => candidate.id === parent);
				if (!folder || folder.kind !== 'folder' || seen.has(parent)) { throw new Error('Invalid drawing catalog'); }
				seen.add(parent); parent = folder.parent;
			}
		}
		if (data.active === '' && !data.entries.some(entry => entry.kind === 'file')) { return; }
		if (!data.entries.some(entry => entry.id === data.active && entry.kind === 'file')) { throw new Error('Invalid drawing catalog'); }
	}
	private update(id: string, values: Partial<StoredEntry>): void {
		this.catalog = { ...this.catalog!, entries: this.catalog!.entries.map(entry => entry.id === id ? { ...entry, ...values } : entry) };
	}

	private writeSelection(id: string): Promise<void> {
		return writeText(path.join(this.folder, 'active.json'), JSON.stringify({ version: 2, id }));
	}

	private async checkDirectory(directory: string, optional = false): Promise<void> {
		try {
			if (!(await fs.lstat(directory)).isDirectory()) { throw new Error('Invalid note directory'); }
		} catch (error) {
			if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
		}
	}

	private async directory(id: string): Promise<string> {
		if (!id) {
			await this.checkDirectory(this.folder);
			return this.folder;
		}
		const entry = this.entry(id);
		const directory = path.join(await this.directory(entry.parent), diskName(entry.name));
		await this.checkDirectory(directory);
		const metadata = JSON.parse(await fs.readFile(path.join(directory, marker), 'utf8'));
		if (metadata.id !== id || metadata.kind !== entry.kind) { throw new Error('Note directory changed'); }
		return directory;
	}

	// Never remove a sibling file, directory or linked resource introduced outside the notes tree.
	private async checkRemoval(id: string, directory: string): Promise<void> {
		const entry = this.entry(id);
		const children = new Map(this.catalog!.entries.filter(item => item.parent === id).map(item => [diskName(item.name), item]));
		for (const item of await fs.readdir(directory, { withFileTypes: true })) {
			if (item.isFile() && item.name === marker) { continue; }
			if (entry.kind === 'file') {
				if (item.isFile() && (item.name === 'notes.md' || item.name === 'website.json')) { continue; }
				if (item.isDirectory() && item.name === 'drawing') {
					const files = await fs.readdir(path.join(directory, item.name), { withFileTypes: true });
					if (files.every(file => file.isFile() && file.name === 'draft.json')) { continue; }
				}
			} else {
				const child = children.get(item.name);
				if (item.isDirectory() && child) {
					await this.checkRemoval(child.id, await this.directory(child.id));
					continue;
				}
			}
			throw new Error('Unexpected content in note directory');
		}
	}
}
