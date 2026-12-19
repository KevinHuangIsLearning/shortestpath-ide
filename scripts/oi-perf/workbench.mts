/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from 'node:module';
import path from 'node:path';
import { desktopWorkbenchChunks } from '../../build/lib/esbuild.ts';
import { bundleAssetLoaders, desktopWorkbenchEntryPoint, desktopWorkbenchPlugin, getBundleOptions } from '../../build/next/bundle.ts';

const root = path.resolve(import.meta.dirname, '../..');
const { build } = createRequire(path.join(root, 'build/package.json'))('esbuild');
const entry = `src/${desktopWorkbenchEntryPoint}.ts`;
const { metafile: { outputs } } = await build({
	...getBundleOptions(true, 'neutral'),
	absWorkingDir: root,
	entryPoints: [{ in: entry, out: desktopWorkbenchEntryPoint }],
	chunkNames: `${desktopWorkbenchChunks}/[name]-[hash]`,
	loader: bundleAssetLoaders,
	outdir: 'out',
	sourcemap: false,
	metafile: true,
	splitting: true,
	plugins: [desktopWorkbenchPlugin(root)],
});

// Count shared chunks once even if multiple static paths lead to them.
const startup = new Set();
const inputs = new Set();
let bytes = 0;
function visit(file) {
	if (startup.has(file)) { return; }
	startup.add(file);
	const output = outputs[file];
	bytes += output.bytes;
	for (const source of Object.keys(output.inputs)) { inputs.add(source); }
	for (const dependency of output.imports) {
		if (!dependency.external && dependency.kind === 'import-statement' && dependency.path.endsWith('.js')) {
			visit(dependency.path);
		}
	}
}
const main = Object.keys(outputs).find(file => outputs[file].entryPoint === entry && file.endsWith('.js'));
if (!main) { throw new Error('Desktop workbench entry not found'); }
visit(main);
const deferred = Object.values(outputs).filter(output => output.entryPoint && !inputs.has(output.entryPoint))
	.map(output => output.entryPoint.replace(/^desktop-lazy:/, '')).sort();
console.log(JSON.stringify({ bytes, chunks: startup.size, inputs: inputs.size, deferred }, null, 2));
