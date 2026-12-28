/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Plugin } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Both out/protectedReader.bundle.js and dist/markdownRenderer.js can import
// these ESM data files without changing the entry scripts' execution order.
export function sharedShikiAssets(entries?: Map<string, string>): Plugin {
	return {
		name: 'shared-shiki-assets',
		setup(build) {
			build.onResolve({ filter: /^shiki\/(langs|themes)\/[^/]+\.mjs$/ }, args => {
				if (args.kind !== 'dynamic-import') { return; }
				entries?.set(args.path.slice(0, -4), fileURLToPath(import.meta.resolve(args.path)));
				return { path: '../out/' + args.path, external: true };
			});
		},
	};
}
