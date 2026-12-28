/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import esbuild from 'esbuild';
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { sharedShikiAssets } from './.shiki-assets.mts';

// SVG images cannot load external font resources. Embed the exact KaTeX fonts
// used by the live webview rather than substituting or measuring glyphs.
const katexRoot = join(import.meta.dirname, 'resources/katex');
const katexCss = readFileSync(join(katexRoot, 'katex.min.css'), 'utf8').replace(
	/src:[^;}]+/g, source => {
		const font = source.match(/url\(([^)]+\.woff2)\)/);
		return font ? `src:url(data:font/woff2;base64,${readFileSync(join(katexRoot, font[1])).toString('base64')}) format('woff2')` : source;
	},
);
const assets = new Map<string, string>();
export const readerBuild = await esbuild.build({
	absWorkingDir: import.meta.dirname,
	entryPoints: ['src/protectedReaderView.ts'], outfile: 'out/protectedReader.bundle.js',
	bundle: true, platform: 'browser', format: 'iife', target: 'es2022',
	plugins: [sharedShikiAssets(assets)],
	define: { READER_KATEX_CSS: JSON.stringify(katexCss) },
	minify: true, legalComments: 'linked', metafile: true,
});
export const shikiBuild = await esbuild.build({
	absWorkingDir: import.meta.dirname,
	entryPoints: Object.fromEntries(assets), outdir: 'out', outExtension: { '.js': '.mjs' },
	chunkNames: 'shiki/chunks/[name]-[hash]',
	bundle: true, platform: 'neutral', format: 'esm', splitting: true, target: 'es2022',
	minify: true, legalComments: 'linked', metafile: true,
});
// Share Shiki's binary between the extension and reader without embedding base64 in either bundle.
copyFileSync(fileURLToPath(import.meta.resolve('shiki/onig.wasm')), join(import.meta.dirname, 'out/onig.wasm'));
