/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { VSBuffer } from '../../out/vs/base/common/buffer.js';
import { extUri } from '../../out/vs/base/common/resources.js';
import { URI } from '../../out/vs/base/common/uri.js';
import { AbstractExtensionsScannerService, ExtensionScannerInput } from '../../out/vs/platform/extensionManagement/common/extensionsScannerService.js';
import { ExtensionType } from '../../out/vs/platform/extensions/common/extensions.js';
import { FileOperationError, FileOperationResult } from '../../out/vs/platform/files/common/files.js';
import { NullLogService } from '../../out/vs/platform/log/common/log.js';

// Read the packaged files once, outside both timed sections.
const root = path.resolve(import.meta.dirname, '../../.build/extensions');
const files = new Map();
const children = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory())
	.map(entry => ({ resource: URI.file(path.join(root, entry.name)), isDirectory: true }));
function load(file) {
	files.set(URI.file(file).toString(), VSBuffer.wrap(readFileSync(file)));
}
for (const { resource } of children) {
	for (const name of readdirSync(resource.fsPath)) {
		if (/^package(\.nls.*)?\.json$/.test(name)) { load(path.join(resource.fsPath, name)); }
	}
}
const translations = {};
const locale = path.join(root, 'MS-CEINTL.vscode-language-pack-zh-hans/translations/extensions');
for (const name of readdirSync(locale)) {
	if (!name.endsWith('.i18n.json')) { continue; }
	const file = path.join(locale, name);
	translations[name.slice(0, -'.i18n.json'.length)] = file;
	load(file);
}

const profile = { cacheHome: URI.parse('memory:/cache') };
const profiles = { defaultProfile: profile };
let reads = 0;
const distinct = new Set();
const fileService = {
	async resolve() { return { children }; },
	async readFile(uri) {
		const key = uri.toString();
		if (uri.scheme === 'file') { reads++; distinct.add(key); }
		if (!files.has(key)) { throw new FileOperationError('Missing file', FileOperationResult.FILE_NOT_FOUND); }
		return { value: files.get(key) };
	},
	async writeFile(uri, value) { files.set(uri.toString(), value); },
	async exists(uri) { return files.has(uri.toString()); },
	async del(uri) { files.delete(uri.toString()); }
};
const product = { builtInExtensionsEnabledWithAutoUpdates: [] };
const identity = { extUri };
const log = new NullLogService();
const environment = { isBuilt: true };
const location = URI.file(root);
const service = new AbstractExtensionsScannerService(location, location, location, profile,
	profiles, {}, fileService, log, environment, product, identity, {
		createInstance(Ctor, ...args) {
			const dependencies = [{}, identity, fileService, product, environment, log];
			return new Ctor(...args, ...(args.length ? [profiles] : []), ...dependencies);
		}
	});
// Invoke the same validation work directly, excluding the idle timer.
const scanner = service.systemExtensionsCachedScanner;
const version = JSON.parse(readFileSync(path.resolve(root, '../../package.json'), 'utf8')).version;
const inputs = [undefined, 'en', 'zh-cn'].map(language => new ExtensionScannerInput(
	location, 1, undefined, undefined, false, undefined, ExtensionType.System, true, version,
	undefined, undefined, false, language, language === 'zh-cn' ? translations : {}));
async function measure(run) {
	reads = 0;
	distinct.clear();
	const start = performance.now();
	const result = await Promise.all(inputs.map(run));
	return { result, stats: { ms: +(performance.now() - start).toFixed(2), reads, distinct: distinct.size } };
}
try {
	const cold = await measure(input => scanner.scanExtensions(input));
	const validation = await measure(input => scanner.validateCache(scanner.getCacheFile(input), input));
	const cached = inputs.map(input => files.has(scanner.getCacheFile(input).toString()));
	console.log(JSON.stringify({
		version, extensions: cold.result.map(list => list.length), cached,
		sha256: createHash('sha256').update(JSON.stringify(cold.result)).digest('hex'),
		cold: cold.stats, validation: validation.stats
	}, null, 2));
	if (cached.includes(false) || cold.result.some(list => !list.length)) { process.exitCode = 1; }
} finally {
	service.dispose();
}
