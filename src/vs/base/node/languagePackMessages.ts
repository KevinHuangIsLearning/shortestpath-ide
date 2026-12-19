/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';

// Keep this module independent of the workbench. The desktop packager uses
// the same lookup and fallback rules as a client rebuilding a missing cache.
export const builtInLanguagePacks = [
	{ extensionFolder: 'MS-CEINTL.vscode-language-pack-zh-hans', extensionId: 'ms-ceintl.vscode-language-pack-zh-hans', languageId: 'zh-cn' },
] as const;

export function bundledMessagesFileName(metadataHash: string, translationHash: string): string {
	const id = createHash('sha256').update(metadataHash).update('\0').update(translationHash).digest('hex');
	return `nls.messages.${id}.json`;
}

export function localizeMessages(keys: Buffer, defaults: Buffer, translations: Buffer): string {
	const modules: [string, string[]][] = JSON.parse(keys.toString('utf8'));
	const fallback: string[] = JSON.parse(defaults.toString('utf8'));
	const { contents }: { contents: Record<string, Record<string, string>> } = JSON.parse(translations.toString('utf8'));
	const messages: string[] = [];
	for (const [moduleId, moduleKeys] of modules) {
		const localized = contents[moduleId];
		for (const key of moduleKeys) {
			messages.push(localized?.[key] || fallback[messages.length]);
		}
	}
	return JSON.stringify(messages);
}
