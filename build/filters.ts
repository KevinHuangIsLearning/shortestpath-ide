/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'fs';
import { join } from 'path';

// These existing Compile Run files retain upstream indentation and notices
// (including the terminal's MIT notice). Newly authored files are not exempt.
const inheritedCompileRunFiles = [
	'compiler.ts',
	'debugger.ts',
	'extension.ts',
	'external-terminal.ts',
	'runner.ts',
	'terminal.ts',
	'test/common-utils.test.ts',
	'test/extension.test.ts',
	'test/shell-utils.test.ts',
	'utils/common-utils.ts',
	'utils/file-utils.ts',
	'utils/shell-utils.ts',
].map(file => `!extensions/danielpinto8zz6.c-cpp-compile-run/src/${file}`);

/**
 * Hygiene works by creating cascading subsets of all our files and
 * passing them through a sequence of checks. Here are the current subsets,
 * named according to the checks performed on them. Each subset contains
 * the following one, as described in mathematical notation:
 *
 * all ⊃ eol ⊇ indentation ⊃ copyright ⊃ typescript
 */

export const all = Object.freeze<string[]>([
	'*',
	'build/**/*',
	'extensions/**/*',
	'scripts/**/*',
	'src/**/*',
	'test/**/*',
	'!cli/**/*',
	'!out*/**',
	// Bundled third-party extensions are maintained upstream.
	'!extensions/aadityanarayan.code-snap/**',
	'!extensions/azemoh.one-monokai/**',
	'!extensions/danielpinto8zz6.c-cpp-compile-run/**',
	'!extensions/jeff-hykin.better-cpp-syntax/**',
	'!extensions/llvm-vs-code-extensions.vscode-clangd/**',
	'!extensions/mathematic.pdf/**',
	'!extensions/shortestpath.judger/**',
	'!extensions/usernamehw.errorlens/**',
	// Existing Judger webview files retain legacy formatting and are excluded from hygiene.
	'!extensions/shortestpath.judger/src/webview/frontend/CaseView.tsx',
	'!extensions/shortestpath.judger/src/webview/translations.ts',
	// Immutable OJBetter and library payloads retain upstream formatting and licenses.
	'!extensions/shortestpath.ojbetter/resources/vendor/**',
	// Unmodified Dark Reader detector sources retain upstream formatting and license.
	'!resources/vendor/darkreader/src/**',
	'!extensions/**/out*/**',
	'!extensions/**/*-out/**',
	'!test/**/out/**',
	'!**/node_modules/**',
	'!**/*.js.map',
	'!**/*.tsbuildinfo',
]);

export const unicodeFilter = Object.freeze<string[]>([
	'**',

	'!**/ThirdPartyNotices.txt',
	'!**/ThirdPartyNotices.cli.txt',
	'!**/THIRD_PARTY_NOTICES.txt',
	'!**/LICENSE.{txt,rtf}',
	'!LICENSES.chromium.html',
	'!**/LICENSE',

	'!**/*.{dll,exe,png,bmp,jpg,gif,scpt,cur,ttf,woff,eot,template,ico,icns,opus,wasm}',
	'!**/test/**',
	'!**/*.test.ts',
	'!**/*.{d.ts,json,md}',
	'!**/*.code-snippets',
	'!**/*.mp3',
	'!**/*.tiff',
	'!**/*.provisionprofile',

	'!build/win32/**',
	'!extensions/markdown-language-features/notebook-out/*.js',
	'!extensions/markdown-language-features/markdown-editor-out/*.js',
	'!extensions/markdown-math/notebook-out/**',
	'!extensions/mermaid-markdown-features/chat-webview-out/**',
	'!extensions/ipynb/notebook-out/**',
	'!extensions/notebook-renderers/renderer-out/**',
	'!extensions/php-language-features/src/features/phpGlobalFunctions.ts',
	'!extensions/terminal-suggest/src/completions/upstream/**',
	'!extensions/typescript-language-features/test-workspace/**',
	'!extensions/vscode-api-tests/testWorkspace/**',
	'!extensions/vscode-api-tests/testWorkspace2/**',
	'!extensions/**/dist/**',
	'!extensions/**/out/**',
	'!extensions/**/snippets/**',
	'!extensions/**/colorize-fixtures/**',
	'!extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',
	// Setup translation dictionaries intentionally contain localized strings.
	'!extensions/shortestpath.setup/src/localization.ts',
	'!extensions/shortestpath.setup/src/homepage.ts',
	'!extensions/shortestpath.setup/homepage/**',
	'!remote_configurations/homepage/**',
	'!extensions/shortestpath.setup/src/simpleSettings.ts',
	'!extensions/shortestpath.setup/src/extension.ts',
	'!extensions/shortestpath.setup/src/gettingStarted.ts',
	'!extensions/shortestpath.setup/src/systemFonts.ts',
	'!extensions/shortestpath.setup/src/cphMappings.ts',
	'!extensions/shortestpath.setup/src/cphSettings.ts',
	'!extensions/shortestpath.setup/src/toolchainDiagnostics.ts',
	'!extensions/shortestpath.setup/src/fishMode.ts',
	'!extensions/shortestpath.oj/**',
	// Judger translation dictionaries and inherited CPH messages contain localized text.
	'!extensions/shortestpath.judger/src/nativeTranslations.ts',
	'!extensions/shortestpath.judger/src/webview/translations.ts',
	'!extensions/shortestpath.judger/src/companion.ts',

	'!scripts/delete_legacy_release_binaries.py',

	// extensions/copilot has its own code style
	'!extensions/copilot/**',

	'!src/vs/base/browser/dompurify/**',
	'!src/vs/workbench/services/keybinding/browser/keyboardLayouts/**',
	'!src/vs/workbench/contrib/terminal/common/scripts/psreadline/**',

	// Files with licences
	'!src/vs/platform/endpoint/common/licenseAgreement.ts',
]);

export const indentationFilter = Object.freeze<string[]>([
	'**',
	...inheritedCompileRunFiles,

	// These files were inherited from CPH. Preserve their original style and notices;
	// newly authored Judger files remain subject to the normal checks.
	'!extensions/shortestpath.judger/src/companion.ts',
	'!extensions/shortestpath.judger/src/extension.ts',
	'!extensions/shortestpath.judger/src/preferences.ts',
	'!extensions/shortestpath.judger/src/parser.ts',
	'!extensions/shortestpath.judger/src/compiler.ts',
	'!extensions/shortestpath.judger/src/types.ts',
	'!extensions/shortestpath.judger/src/webview/JudgeView.ts',
	'!extensions/shortestpath.judger/src/webview/editorChange.ts',
	'!extensions/shortestpath.judger/src/webview/frontend/App.tsx',
	'!extensions/shortestpath.judger/src/webview/translations.ts',
	'!extensions/shortestpath.judger/webpack.frontend.config.js',

	// Contract generator output uses its own indentation; retain generated bytes.
	'!extensions/shortestpath.oj/src/generated/api-contract.ts',
	'!extensions/shortestpath.oj/src/generated/ide-bridge-contract.ts',

	// except specific files
	'!**/ThirdPartyNotices.txt',
	'!**/ThirdPartyNotices.cli.txt',
	'!**/THIRD_PARTY_NOTICES.txt',
	'!**/LICENSE.{txt,rtf}',
	'!LICENSES.chromium.html',
	'!**/LICENSE',
	'!**/*.mp3',
	'!src/vs/base/browser/dompurify/*',
	'!src/vs/base/common/lit-html/**',
	'!src/vs/base/common/signals-core/**',
	'!src/vs/base/common/marked/marked.js',
	'!src/vs/base/common/semver/semver.js',
	'!src/vs/base/node/terminateProcess.sh',
	'!src/vs/base/node/cpuUsage.sh',
	'!extensions/shortestpath.setup/src/simpleSettings.ts',
	'!extensions/shortestpath.setup/src/extension.ts',
	'!extensions/shortestpath.setup/src/gettingStarted.ts',
	'!src/vs/editor/common/languages/highlights/*.scm',
	'!src/vs/editor/common/languages/injections/*.scm',
	'!test/unit/assert.js',
	'!resources/linux/snap/electron-launch',
	'!build/ext.js',
	'!build/darwin/patch-dmg.py',
	'!scripts/delete_legacy_release_binaries.py',
	'!build/npm/gyp/patches/gyp_spectre_mitigation_support.patch',
	'!product.overrides.json',
	'!src/vs/platform/endpoint/common/licenseAgreement.ts',

	// except specific folders
	'!test/automation/out/**',
	'!test/monaco/out/**',
	'!test/smoke/out/**',
	'!extensions/terminal-suggest/src/shell/zshBuiltinsCache.ts',
	'!extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',
	'!extensions/terminal-suggest/src/completions/upstream/**',
	'!extensions/typescript-language-features/test-workspace/**',
	'!extensions/typescript-language-features/resources/walkthroughs/**',
	'!extensions/typescript-language-features/package-manager/node-maintainer/**',
	'!extensions/markdown-math/notebook-out/**',
	'!extensions/ipynb/notebook-out/**',
	'!extensions/vscode-api-tests/testWorkspace/**',
	'!extensions/vscode-api-tests/testWorkspace2/**',
	'!build/monaco/**',
	'!build/win32/**',
	'!build/checker/**',
	'!src/vs/workbench/contrib/terminal/common/scripts/psreadline/**',

	// except multiple specific files
	'!**/package.json',
	'!**/package-lock.json',

	// except multiple specific folders
	'!**/codicon/**',
	'!**/fixtures/**',
	'!**/lib/**',
	'!extensions/**/dist/**',
	'!extensions/**/out/**',
	'!extensions/**/snippets/**',
	'!extensions/**/syntaxes/**',
	'!extensions/**/themes/**',
	'!extensions/**/colorize-fixtures/**',

	// extensions/copilot has its own code style
	'!extensions/copilot/**',

	// except specific file types
	'!src/vs/*/**/*.d.ts',
	'!src/typings/**/*.d.ts',
	'!extensions/**/*.d.ts',
	'!**/*.{svg,exe,png,bmp,jpg,gif,scpt,bat,cmd,cur,ttf,woff,woff2,eot,md,ps1,psm1,template,yaml,yml,d.ts.recipe,ico,icns,plist,opus,admx,adml,wasm}',
	'!build/{lib,download,linux,darwin}/**/*.js',
	'!build/**/*.sh',
	'!build/azure-pipelines/**/*.js',
	'!build/azure-pipelines/**/*.config',
	'!build/npm/gyp/custom-headers/**',
	'!**/Dockerfile',
	'!**/Dockerfile.*',
	'!**/*.Dockerfile',
	'!**/*.dockerfile',
	'!**/*.tiff',

	// except for built files
	'!extensions/mermaid-markdown-features/chat-webview-out/*.js',
	'!extensions/mermaid-markdown-features/markdown-preview-out/*.js',
	'!extensions/mermaid-markdown-features/notebook-out/*.js',
	'!extensions/markdown-language-features/media/*.js',
	'!extensions/markdown-language-features/markdown-editor-out/*.js',
	'!extensions/markdown-language-features/notebook-out/*.js',
	'!extensions/markdown-math/notebook-out/*.js',
	'!extensions/ipynb/notebook-out/**',
	'!extensions/notebook-renderers/renderer-out/*.js',
	'!extensions/simple-browser/media/*.js',
]);

export const copyrightFilter = Object.freeze<string[]>([
	'**',
	...inheritedCompileRunFiles,
	// These inherited CPH files have no upstream copyright header.
	'!extensions/shortestpath.judger/src/extension.ts',
	'!extensions/shortestpath.judger/src/companion.ts',
	'!extensions/shortestpath.judger/src/webview/frontend/ImportCases.tsx',
	'!extensions/shortestpath.judger/src/webview/editorChange.ts',
	'!extensions/shortestpath.judger/src/preferences.ts',
	'!extensions/shortestpath.judger/src/types.ts',
	// Preserve the inherited compiler's absent notice and the original Judger runner notice.
	'!extensions/shortestpath.judger/src/compiler.ts',
	'!extensions/shortestpath.judger/src/nativeRunner.ts',
	'!extensions/shortestpath.judger/src/problemDocument.ts',
	'!**/*.desktop',
	'!**/*.json',
	'!**/*.jsonc',
	'!**/*.jsonl',
	'!**/*.html',
	'!**/*.template',
	'!**/*.md',
	'!**/*.bat',
	'!**/*.cmd',
	'!**/*.ico',
	'!**/*.png',
	// Binary files have no source header, including when indentation checks are skipped.
	'!**/*.{dll,exe,bmp,jpg,scpt,cur,ttf,woff,eot}',
	'!**/*.gif',
	'!**/*.opus',
	'!**/*.mp3',
	'!**/*.icns',
	'!**/*.xml',
	'!**/*.sh',
	'!**/*.zsh',
	'!**/*.fish',
	'!**/*.txt',
	'!**/*.xpm',
	'!**/*.opts',
	'!**/*.disabled',
	'!**/*.code-workspace',
	'!**/*.js.map',
	'!**/*.wasm',
	'!**/*.tiff',
	'!**/*.provisionprofile',

	// Assets, fixtures and generated output carry no source header.
	'!**/*.{svg,ps1,psm1,woff,woff2,ttf,tst,scm,jxs,yaml,yml,isl,toml,zip,plist,adml,admx,code-snippets,d.ts}',
	'!**/dist/**',
	'!**/fixtures/**',
	'!**/LICENSE',
	'!**/LICENSE.txt',
	'!**/THIRD_PARTY_NOTICES.txt',
	'!src/vs/base/browser/dompurify/**',
	'!src/vs/base/common/marked/**',
	'!src/vs/base/common/semver/**',
	'!extensions/shortestpath.oj/resources/katex/**',
	'!extensions/markdown-language-features/media/*.js',
	'!build/lib/typings/**',
	'!build/monaco/**',
	'!build/win32/**',

	'!build/**/*.init',
	'!build/darwin/patch-dmg.py',
	'!scripts/delete_legacy_release_binaries.py',
	'!build/linux/libcxx-fetcher.*',
	'!build/npm/gyp/custom-headers/**',
	'!resources/linux/snap/snapcraft.yaml',
	'!resources/win32/bin/code.js',
	'!resources/completions/**',
	'!extensions/configuration-editing/build/inline-allOf.ts',
	'!extensions/markdown-language-features/media/highlight.css',
	'!extensions/markdown-math/notebook-out/**',
	'!extensions/ipynb/notebook-out/**',
	'!extensions/simple-browser/media/codicon.css',
	'!extensions/terminal-suggest/src/completions/upstream/**',
	'!extensions/typescript-language-features/node-maintainer/**',
	'!extensions/html-language-features/server/src/modes/typescript/*',
	'!extensions/*/server/bin/*',
	'!src/vs/platform/agentHost/node/codex/protocol/generated/**',
	'!src/vs/workbench/contrib/terminal/common/scripts/psreadline/**',
	'!extensions/mermaid-markdown-features/chat-webview-out/**',
	'!extensions/mermaid-markdown-features/markdown-preview-out/**',
	'!extensions/mermaid-markdown-features/notebook-out/**',

	// vendored third-party libraries
	'!src/vs/base/common/lit-html/**',
	'!src/vs/base/common/signals-core/**',

	// extensions/copilot has its own code style
	'!extensions/copilot/**',
]);

export const tsFormattingFilter = Object.freeze<string[]>([
	'src/**/*.ts',
	'test/**/*.ts',
	'extensions/**/*.ts',
	...inheritedCompileRunFiles,
	// Preserve the formatting of these inherited CPH files.
	'!extensions/shortestpath.judger/src/extension.ts',
	'!extensions/shortestpath.judger/src/companion.ts',
	'!extensions/shortestpath.judger/src/webview/editorChange.ts',
	'!extensions/shortestpath.judger/src/compiler.ts',
	'!extensions/shortestpath.judger/src/companion.ts',
	'!extensions/shortestpath.judger/src/preferences.ts',
	'!extensions/shortestpath.judger/src/types.ts',
	// These files are emitted by the external contract generator.
	'!extensions/shortestpath.oj/src/generated/api-contract.ts',
	'!extensions/shortestpath.oj/src/generated/ide-bridge-contract.ts',
	'!src/vs/*/**/*.d.ts',
	'!src/typings/**/*.d.ts',
	'!extensions/**/*.d.ts',
	'!**/fixtures/**',
	'!**/typings/**',
	'!**/node_modules/**',
	'!extensions/**/colorize-fixtures/**',
	'!extensions/vscode-api-tests/testWorkspace/**',
	'!extensions/vscode-api-tests/testWorkspace2/**',
	'!extensions/**/*.test.ts',
	'!extensions/html-language-features/server/lib/jquery.d.ts',
	'!extensions/terminal-suggest/src/shell/zshBuiltinsCache.ts',
	'!extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',
	'!src/vs/platform/agentHost/node/codex/protocol/generated/**',

	// extensions/copilot has its own code style
	'!extensions/copilot/**',
]);

export const eslintFilter = Object.freeze<string[]>([
	'**/*.{js,cjs,mjs}',
	'**/*.{ts,tsx,mts,cts}',
	'.eslint-plugin-local/**/*.ts',
	'!src/vs/platform/agentHost/node/codex/protocol/generated/**',
	...readFileSync(join(import.meta.dirname, '..', '.eslint-ignore'))
		.toString()
		.split(/\r\n|\n/)
		.filter(line => line && !line.startsWith('#'))
		.map(line => line.startsWith('!') ? line.slice(1) : `!${line}`)
]);

export const stylelintFilter = Object.freeze<string[]>([
	'src/**/*.css',
	'extensions/**/*.css',
	// Generated bundles and bundled third-party extensions keep their own styles.
	'!extensions/**/dist/**',
	'!extensions/aadityanarayan.code-snap/**',
	'!extensions/azemoh.one-monokai/**',
	'!extensions/danielpinto8zz6.c-cpp-compile-run/**',
	'!extensions/jeff-hykin.better-cpp-syntax/**',
	'!extensions/llvm-vs-code-extensions.vscode-clangd/**',
	'!extensions/mathematic.pdf/**',
	'!extensions/shortestpath.judger/**',
	'!extensions/usernamehw.errorlens/**',
	'!extensions/**/node_modules/**',
	'!extensions/**/test/**',
	'!extensions/**/test-data/**',
	'!extensions/**/testData/**',
]);
