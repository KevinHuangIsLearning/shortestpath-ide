/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const extension = path.resolve(__dirname, '../../extensions/jeff-hykin.better-cpp-syntax');
const grammars = require(path.join(extension, 'package.json')).contributes.grammars;
const files = new Map(grammars.map(grammar => [grammar.scopeName, path.join(extension, grammar.path)]));
const lines = Array.from({ length: 1000 }, (_, index) => [
	'// \u7b2c ' + index + ' \u4e2a\u8282\u70b9',
	'template<class T> T add' + index + '(T x, T y) {',
	'    return (x + y) % 1000000007;',
	'}',
]).flat();

async function measure(wasm) {
	const start = performance.now();
	let textMate;
	let onig;
	if (wasm) {
		const data = fs.readFileSync(path.resolve(__dirname, '../../node_modules/vscode-textmate/release/wasm/vscode-textmate.wasm'));
		textMate = await require('vscode-textmate/wasm').loadWASM({ data });
	} else {
		textMate = require('vscode-textmate');
		onig = require('vscode-oniguruma');
		await onig.loadWASM(fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')));
	}
	const registry = new textMate.Registry({
		onigLib: Promise.resolve(onig),
		async loadGrammar(scope) {
			const file = files.get(scope);
			if (!file) { return null; }
			const data = fs.readFileSync(file, 'utf8');
			if (wasm) { JSON.parse(data); } // Match the workbench's validation before registering the grammar.
			return textMate.parseRawGrammar(data, file);
		},
	});
	try {
		const grammar = await registry.loadGrammar('source.cpp');
		const ready = performance.now();
		let state = textMate.INITIAL;
		const parts = [];
		for (const line of lines) {
			const result = grammar.tokenizeLine2(line, state);
			state = result.ruleStack;
			parts.push(result.tokens);
		}
		return {
			wasm, loadMs: ready - start, tokenizeMs: performance.now() - ready,
			hash: createHash('sha256').update(JSON.stringify(parts)).digest('hex'),
		};
	} finally {
		registry.dispose();
	}
}

async function main() {
	const js = await measure(false);
	const wasm = await measure(true);
	console.log(JSON.stringify({ lines: lines.length, js, wasm }, null, 2));
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
