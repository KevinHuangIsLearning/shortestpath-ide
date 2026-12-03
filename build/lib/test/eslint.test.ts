/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ESLint } from 'eslint';
import { suite, test } from 'node:test';
import { createLinter, getEslintFilePatterns, shouldErrorOnUnmatchedPattern } from '../../eslint.ts';
import { eslintFilter } from '../../filters.ts';

suite('eslint', () => {
	test('excludes generated files and bundled third-party extensions', async () => {
		const linter = createLinter([]);
		for (const file of [
			'extensions/mermaid-markdown-features/webview-out/index.js',
			'extensions/danielpinto8zz6.c-cpp-compile-run/src/extension.ts',
			'extensions/llvm-vs-code-extensions.vscode-clangd/src/extension.ts',
			'extensions/mathematic.pdf/src/extension.ts',
			'extensions/usernamehw.errorlens/src/extension.ts',
			'extensions/shortestpath.judger/src/extension.ts',
		]) {
			assert.equal(await linter.isPathIgnored(file), true, file);
		}
		assert.equal(await linter.isPathIgnored('extensions/shortestpath.setup/src/extension.ts'), false);
	});

	test('type-aware extension linting works with the retained extension projects', async () => {
		const linter = new ESLint();
		const files = [
			'extensions/mermaid-markdown-features/src/chatOutputRenderer.ts',
			'extensions/mermaid-markdown-features/src/editorManager.ts',
		];
		const results = await linter.lintFiles(files);
		assert.equal(results.length, files.length);
		assert.deepStrictEqual(results.flatMap(result => result.messages.filter(message => message.fatal)), []);
		for (const file of files) {
			const config = await linter.calculateConfigForFile(file);
			assert.equal(config.rules['@typescript-eslint/prefer-optional-chain'][0], 1);
		}
	});

	test('enforces source attribution for authored and upstream files', async () => {
		const linter = new ESLint();
		const header = (owner: string, license: string) => `/*---------------------------------------------------------------------------------------------
 *  Copyright (c) ${owner}
 *  Licensed under the ${license}
 *--------------------------------------------------------------------------------------------*/
`;
		const authored = header('2026 ShortestPath IDE contributors.', 'GPL-3.0-or-later license. See LICENSE in the project root for license information.');
		const upstream = header('Microsoft Corporation. All rights reserved.', 'MIT License. See License.txt in the project root for license information.');
		const cases = [
			['extensions/shortestpath.setup/resources/windows.js', authored, upstream],
			['src/vs/base/node/portablePaths.ts', authored, upstream],
			['src/vs/base/common/arrays.ts', upstream, authored],
		];
		const results = [];
		for (const [filePath, accepted, rejected] of cases) {
			const valid = (await linter.lintText(accepted, { filePath }))[0];
			const invalid = (await linter.lintText(rejected, { filePath }))[0];
			results.push([valid.messages.filter(message => message.ruleId === 'header/header').length, invalid.messages.filter(message => message.ruleId === 'header/header').length]);
		}
		assert.deepStrictEqual(results, [[0, 1], [0, 1], [0, 1]]);
	});

	test('uses the full filter when no positional arguments are provided', () => {
		assert.deepStrictEqual(getEslintFilePatterns([]), Array.from(eslintFilter));
	});

	test('uses positional arguments without the full filter', () => {
		const files = ['src/vs/base/common/arrays.ts', 'src/vs/base/common/async.ts'];

		assert.deepStrictEqual(getEslintFilePatterns(files), files);
	});

	test('errors on unmatched positional arguments only', () => {
		assert.deepStrictEqual([
			shouldErrorOnUnmatchedPattern([]),
			shouldErrorOnUnmatchedPattern(['src/vs/base/common/arrays.ts']),
		], [false, true]);
	});
});
