/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import type { ThemeRegistration } from 'shiki';
import { createProblemMarkdownParser, loadMarkdownThemes, markdownGrammars as grammars, type RenderEnvironment } from './markdownRenderer';

// Include the embedded languages that were available with the eager C++ grammar.
const aliases: Record<string, keyof typeof grammars | undefined> = {
	cpp: 'cpp', 'c++': 'cpp', c: 'cpp', 'cpp-macro': 'cpp', glsl: 'cpp', sql: 'cpp', regexp: 'cpp', regex: 'cpp',
	python: 'python', py: 'python', java: 'java',
	javascript: 'javascript', js: 'javascript', cjs: 'javascript', mjs: 'javascript',
	typescript: 'typescript', ts: 'typescript', cts: 'typescript', mts: 'typescript',
	shellscript: 'bash', bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', json: 'json',
};

/** Prepare only the grammars present in this surface, sharing them across later paints. */
export function createProtectedMarkdownRenderer(getTheme: () => string | ThemeRegistration, loadWasm: () => Promise<ArrayBuffer | Uint8Array<ArrayBuffer>>) {
	const parser = createProblemMarkdownParser(getTheme);
	let highlighter: ReturnType<typeof createHighlighterCore> | undefined;
	const getHighlighter = () => highlighter ??= createHighlighterCore({
		themes: loadMarkdownThemes(),
		langs: [],
		// Keep the JS engine available in webviews that cannot load local WASM.
		engine: createOnigurumaEngine(loadWasm).catch(() => createJavaScriptRegexEngine()),
	});
	const loading = new Map<keyof typeof grammars, Promise<void>>();
	const loadLanguages = async (languages: string[]) => {
		const core = getHighlighter();
		await Promise.all(languages.map(language => {
			const grammar = Object.hasOwn(aliases, language) ? aliases[language] : undefined;
			if (!grammar) { return; }
			let pending = loading.get(grammar);
			if (!pending) {
				pending = Promise.all([core, grammars[grammar]()]).then(([value, module]) => value.loadLanguage(module));
				loading.set(grammar, pending);
			}
			return pending;
		}));
		return core;
	};
	const render = async (markdown: string, baseUrl: string) => {
		const env: RenderEnvironment = { baseUrl };
		const tokens = parser.parse(markdown, env);
		const languages = tokens.filter(token => token.type === 'fence').map(token => token.info.trim().split(/\s+/g)[0]);
		if (languages.length) { env.highlighter = await loadLanguages(languages); }
		return parser.renderer.render(tokens, parser.options, env);
	};
	render.highlight = async (code: string, language: string) => {
		if (!Object.hasOwn(aliases, language)) { return undefined; }
		const core = await loadLanguages([language]);
		return core.codeToHtml(code, { lang: language, theme: getTheme() });
	};
	render.dispose = () => { void highlighter?.then(value => value.dispose()); };
	return render;
}
