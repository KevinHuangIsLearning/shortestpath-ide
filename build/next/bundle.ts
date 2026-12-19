/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as esbuild from 'esbuild';
import { readFile } from 'fs/promises';
import * as path from 'path';
import { SourceMapConsumer } from 'source-map';
import * as ts from 'typescript';

export const desktopWorkbenchEntryPoint = 'vs/workbench/workbench.desktop.main';
export const bundleAssetLoaders = { '.ttf': 'file', '.svg': 'file', '.png': 'file', '.sh': 'file' } satisfies Record<string, esbuild.Loader>;

/**
 * A lazy desktop editor always runs inside an already loaded workbench. Express
 * that dependency to esbuild so the startup modules share chunks instead of
 * being partitioned by every combination of lazy editors that imports them.
 * Keep the real modules in the file namespace so NLS and source maps still apply.
 */
export function desktopWorkbenchPlugin(root: string): esbuild.Plugin {
	const namespace = 'desktop-lazy';
	return {
		name: 'desktop-workbench',
		async setup(build) {
			await splitWorkbenchStartup(build, root);
			build.onResolve({ filter: /^\.\.?\/.*\.js$/, namespace: 'file' }, async args => {
				if (args.kind !== 'dynamic-import') {
					return undefined;
				}
				const target = await build.resolve(args.path, { kind: 'import-statement', resolveDir: args.resolveDir });
				const relative = path.relative(root, target.path).replaceAll('\\', '/');
				if (target.external || !relative.startsWith('src/vs/') || !relative.endsWith('.ts')) {
					return undefined;
				}
				return { path: relative, namespace };
			});
			build.onLoad({ filter: /.*/, namespace }, async args => {
				// Star re-exports exclude default exports. Forward them explicitly.
				const source = await readFile(path.join(root, args.path), 'utf8');
				const file = ts.createSourceFile(args.path, source, ts.ScriptTarget.Latest);
				const hasDefault = file.statements.some(statement => {
					if (ts.isExportDeclaration(statement) && statement.exportClause) {
						const clause = statement.exportClause;
						return ts.isNamedExports(clause) ? clause.elements.some(e => e.name.text === 'default') : clause.name.text === 'default';
					}
					return ts.isExportAssignment(statement) || (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword));
				});
				const target = JSON.stringify(`./${args.path}`);
				return {
					resolveDir: root,
					contents: `import "./src/${desktopWorkbenchEntryPoint}.ts"; export * from ${target};` +
						(hasDefault ? `export { default } from ${target};` : ''),
				};
			});
		},
	};
}

// A single huge module serializes compilation. Give esbuild overlapping prefixes
// of the existing side-effect imports to split at, without changing the order
// of registration in workbench.common.main or introducing runtime loaders.
async function splitWorkbenchStartup(build: esbuild.PluginBuild, root: string): Promise<void> {
	const entries = build.initialOptions.entryPoints;
	if (!Array.isArray(entries)) {
		throw new Error('Expected a desktop workbench entry point array');
	}
	const resolveDir = path.join(root, 'src/vs/workbench');
	const common = path.join(resolveDir, 'workbench.common.main.ts');
	const file = ts.createSourceFile(common, await readFile(common, 'utf8'), ts.ScriptTarget.Latest);
	const imports = file.statements.filter(ts.isImportDeclaration).filter(node => !node.importClause);
	const namespace = 'workbench-split';
	// Keep the editor and extension API roots separate. Batch the smaller
	// service and contribution imports to bound the number of disk requests.
	for (let i = 1; i < imports.length; i++) {
		if (i <= 2 || i % 32 === 0) {
			entries.push({ in: `${namespace}:${i}`, out: `${namespace}/${i}` });
		}
	}
	build.onResolve({ filter: /^workbench-split:/ }, args => ({ path: args.path.slice(namespace.length + 1), namespace }));
	build.onLoad({ filter: /.*/, namespace }, args => ({
		contents: imports.slice(0, Number(args.path)).map(node => node.getText(file)).join('\n'),
		resolveDir,
	}));
	// Only the shared chunks are used. The synthetic entry files and their
	// duplicate stylesheets and maps never need to ship.
	build.onEnd(result => {
		const dir = path.resolve(root, build.initialOptions.outdir!, namespace) + path.sep;
		result.outputFiles = result.outputFiles?.filter(file => !file.path.startsWith(dir));
		if (result.metafile) {
			for (const name of Object.keys(result.metafile.outputs)) {
				if (path.resolve(root, name).startsWith(dir)) {
					delete result.metafile.outputs[name];
				}
			}
		}
	});
}

const fileHeader = `/*!--------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/`;

export function getBundleOptions(minify: boolean, platform: 'neutral' | 'node'): esbuild.BuildOptions {
	return {
		bundle: true,
		format: 'esm',
		platform,
		target: ['es2024'],
		packages: 'external',
		sourcemap: 'linked',
		sourcesContent: true,
		minify,
		treeShaking: true,
		// esbuild emits and scopes the helpers needed by each input. Keep executable
		// code out of banners, which esbuild cannot tree-shake, minify, or rename.
		banner: { js: fileHeader, css: fileHeader },
		write: false,
		logLevel: 'warning',
		logOverride: {
			'unsupported-require-call': 'silent',
		},
		tsconfigRaw: JSON.stringify({
			compilerOptions: {
				experimentalDecorators: true,
				useDefineForClassFields: false
			}
		}),
	};
}

/** Blink widens and rehashes the decoded startup script when it encounters a character above U+00FF. */
export function assertOneByteStartupBundle(file: string, code: string, readSourceMap: () => string): void {
	const match = /[\u0100-\u{10FFFF}]/u.exec(code);
	if (!match) {
		return;
	}

	const lines = code.slice(0, match.index).split('\n');
	const line = lines.length;
	const column = lines[line - 1].length;
	const generated = `${path.relative(process.cwd(), file)}:${line}:${column + 1}`;
	const original = new SourceMapConsumer(JSON.parse(readSourceMap())).originalPositionFor({ line, column });
	const location = original.source
		? `${path.relative(process.cwd(), path.resolve(path.dirname(file), original.source))}:${original.line}:${original.column + 1} (${generated})`
		: generated;
	const point = match[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
	throw new Error(`${location}: U+${point} widens the desktop workbench startup bundle. Use a Unicode escape in a regex literal or keep retained comments within Latin-1.`);
}
