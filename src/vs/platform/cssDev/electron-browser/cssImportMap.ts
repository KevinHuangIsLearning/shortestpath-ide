/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *---------------------------------------------------------------------------------------------
 *  Modifications Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* eslint-disable no-restricted-globals */

// Runs before the workbench imports, so this module must not import workbench services.
export function setupCSSImportMaps(cssModules: readonly string[] | undefined, baseUrl: URL): void {
	if (globalThis._VSCODE_DISABLE_CSS_IMPORT_MAP || !cssModules?.length) {
		return;
	}

	performance.mark('code/willAddCssLoader');
	globalThis._VSCODE_CSS_LOAD = function (url) {
		const link = document.createElement('link');
		link.setAttribute('rel', 'stylesheet');
		link.setAttribute('type', 'text/css');
		link.setAttribute('href', url);
		window.document.head.appendChild(link);
	};

	// Module identity includes the URL fragment. A single Blob can therefore
	// run once per distinct stylesheet, in normal ES module evaluation order.
	const source = 'globalThis._VSCODE_CSS_LOAD(new URL(import.meta.url).hash.slice(1));';
	const loader = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
	const imports: Record<string, string> = {};
	for (const cssModule of cssModules) {
		const cssUrl = new URL(cssModule, baseUrl).href;
		imports[cssUrl] = `${loader}#${cssUrl}`;
	}

	const ttp = window.trustedTypes?.createPolicy('vscode-bootstrapImportMap', { createScript(value) { return value; }, });
	const importMapSrc = JSON.stringify({ imports });
	const importMapScript = document.createElement('script');
	importMapScript.type = 'importmap';
	importMapScript.setAttribute('nonce', '0c6a828f1297');
	// @ts-expect-error TrustedScript is accepted by the browser.
	importMapScript.textContent = ttp?.createScript(importMapSrc) ?? importMapSrc;
	window.document.head.appendChild(importMapScript);
	performance.mark('code/didAddCssLoader');
}
