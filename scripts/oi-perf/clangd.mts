/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { compileFunction } from 'node:vm';

const root = path.resolve(import.meta.dirname, '../../extensions/llvm-vs-code-extensions.vscode-clangd');
const entry = path.join(root, 'out/bundle.js');
const require = createRequire(entry);
const { buildSync } = require('esbuild');
// Isolate the extension's executable lookup from language client initialization.
// Use a known local executable for the access check. No process is launched.
const source = buildSync({
	absWorkingDir: root, entryPoints: ['src/install.ts'], bundle: true, platform: 'node',
	format: 'cjs', minify: true, keepNames: true, write: false,
	external: ['vscode', '@aws-sdk/client-s3', './installer'],
}).outputFiles[0].text;
const commands = new Map();
const vscode = {
	commands: { registerCommand: (id, fn) => commands.set(id, fn) },
	workspace: { getConfiguration: () => ({ get: key => ({ path: process.execPath, checkUpdates: false })[key] }) },
};
const dependencies = new Set();
function load(id) {
	dependencies.add(id);
	return id === 'vscode' ? vscode : require(id);
}
const mod = { exports: {} };
const start = performance.now();
compileFunction(source, ['module', 'exports', 'require'])(mod, mod.exports, load);
const executable = await mod.exports.activate([], root);
const ms = performance.now() - start;
assert.equal(executable, process.execPath);
assert.ok(commands.has('clangd.install') && commands.has('clangd.update'));
console.log(JSON.stringify({
	entryBytes: statSync(entry).size, lookupBytes: Buffer.byteLength(source),
	lookupMs: +ms.toFixed(2), dependencies: [...dependencies],
}, null, 2));
