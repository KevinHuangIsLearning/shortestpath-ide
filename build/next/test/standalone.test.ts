/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { suite, test, type TestContext } from 'node:test';
import * as os from 'os';
import * as path from 'path';
import { type RawSourceMap } from 'source-map';
import { Writable } from 'stream';
import { pipeline } from 'stream/promises';
import type Vinyl from 'vinyl';
import vfs from 'vinyl-fs';
import { filter, gulp } from '../../lib/gulp/facade.ts';
import { compileStandaloneFiles } from '../standalone.ts';
import { transpileFile } from '../transpile.ts';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const srcDir = path.join(repoRoot, 'src');
const sourceMapRoot = 'https://example.test/sourcemaps/commit';
const sourceMapBaseUrl = `${sourceMapRoot}/core`;
const preloads = [
	{
		file: 'vs/base/parts/sandbox/electron-browser/preload.ts',
		markers: ['startsWith(', 'postMessage(', 'exposeInMainWorld('],
	},
	{
		file: 'vs/base/parts/sandbox/electron-browser/preload-aux.ts',
		markers: ['startsWith(', 'setZoomLevel(', 'exposeInMainWorld('],
	},
	{
		file: 'vs/platform/browserView/electron-browser/preload-browserView.ts',
		markers: ['isTrusted', 'exposeInMainWorld(', 'getBoundingClientRect(', '_onPicked('],
	},
];
const darkReaderPreload = 'vs/platform/browserView/electron-browser/preload-darkReader.js';
const javascriptFiles = preloads.map(({ file }) => file.replace(/\.ts$/, '.js')).sort();

suite('standalone preloads', () => {

	for (const target of ['server', 'server-web', 'web'] as const) {
		test(`does not read or emit desktop preloads for ${target}`, async t => {
			const root = await temporaryDirectory(t);
			const outDir = path.join(root, 'out');
			await compileStandaloneFiles(path.join(root, 'missing-src'), outDir, target, true, sourceMapBaseUrl);
			assert.strictEqual(fs.existsSync(outDir), false);
		});
	}

	test('development transpilation keeps inline maps without embedded sources', async t => {
		const outDir = path.join(await temporaryDirectory(t), 'out');
		const maps = await Promise.all(preloads.map(async ({ file }) => {
			const entryPath = path.join(srcDir, file);
			const outPath = path.join(outDir, file.replace(/\.ts$/, '.js'));
			await transpileFile(entryPath, outPath);
			const output = await fs.promises.readFile(outPath, 'utf8');
			const encodedMap = output.match(/^\/\/# sourceMappingURL=data:application\/json;base64,(?<map>.+)$/m)?.groups?.map;
			assert.ok(encodedMap);
			const map: RawSourceMap = JSON.parse(Buffer.from(encodedMap, 'base64').toString('utf8'));
			return { sources: map.sources.map(source => path.normalize(source)), sourcesContent: map.sourcesContent };
		}));
		assert.deepStrictEqual({
			files: await outputFiles(outDir),
			maps,
		}, {
			files: javascriptFiles,
			maps: preloads.map(({ file }) => ({ sources: [path.join(srcDir, file)], sourcesContent: undefined })),
		});
	});

	test('CI upload layout and map stripping retain final JavaScript and checksum bytes', async t => {
		const root = await temporaryDirectory(t);
		const outDir = path.join(root, 'out');
		const packagedOut = path.join(root, 'package', 'out');
		await compileStandaloneFiles(srcDir, outDir, 'desktop', true, sourceMapBaseUrl);
		const finalContents = await Promise.all([...javascriptFiles, darkReaderPreload].map(file => fs.promises.readFile(path.join(outDir, file))));
		const uploadedPaths: string[] = [];

		// Match upload-sourcemaps.ts: select maps relative to the output root and insert core/.
		await pipeline(
			vfs.src('**/*.map', { cwd: outDir, base: outDir }),
			new Writable({
				objectMode: true,
				write(file: Vinyl, _encoding, callback) {
					file.path = path.join(file.base, 'core', file.relative);
					uploadedPaths.push(file.relative.replaceAll('\\', '/'));
					callback();
				},
			}),
		);

		// Match packageTask's CI filter, without assembling an Electron distribution.
		await pipeline(
			gulp.src('**', { cwd: outDir, base: outDir }),
			filter(['**', '!**/*.{js,css}.map'], { dot: true }),
			gulp.dest(packagedOut),
		);

		const packagedContents = await Promise.all([...javascriptFiles, darkReaderPreload].map(file => fs.promises.readFile(path.join(packagedOut, file))));
		assert.deepStrictEqual({
			uploadedPaths: uploadedPaths.sort(),
			packagedFiles: await outputFiles(packagedOut),
			comments: packagedContents.map(contents => contents.toString().trimEnd().split('\n').at(-1)),
			checksums: packagedContents.map(checksum),
			unchangedBytes: packagedContents.map((contents, index) => contents.equals(finalContents[index])),
		}, {
			uploadedPaths: [...javascriptFiles, darkReaderPreload].map(file => `core/${file}.map`),
			packagedFiles: [...javascriptFiles, darkReaderPreload],
			comments: [...javascriptFiles, darkReaderPreload].map(file => `//# sourceMappingURL=${sourceMapRoot}/core/${file}.map`),
			checksums: finalContents.map(checksum),
			unchangedBytes: [...javascriptFiles, darkReaderPreload].map(() => true),
		});

		const preloadIndex = javascriptFiles.indexOf('vs/base/parts/sandbox/electron-browser/preload.js');
		const beforeURLRewrite = finalContents[preloadIndex].toString().replace(
			/^\/\/# sourceMappingURL=.+$/m,
			'//# sourceMappingURL=preload.js.map',
		);
		assert.notStrictEqual(checksum(finalContents[preloadIndex]), checksum(Buffer.from(beforeURLRewrite)));
	});

	test('fails rather than skipping missing standalone sources', async t => {
		const root = await temporaryDirectory(t);
		await assert.rejects(
			compileStandaloneFiles(path.join(root, 'missing-src'), path.join(root, 'out'), 'desktop', true),
			/Build failed/,
		);
	});
});

async function temporaryDirectory(t: TestContext): Promise<string> {
	const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-standalone-test-'));
	t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
	return root;
}

async function outputFiles(outDir: string): Promise<string[]> {
	const entries = await fs.promises.readdir(outDir, { recursive: true, withFileTypes: true });
	return entries.filter(entry => entry.isFile())
		.map(entry => path.relative(outDir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
		.sort();
}


function checksum(contents: Buffer): string {
	return crypto.createHash('sha256').update(contents).digest('base64').replace(/=+$/, '');
}
