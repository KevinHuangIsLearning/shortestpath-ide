/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { builtInLanguagePacks, bundledMessagesFileName, localizeMessages } from '../../src/vs/base/node/languagePackMessages.ts';

export function computeNLSMetadataHash(nlsMetadataPath: string, commit: string | undefined): string {
	return createHash('sha256')
		.update(commit ?? '')
		.update('\0')
		.update(readFileSync(join(nlsMetadataPath, 'nls.keys.json')))
		.update('\0')
		.update(readFileSync(join(nlsMetadataPath, 'nls.messages.json')))
		.digest('hex');
}

/** Use the staged extensions: their JSON can differ from the source checkout. */
export function prepareBundledMessages(metadataPath: string, metadataHash: string, extensionsPath: string): { name: string; contents: Buffer }[] {
	const files = [];
	for (const { extensionFolder, languageId } of builtInLanguagePacks) {
		const root = join(extensionsPath, extensionFolder);
		const manifestPath = join(root, 'package.json');
		if (!existsSync(manifestPath)) {
			continue;
		}
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
		const localizations: { languageId: string; translations: { id: string; path: string }[] }[] = manifest.contributes?.localizations ?? [];
		const core = localizations.find(pack => pack.languageId.toLowerCase() === languageId)?.translations.find(entry => entry.id === 'vscode');
		if (!core) {
			continue;
		}
		const translations = readFileSync(join(root, core.path));
		const translationHash = createHash('sha256').update(translations).digest('hex');
		const messages = localizeMessages(
			readFileSync(join(metadataPath, 'nls.keys.json')),
			readFileSync(join(metadataPath, 'nls.messages.json')),
			translations
		);
		files.push({ name: bundledMessagesFileName(metadataHash, translationHash), contents: Buffer.from(messages) });
	}
	return files;
}
