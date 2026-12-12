/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from '../common/path.js';
import { promises } from 'fs';
import { createHash } from 'crypto';
import { mark } from '../common/performance.js';
import { ILanguagePack, ILanguagePacks, INLSConfiguration } from '../../nls.js';
import { Promises } from './pfs.js';

export interface IResolveNLSConfigurationContext {

	/**
	 * Location where `nls.messages.json` and `nls.keys.json` are stored.
	 */
	readonly nlsMetadataPath: string;

	/**
	 * Precomputed identity of the commit and NLS tables, supplied by packaged products.
	 */
	readonly nlsMetadataHash?: string;

	/** Built-in extensions to consult before the first language pack index is created. */
	readonly builtInExtensionsPath?: string;

	/**
	 * Path to the user data directory. Used as a cache for
	 * language packs converted to the format we need.
	 */
	readonly userDataPath: string;

	/**
	 * Commit of the running application. Can be `undefined`
	 * when not built.
	 */
	readonly commit: string | undefined;

	/**
	 * Locale as defined in `argv.json` or `app.getLocale()`.
	 */
	readonly userLocale: string;

	/**
	 * Locale as defined by the OS (e.g. `app.getPreferredSystemLanguages()`).
	 */
	readonly osLocale: string;
}

export async function resolveNLSConfiguration({ userLocale, osLocale, userDataPath, commit, nlsMetadataPath, nlsMetadataHash, builtInExtensionsPath }: IResolveNLSConfigurationContext): Promise<INLSConfiguration> {
	mark('code/willGenerateNls');

	if (
		userLocale === 'pseudo' ||
		userLocale.startsWith('en') ||
		!userDataPath
	) {
		return defaultNLSConfiguration(userLocale, osLocale, nlsMetadataPath);
	}

	try {
		const bundledTranslations = new Map<string, Buffer>();
		let languagePacks = await getLanguagePackConfigurations(userDataPath, nlsMetadataPath, userLocale, bundledTranslations);
		if (builtInExtensionsPath && !resolveLanguagePackLanguage(languagePacks, userLocale)) {
			languagePacks = { ...await getBuiltInLanguagePackConfigurations(builtInExtensionsPath), ...languagePacks };
		}

		const resolvedLanguage = resolveLanguagePackLanguage(languagePacks, userLocale);
		if (!resolvedLanguage) {
			return defaultNLSConfiguration(userLocale, osLocale, nlsMetadataPath);
		}

		const languagePack = languagePacks[resolvedLanguage];
		const mainLanguagePackPath = languagePack?.translations?.['vscode'];
		if (
			!languagePack ||
			typeof languagePack.hash !== 'string' ||
			!languagePack.translations ||
			typeof mainLanguagePackPath !== 'string' ||
			(!bundledTranslations.has(mainLanguagePackPath) && !(await Promises.exists(mainLanguagePackPath)))
		) {
			return defaultNLSConfiguration(userLocale, osLocale, nlsMetadataPath);
		}

		const languagePackId = `${languagePack.hash}.${resolvedLanguage}`;
		const keysPath = join(nlsMetadataPath, 'nls.keys.json');
		const messagesPath = join(nlsMetadataPath, 'nls.messages.json');
		let cacheIdentity = nlsMetadataHash ?? commit;
		let metadata: [Buffer, Buffer] | undefined;
		// Development indices change between builds without a product commit.
		if (cacheIdentity === undefined) {
			metadata = await Promise.all([promises.readFile(keysPath), promises.readFile(messagesPath)]);
			cacheIdentity = `dev-${createHash('sha256').update(metadata[0]).update(metadata[1]).digest('hex')}`;
		}
		const globalLanguagePackCachePath = join(userDataPath, 'clp', languagePackId);
		const commitLanguagePackCachePath = join(globalLanguagePackCachePath, cacheIdentity);
		const languagePackMessagesFile = join(commitLanguagePackCachePath, 'nls.messages.json');
		const translationsConfigFile = join(globalLanguagePackCachePath, 'tcf.json');
		const languagePackCorruptMarkerFile = join(globalLanguagePackCachePath, 'corrupted.info');

		const [cacheCorrupted, cachedMessagesExist] = await Promise.all([
			Promises.exists(languagePackCorruptMarkerFile),
			Promises.exists(languagePackMessagesFile),
		]);
		if (cacheCorrupted) {
			await promises.rm(globalLanguagePackCachePath, { recursive: true, force: true, maxRetries: 3 }); // delete corrupted cache folder
		}

		const result: INLSConfiguration = {
			userLocale,
			osLocale,
			resolvedLanguage,
			defaultMessagesFile: join(nlsMetadataPath, 'nls.messages.json'),
			languagePack: {
				translationsConfigFile,
				messagesFile: languagePackMessagesFile,
				corruptMarkerFile: languagePackCorruptMarkerFile
			},

			// NLS: below properties are a relic from old times only used by vscode-nls and deprecated
			locale: userLocale,
			availableLanguages: { '*': resolvedLanguage },
			_languagePackId: languagePackId,
			_languagePackSupport: true,
			_translationsConfigFile: translationsConfigFile,
			_cacheRoot: globalLanguagePackCachePath,
			_resolvedLanguagePackCoreLocation: commitLanguagePackCachePath,
			_corruptedFile: languagePackCorruptMarkerFile
		};

		if (cacheCorrupted ? await Promises.exists(languagePackMessagesFile) : cachedMessagesExist) {
			touch(commitLanguagePackCachePath).catch(() => { }); // We don't wait for this. No big harm if we can't touch
			mark('code/didGenerateNls');
			return result;
		}

		const [
			nlsDefaultKeys,
			nlsDefaultMessages,
			nlsPackdata
		]:
			[Array<[string, string[]]>, string[], { contents: Record<string, Record<string, string>> }]
			//      ^moduleId ^nlsKeys                               ^moduleId      ^nlsKey ^nlsValue
			= await Promise.all([
				Promise.resolve(metadata?.[0] ?? promises.readFile(keysPath)).then(content => JSON.parse(content.toString('utf8'))),
				Promise.resolve(metadata?.[1] ?? promises.readFile(messagesPath)).then(content => JSON.parse(content.toString('utf8'))),
				Promise.resolve(bundledTranslations.get(mainLanguagePackPath) ?? promises.readFile(mainLanguagePackPath)).then(content => JSON.parse(content.toString('utf8'))),
			]);

		const nlsResult: string[] = [];

		// We expect NLS messages to be in a flat array in sorted order as they
		// where produced during build time. We use `nls.keys.json` to know the
		// right order and then lookup the related message from the translation.
		// If a translation does not exist, we fallback to the default message.

		let nlsIndex = 0;
		for (const [moduleId, nlsKeys] of nlsDefaultKeys) {
			const moduleTranslations = nlsPackdata.contents[moduleId];
			for (const nlsKey of nlsKeys) {
				nlsResult.push(moduleTranslations?.[nlsKey] || nlsDefaultMessages[nlsIndex]);
				nlsIndex++;
			}
		}

		await promises.mkdir(commitLanguagePackCachePath, { recursive: true });

		await Promise.all([
			promises.writeFile(languagePackMessagesFile, JSON.stringify(nlsResult), 'utf-8'),
			promises.writeFile(translationsConfigFile, JSON.stringify(languagePack.translations), 'utf-8')
		]);

		mark('code/didGenerateNls');

		return result;
	} catch (error) {
		console.error('Generating translation files failed.', error);
	}

	return defaultNLSConfiguration(userLocale, osLocale, nlsMetadataPath);
}

/** Read bundled language packs without requiring extension management to have started. */
async function getBuiltInLanguagePackConfigurations(extensionsPath: string): Promise<ILanguagePacks> {
	const languagePacks: ILanguagePacks = {};
	let entries;
	try {
		entries = await promises.readdir(extensionsPath, { withFileTypes: true });
	} catch {
		return languagePacks;
	}

	await Promise.all(entries.filter(entry => entry.isDirectory()).map(async entry => {
		try {
			const extensionPath = join(extensionsPath, entry.name);
			const manifestContent = await promises.readFile(join(extensionPath, 'package.json'), 'utf8');
			const manifest: {
				publisher: string; name: string; version: string;
				contributes?: { localizations?: { languageId: string; languageName?: string; localizedLanguageName?: string; translations: { id: string; path: string }[] }[] };
			} = JSON.parse(manifestContent);
			for (const localization of manifest.contributes?.localizations ?? []) {
				const translations: Record<string, string> = {};
				for (const translation of localization.translations) {
					translations[translation.id] = join(extensionPath, translation.path);
				}
				if (!translations['vscode']) {
					continue;
				}
				const coreTranslations = await promises.readFile(translations['vscode']);
				languagePacks[localization.languageId] = {
					hash: createHash('sha256').update(manifestContent).update(coreTranslations).digest('hex'),
					label: localization.localizedLanguageName ?? localization.languageName,
					extensions: [{ extensionIdentifier: { id: `${manifest.publisher}.${manifest.name}` }, version: manifest.version }],
					translations
				};
			}
		} catch {
			// An absent or invalid bundled language pack must not prevent startup.
		}
	}));
	return languagePacks;
}

/**
 * The `languagepacks.json` file is a JSON file that contains all metadata
 * about installed language extensions per language. Specifically, for
 * core (`vscode`) and all extensions it supports, it points to the related
 * translation files.
 *
 * The file is updated whenever a new language pack is installed or removed.
 */
async function getLanguagePackConfigurations(userDataPath: string, nlsMetadataPath: string, userLocale: string, bundledTranslations: Map<string, Buffer>): Promise<ILanguagePacks> {
	const configFile = join(userDataPath, 'languagepacks.json');
	const storedLanguagePacks = promises.readFile(configFile, 'utf-8').then(content => {
		const storedLanguagePacks: unknown = JSON.parse(content);
		if (storedLanguagePacks && typeof storedLanguagePacks === 'object' && !Array.isArray(storedLanguagePacks)) {
			return storedLanguagePacks as ILanguagePacks;
		}
		return {};
	}).catch((): ILanguagePacks => {
		// A fresh profile does not have languagepacks.json yet.
		return {};
	});
	const bundledLanguagePacks: ILanguagePacks = {};

	// `nls.ts` is bundled into out/main.js for packaged builds, so paths based
	// on import.meta.dirname point at a different directory in development and
	// in a packaged application. nlsMetadataPath is stable in both layouts:
	// <app>/out-build in development and <app>/out when packaged.
	const builtInLanguagePacks = [
		{ extensionFolder: 'MS-CEINTL.vscode-language-pack-zh-hans', extensionId: 'ms-ceintl.vscode-language-pack-zh-hans', languageId: 'zh-cn' },
	];
	for (const builtInLanguagePack of builtInLanguagePacks) {
		if (userLocale !== builtInLanguagePack.languageId && !userLocale.startsWith(`${builtInLanguagePack.languageId}-`)) {
			continue;
		}
		const extensionRoot = join(nlsMetadataPath, '..', 'extensions', builtInLanguagePack.extensionFolder);
		const manifestPath = join(extensionRoot, 'package.json');
		try {
			const manifest = JSON.parse(await promises.readFile(manifestPath, 'utf-8')) as {
				version?: string;
				contributes?: { localizations?: Array<{ languageId?: string; localizedLanguageName?: string; translations?: Array<{ id?: string; path?: string }> }> };
			};
			const localization = manifest.contributes?.localizations?.find(candidate => candidate.languageId?.toLowerCase() === builtInLanguagePack.languageId);
			if (localization?.translations?.length) {
				const translations: Record<string, string> = {};
				for (const translation of localization.translations) {
					if (translation.id && translation.path) {
						translations[translation.id] = join(extensionRoot, translation.path);
					}
				}
				if (translations['vscode']) {
					const version = manifest.version ?? 'builtin';
					const content = await promises.readFile(translations['vscode']);
					const translationHash = createHash('sha256').update(content).digest('hex');
					bundledTranslations.set(translations['vscode'], content);
					const builtInPack: ILanguagePack = {
						hash: `builtin-${builtInLanguagePack.languageId}-${version}-${translationHash}`,
						label: localization.localizedLanguageName ?? builtInLanguagePack.languageId,
						extensions: [{ extensionIdentifier: { id: builtInLanguagePack.extensionId }, version }],
						translations
					};
					// Always prefer the bundled pack. Existing profiles can contain an
					// empty or stale entry whose absolute path belongs to another build.
					bundledLanguagePacks[builtInLanguagePack.languageId] = builtInPack;
				}
			}
		} catch (error) {
			if (error.code === 'ENOENT' || error.code === 'ENOTDIR') { continue; }
			console.error(`Loading the bundled ${builtInLanguagePack.languageId} language pack failed.`, error);
		}
	}

	return Object.assign(await storedLanguagePacks, bundledLanguagePacks);
}

function resolveLanguagePackLanguage(languagePacks: ILanguagePacks, locale: string | undefined): string | undefined {
	try {
		while (locale) {
			if (languagePacks[locale]) {
				return locale;
			}

			const index = locale.lastIndexOf('-');
			if (index > 0) {
				locale = locale.substring(0, index);
			} else {
				return undefined;
			}
		}
	} catch (error) {
		console.error('Resolving language pack configuration failed.', error);
	}

	return undefined;
}

function defaultNLSConfiguration(userLocale: string, osLocale: string, nlsMetadataPath: string): INLSConfiguration {
	mark('code/didGenerateNls');

	return {
		userLocale,
		osLocale,
		resolvedLanguage: 'en',
		defaultMessagesFile: join(nlsMetadataPath, 'nls.messages.json'),

		// NLS: below 2 are a relic from old times only used by vscode-nls and deprecated
		locale: userLocale,
		availableLanguages: {}
	};
}

//#region fs helpers

function touch(path: string): Promise<void> {
	const date = new Date();

	return promises.utimes(path, date, date);
}

//#endregion
