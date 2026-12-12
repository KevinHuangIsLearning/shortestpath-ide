/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import { installBundledCppSnippets } from './bundledSnippets';

export type CppStandard = 'c++11' | 'c++14' | 'c++17' | 'c++20' | 'c++23';

export type ThemeOption = {
	id: string;
	label: string;
};

export function getThemeOptions(currentTheme: string, extensions: typeof vscode.extensions.all): ThemeOption[] {
	const themes = new Map<string, string>([[currentTheme, currentTheme]]);
	for (const extension of extensions) {
		const contributedThemes = extension.packageJSON?.contributes?.themes;
		if (!Array.isArray(contributedThemes)) {
			continue;
		}
		for (const theme of contributedThemes) {
			if (typeof theme?.id === 'string') {
				themes.set(theme.id, typeof theme.label === 'string' ? theme.label : theme.id);
			}
		}
	}
	return [...themes].map(([id, label]) => ({ id, label })).sort((left, right) => left.label.localeCompare(right.label));
}

export function findCppStandard(flags: string): CppStandard {
	const match = /-std=(?:gnu\+\+|c\+\+)(11|14|17|20|23)\b/.exec(flags);
	return match ? `c++${match[1]}` as CppStandard : 'c++23';
}

export async function getSnippetsFile(api: Pick<typeof vscode, 'commands' | 'Uri'>, language: string): Promise<vscode.Uri> {
	const snippetsHome = await api.commands.executeCommand<string>('_shortestpath.snippetsHome');
	if (!snippetsHome) { throw new Error('Current profile snippets directory is unavailable'); }
	return api.Uri.joinPath(api.Uri.parse(snippetsHome), `${language}.json`);
}

export async function initializeCppSnippets(api: Pick<typeof vscode, 'commands' | 'Uri'>, context: vscode.ExtensionContext): Promise<void> {
	await installBundledCppSnippets((await getSnippetsFile(api, 'cpp')).fsPath, context.extensionPath);
}
