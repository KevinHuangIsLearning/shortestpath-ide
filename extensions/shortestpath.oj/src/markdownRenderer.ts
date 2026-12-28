/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import MarkdownIt from 'markdown-it';
import markdownItKatex from '@vscode/markdown-it-katex';
import type { HighlighterCore, ThemeRegistration } from 'shiki';
import { registerLatexDelimiterMath } from './markdownItLatexDelimiters';

export type RenderEnvironment = { baseUrl: string; highlighter?: Pick<HighlighterCore, 'codeToHtml'> };

const shortestPathOrigin = 'https://shortestpath.cn';

export function resolveProblemMarkdownUrl(value: string, baseUrl: string): string {
	try {
		const url = value.startsWith('/') && !value.startsWith('//')
			? new URL(value, shortestPathOrigin)
			: new URL(value, baseUrl);
		return url.protocol === 'https:' ? url.toString() : '#';
	} catch {
		return '#';
	}
}

function escapeAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeHtml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export type ProblemMarkdownRenderer = (markdown: string, baseUrl: string) => string;

export const markdownGrammars = {
	cpp: () => import('shiki/langs/cpp.mjs'),
	python: () => import('shiki/langs/python.mjs'),
	java: () => import('shiki/langs/java.mjs'),
	javascript: () => import('shiki/langs/javascript.mjs'),
	typescript: () => import('shiki/langs/typescript.mjs'),
	bash: () => import('shiki/langs/bash.mjs'),
	json: () => import('shiki/langs/json.mjs'),
};

export function loadMarkdownThemes() {
	return [import('shiki/themes/github-dark.mjs'), import('shiki/themes/github-light.mjs')];
}

export async function createProblemMarkdownRenderer(getTheme: () => string | ThemeRegistration, loadWasm: () => Promise<Uint8Array<ArrayBuffer>>): Promise<ProblemMarkdownRenderer> {
	// Import the same grammars and themes as before without the full registry of
	// unused languages. Grammar modules include their embedded dependencies.
	const { createHighlighterCore } = await import('shiki/core');
	const { createOnigurumaEngine } = await import('shiki/engine/oniguruma');
	const highlighter = await createHighlighterCore({
		themes: loadMarkdownThemes(),
		langs: Object.values(markdownGrammars).map(load => load()),
		engine: createOnigurumaEngine(loadWasm),
	});

	return createMarkdownRendererWithHighlighter(highlighter, getTheme);
}

export function createMarkdownRendererWithHighlighter(highlighter: Pick<HighlighterCore, 'codeToHtml'> | undefined, getTheme: () => string | ThemeRegistration): ProblemMarkdownRenderer {
	const markdown = createProblemMarkdownParser(getTheme);
	return (content, baseUrl) => markdown.render(content, { baseUrl, highlighter });
}

export function createProblemMarkdownParser(getTheme: () => string | ThemeRegistration): MarkdownIt {
	const markdown = new MarkdownIt({
		html: false,
		breaks: true,
		linkify: false,
	});

	markdown.renderer.rules.fence = (tokens, idx, _options, { highlighter }: RenderEnvironment) => {
		const token = tokens[idx];
		const lang = token.info.trim().split(/\s+/g)[0] || 'text';
		const code = token.content;
		if (!highlighter) { return `<pre data-reader-language="${escapeAttribute(lang)}"><code>${escapeHtml(code)}</code></pre>`; }
		try {
			return highlighter.codeToHtml(code, { lang, theme: getTheme() });
		} catch {
			return `<pre><code>${escapeHtml(code)}</code></pre>`;
		}
	};

	markdown.use(markdownItKatex, { throwOnError: false });
	registerLatexDelimiterMath(markdown);

	markdown.validateLink = (url: string): boolean => {
		try {
			const parsed = new URL(url, 'https://shortestpath.cn/');
			return parsed.protocol === 'https:';
		} catch {
			return false;
		}
	};

	const defaultLinkOpen = markdown.renderer.rules.link_open ?? markdown.renderer.renderToken.bind(markdown.renderer);
	markdown.renderer.rules.link_open = (tokens, index, options, env: RenderEnvironment, self) => {
		const token = tokens[index];
		const href = token.attrGet('href');
		token.attrSet('href', href ? resolveProblemMarkdownUrl(href, env.baseUrl) : '#');
		return defaultLinkOpen(tokens, index, options, env, self);
	};

	markdown.renderer.rules.image = (tokens, index, _options, env: RenderEnvironment) => {
		const token = tokens[index];
		const src = token.attrGet('src');
		return `<img src="${escapeAttribute(src ? resolveProblemMarkdownUrl(src, env.baseUrl) : '#')}" alt="${escapeAttribute(token.content)}">`;
	};

	return markdown;
}
