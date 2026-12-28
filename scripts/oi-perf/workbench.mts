/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from 'node:module';
import path from 'node:path';
import { desktopWorkbenchChunks } from '../../build/lib/esbuild.ts';
import { bundleAssetLoaders, desktopWorkbenchEntryPoint, desktopWorkbenchPlugin, getBundleOptions } from '../../build/next/bundle.ts';

const root = path.resolve(import.meta.dirname, '../..');
const { build }: typeof import('../../build/node_modules/esbuild/lib/main.js') = createRequire(path.join(root, 'build/package.json'))('esbuild');
const entry = `src/${desktopWorkbenchEntryPoint}.ts`;
const { metafile: { outputs, inputs: sources } } = await build({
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
const startup = new Set<string>();
const inputs = new Set<string>();
let bytes = 0;
function visit(file: string) {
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

// Estimate the code reachable only through each candidate. Traverse source imports
// even through tree-shaken barrels, but charge only bytes emitted in startup JS.
function rankBranches(pattern: RegExp) {
	const sizes = new Map<string, number>();
	for (const file of startup) {
		for (const [source, { bytesInOutput }] of Object.entries(outputs[file].inputs)) {
			sizes.set(source, (sizes.get(source) ?? 0) + bytesInOutput);
		}
	}
	const graph = new Map<string, string[]>();
	for (const [source, metadata] of Object.entries(sources)) {
		graph.set(source, metadata.imports.filter(item => !item.external && item.kind !== 'dynamic-import').map(item => item.path));
	}
	function reachableBytes(skip?: string) {
		const seen = new Set([entry]);
		let total = 0;
		for (const source of seen) {
			total += sizes.get(source) ?? 0;
			for (const dependency of graph.get(source) ?? []) {
				if (dependency !== skip) { seen.add(dependency); }
			}
		}
		return total;
	}
	const total = reachableBytes();
	return [...sizes.keys()].filter(source => source !== entry && pattern.test(source))
		.map(source => ({ source, ownBytes: sizes.get(source), exclusiveBytes: total - reachableBytes(source) }))
		.sort((a, b) => b.exclusiveBytes - a.exclusiveBytes);
}

const pattern = process.argv.find(arg => arg.startsWith('--branches='));
const branches = pattern ? rankBranches(new RegExp(pattern.slice('--branches='.length))) : undefined;
console.log(JSON.stringify({ bytes, chunks: startup.size, inputs: inputs.size, deferred, branches }, null, 2));
