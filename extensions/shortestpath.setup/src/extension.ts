/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { execFile, spawn } from 'child_process';
import * as vscode from 'vscode';
import { compilerFallbackFlags, runToolchainCommand, runToolchainSelfTest, stripLegacyFloat128Flags } from './toolchainSelfTest';
import { withCompilerRuntime } from './compilerRuntime';
import { registerCppFormatting } from './cppFormatting';
import { findCppStandard, initializeCppSnippets } from './settingsPreferences';
import { withPlatformSettings } from './platformSettings';
import { registerGettingStarted } from './gettingStarted';
import { registerHomepage } from './homepage';
import { localize, localizeFormat } from './localization';
import { rebaseGeneratedClangdConfig, rebaseManagedQueryDriver, rebaseManagedToolchainPath } from './portableToolchain';
import * as portableToolchain from './portableToolchainSupport';
import type { PortableAsset } from './portableToolchainInstaller';

type PlatformPreset = {
	pages?: PresetPage[];
	portableToolchain: boolean;
	compilerCandidates: string[];
	clangdCandidates: string[];
	installDescription: string;
	downloadSources?: DownloadSource[];
};

type PresetPage = {
	id?: string;
	title?: LocalizedValue;
	text?: LocalizedValue;
	controls?: readonly PresetControl[];
};

type PresetControl = {
	key?: string;
	default?: unknown;
};

type LocalizedValue = string | { readonly [locale: string]: string };

type DownloadSource = { id: string; unavailable?: boolean; label?: LocalizedValue };

type PlatformInstaller = {
	createCommand?(input: { toolchainRoot: string; source?: DownloadSource; stage?: string; locale?: string }): string;
	createProcess?(input: { toolchainRoot: string; source?: DownloadSource; stage?: string; locale?: string }): { executable: string; args: readonly string[]; displayName: string };
	getPortableAssets?(input: { toolchainRoot: string; source?: DownloadSource; stage?: string; locale?: string }): readonly PortableAsset[];
};

type SetupSelection = 'recommended' | 'repair';

type FirstRunSelection = {
	mode: SetupSelection;
	installToolchain: boolean;
	cppStandard: 'c++11' | 'c++14' | 'c++17' | 'c++20' | 'c++23';
	workspaceFolder?: string;
	completeSetup?: boolean;
};

type SetupEnvironmentOptions = {
	sourceId?: unknown;
	stage?: unknown;
	prompt?: boolean;
	reportProgress?: (message: string) => void;
};

type ToolchainInstallResult = {
	readonly success: boolean;
	readonly message: string;
};

const SETUP_COMPLETE = 'shortestpath.setupComplete';

const shortestPathHiddenFiles: Record<string, boolean> = {
	'**/.cph': true,
	'**/.clang-format': true,
	'**/.clangd': true,
	'**/*.exe': true,
	'**/*.bin': true,
	'**/*.bin.dSYM': true,
	'**/*.dSYM': true,
	'**/.*': true
};

const FILE_EXCLUDES_MIGRATION = 'shortestpath.fileExcludes.v3';
const OJ_MAPPING_MIGRATION = 'shortestpath.ojMapping.v2';
const FILE_NAME_TEMPLATE_OVERRIDES_MIGRATION = 'shortestpath.fileNameTemplateOverrides.v1';
const CLANGD_FLOAT128_MIGRATION = 'shortestpath.clangdFloat128.v1';
const shortestPathOjMapping = {
	oj: 'ShortestPath',
	ojName: 'ShortestPath',
	contestIdRegex: 'problem\\/([^\\/]+)\\/[^\\/]+\\/[^\\/]+',
	problemIdRegex: 'problem\\/[^\\/]+\\/(.+)$'
};

function clangdArgumentsForCompiler(compiler: string): string[] {
	return ['--background-index', '--header-insertion=never', `--query-driver=${compiler}`];
}

function usesGeneratedClangdArguments(args: string[] | undefined, compiler?: string): boolean {
	if (args === undefined) { return true; }
	const signature = JSON.stringify(args);
	return signature === JSON.stringify(['--background-index', '--header-insertion=never'])
		|| (compiler !== undefined && (
			signature === JSON.stringify(clangdArgumentsForCompiler(compiler))
			|| signature === JSON.stringify(['--background-index', `--query-driver=${compiler}`])
		));
}

/** Store defaults in IDE user data; clangd applies project config after fallback flags. */
async function ensureGlobalClangdConfiguration(context: vscode.ExtensionContext): Promise<void> {
	const configuration = vscode.workspace.getConfiguration(undefined, null);
	const globalValue = <T>(key: string): T | undefined => {
		const value = configuration.inspect<T>(key);
		return value?.globalValue ?? value?.defaultValue;
	};
	const compiler = globalValue<string>('judger.language.cpp.Command');
	if (!compiler) { return; }
	const standard = findCppStandard(globalValue<string>('judger.language.cpp.Args') ?? '');
	const signature = JSON.stringify([compiler, standard]);
	const previousSignature = context.globalState.get<string>('shortestpath.clangdDefaults.v3');
	if (previousSignature === signature && globalValue<string[]>('clangd.fallbackFlags')?.length) { return; }
	const flags = await compilerFallbackFlags(compiler, runToolchainCommand, standard);
	// The compiler may have changed while probing its headers.
	if (compiler !== globalValue<string>('judger.language.cpp.Command') || standard !== findCppStandard(globalValue<string>('judger.language.cpp.Args') ?? '')) { return; }
	const settings: Record<string, string[]> = {};
	if (JSON.stringify(flags) !== JSON.stringify(globalValue<string[]>('clangd.fallbackFlags'))) {
		settings['clangd.fallbackFlags'] = flags;
	}
	const configuredArgs = configuration.inspect<string[]>('clangd.arguments')?.globalValue;
	const previousCompiler: string | undefined = previousSignature ? JSON.parse(previousSignature)[0] : undefined;
	const args = clangdArgumentsForCompiler(compiler);
	if ((usesGeneratedClangdArguments(configuredArgs, compiler) || usesGeneratedClangdArguments(configuredArgs, previousCompiler))
		&& JSON.stringify(args) !== JSON.stringify(configuredArgs)) {
		settings['clangd.arguments'] = args;
	}
	await updateGlobalSettings(settings);
	await context.globalState.update('shortestpath.clangdDefaults.v3', signature);
	if (Object.keys(settings).length && vscode.extensions.getExtension('llvm-vs-code-extensions.vscode-clangd')?.isActive) {
		await vscode.commands.executeCommand('clangd.restart');
	}
}

async function migrateLegacyClangdFloat128Workaround(): Promise<void> {
	if (process.platform === 'win32') {
		return;
	}
	const clangdConfiguration = vscode.workspace.getConfiguration('clangd', null);
	const fallbackFlags = clangdConfiguration.inspect<string[]>('fallbackFlags')?.globalValue;
	if (Array.isArray(fallbackFlags)) {
		const migrated = stripLegacyFloat128Flags(fallbackFlags);
		if (migrated.length !== fallbackFlags.length) {
			await clangdConfiguration.update('fallbackFlags', migrated, vscode.ConfigurationTarget.Global);
		}
	}
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	registerHomepage(context);
	configureCompilerRuntime(context);
	let clangdUpdate = Promise.resolve();
	const updateClangdDefaults = () => {
		clangdUpdate = clangdUpdate.then(() => ensureGlobalClangdConfiguration(context)).catch(error => {
			console.error('Failed to configure global clangd defaults', error);
		});
		return clangdUpdate;
	};
	const updateExtensionMarketplaceVisibility = () => vscode.commands.executeCommand('setContext', 'shortestpath.extensionMarketplaceEnabled', vscode.workspace.getConfiguration('shortestpath').get<boolean>('useExtensionMarketplace') === true);
	const marketplaceVisibility = updateExtensionMarketplaceVisibility();
	void marketplaceVisibility.then(undefined, () => { /* observed at the end of activation */ });
	const cppSnippets = initializeCppSnippets(vscode, context).catch(error => {
		console.error('Failed to initialize bundled C++ snippets', error);
	});
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
		if (event.affectsConfiguration('judger.language.cpp.Command')) { configureCompilerRuntime(context); }
		if (event.affectsConfiguration('judger.language.cpp.Command') || event.affectsConfiguration('judger.language.cpp.Args')) { void updateClangdDefaults(); }
		if (event.affectsConfiguration('shortestpath.useExtensionMarketplace')) {
			void updateExtensionMarketplaceVisibility();
		}
	}));
	context.subscriptions.push(
		vscode.commands.registerCommand('shortestpath.openSettings', async () => (await import('./simpleSettings')).openSimpleSettings(context)),
		vscode.commands.registerCommand('shortestpath.configureCppSnippets', async () => (await import('./simpleSettings')).openCppSnippets(context)),
		vscode.commands.registerCommand('shortestpath.configureAutoFormat', async () => (await import('./simpleSettings')).openAutoFormatSettings(context)),
	);
	registerCppFormatting(context);
	context.subscriptions.push(
		vscode.commands.registerCommand('shortestpath.openCustomSubmitScripts', async () => (await import('./browserScriptTester')).openPage()),
		vscode.commands.registerCommand('shortestpath.configureCph', async () => (await import('./cphSettings')).openCphSettings()),
		vscode.commands.registerCommand('shortestpath.configureOjMappings', async () => (await import('./cphMappings')).openOjMappings()),
		vscode.commands.registerCommand('shortestpath.configureVjudgeMappings', async () => (await import('./cphMappings')).openVjudgeMappings()),
	);
	registerGettingStarted(context);
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.openToolchainDiagnostics', async () => (await import('./toolchainDiagnostics')).openToolchainDiagnostics(context)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.setupEnvironment', () => runSetup(context)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.redetectToolchain', () => runSetup(context)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.installToolchainStage', (options?: SetupEnvironmentOptions) => installToolchainStage(context, options)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.prepareFirstRunStage', (options?: SetupEnvironmentOptions) => prepareFirstRunStage(context, options)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.selfTestEnvironment', (options?: SetupEnvironmentOptions) => selfTestEnvironment(options)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.applyFirstRunSetup', (selection: unknown) => isFirstRunSelection(selection) ? configure(context, { ...selection, completeSetup: false }) : false));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.repairToolchain', repairToolchain));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.rerunFirstRunSetup', () => rerunFirstRunSetup()));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.pickWorkspaceFolder', pickWorkspaceFolder));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.initializeOiWorkspace', updateClangdDefaults));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.showAllFiles', toggleHiddenFiles));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.hideSetupFiles', toggleHiddenFiles));
	warnAboutPortablePathWithSpaces();
	await rebasePortableToolchain(context);
	if (!context.globalState.get<boolean>(CLANGD_FLOAT128_MIGRATION)) {
		try {
			await migrateLegacyClangdFloat128Workaround();
		} catch (error) {
			console.error('Failed to migrate legacy clangd configuration', error);
		}
		await context.globalState.update(CLANGD_FLOAT128_MIGRATION, true);
	}
	configureCompilerRuntime(context);
	const pendingSetup = vscode.workspace.getConfiguration('shortestpath.setup').get<unknown>('pending');
	// An existing configuration can probe compiler headers while independent
	// migrations run. A pending setup must select its compiler first.
	const initialClangdUpdate = isFirstRunSelection(pendingSetup) ? undefined : updateClangdDefaults();
	// These migrations touch separate settings. Record each success independently.
	const migrate = async (key: string, apply: () => Promise<void>) => {
		if (context.globalState.get<boolean>(key)) { return; }
		await apply();
		await context.globalState.update(key, true);
	};
	await Promise.all([
		removeLegacyWindowsCompilerLocale(context),
		migrate(FILE_EXCLUDES_MIGRATION, ensureShortestPathFileExcludes),
		migrate(OJ_MAPPING_MIGRATION, ensureShortestPathOjMapping),
		migrate(FILE_NAME_TEMPLATE_OVERRIDES_MIGRATION, ensureShortestPathFileNameTemplateOverride),
	]);
	const updateHiddenFilesContext = () => {
		void vscode.commands.executeCommand('setContext', 'shortestpath.showAllFiles', !hasShortestPathHiddenFiles());
	};
	updateHiddenFilesContext();
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
		if (event.affectsConfiguration('files.exclude')) {
			updateHiddenFilesContext();
		}
	}));
	let applyingPending = false;
	const applyPending = async () => {
		if (applyingPending) { return; }
		const pending = vscode.workspace.getConfiguration('shortestpath.setup').get<unknown>('pending');
		if (!isFirstRunSelection(pending)) { return; }
		applyingPending = true;
		try { await configure(context, pending); } finally { applyingPending = false; }
	};
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
		if (event.affectsConfiguration('shortestpath.setup.pending')) { void applyPending(); }
	}));
	await applyPending();
	await Promise.all([initialClangdUpdate ?? updateClangdDefaults(), marketplaceVisibility, cppSnippets]);
}

async function removeLegacyWindowsCompilerLocale(context: vscode.ExtensionContext): Promise<void> {
	if (process.platform !== 'win32') {
		return;
	}
	const localePath = path.join(getToolchainRoot(context), 'winlibs', 'mingw64-ucrt-15', 'share', 'locale');
	if (await pathExists(localePath)) {
		await fs.promises.rm(localePath, { recursive: true, force: true });
	}
}

function warnAboutPortablePathWithSpaces(): void {
	if (process.platform !== 'win32' || !vscode.env.isAppPortable || !/\s/.test(vscode.env.appRoot)) {
		return;
	}
	void vscode.window.showWarningMessage(localize('ShortestPath 所处运行路径包含空格，可能出现意外错误，开发者不会处理因包含空格而导致的 bug。'));
}

async function ensureShortestPathOjMapping(): Promise<void> {
	const configuration = vscode.workspace.getConfiguration('judger.general', null);
	const globalValue = configuration.inspect<Record<string, unknown>>('ojMapping')?.globalValue;
	if (!globalValue) {
		return;
	}
	const existing = globalValue['shortestpath.cn'] as { oj?: string; ojName?: string } | undefined;
	if (existing && !(existing.oj === 'SP' && existing.ojName === 'ShortestPath OJ')) {
		return;
	}
	await configuration.update('ojMapping', { ...globalValue, 'shortestpath.cn': shortestPathOjMapping }, vscode.ConfigurationTarget.Global);
}

async function ensureShortestPathFileNameTemplateOverride(): Promise<void> {
	const configuration = vscode.workspace.getConfiguration('judger.general', null);
	const globalValue = configuration.inspect<Record<string, string>>('fileNameTemplateOverrides')?.globalValue;
	if (!globalValue || globalValue.ShortestPath) {
		return;
	}
	await configuration.update('fileNameTemplateOverrides', { ...globalValue, ShortestPath: '{ojName}/{contestId}/{problemId}.{ext}' }, vscode.ConfigurationTarget.Global);
}

async function rerunFirstRunSetup(repair = false): Promise<void> {
	const configuration = vscode.workspace.getConfiguration('shortestpath.setup');
	await configuration.update('pending', undefined, vscode.ConfigurationTarget.Global);
	await configuration.update('repair', repair, vscode.ConfigurationTarget.Global);
	await configuration.update('completed', false, vscode.ConfigurationTarget.Global);
	const action = await vscode.window.showInformationMessage(
		localize('ShortestPath IDE will show the first-run setup after restart.'),
		localize('Restart Now')
	);
	if (action === localize('Restart Now')) {
		await vscode.commands.executeCommand('workbench.action.reloadWindow');
	}
}

async function repairToolchain(): Promise<void> {
	await vscode.commands.executeCommand('shortestpath.openGettingStarted');
}

async function runSetup(context: vscode.ExtensionContext): Promise<boolean> {
	return configure(context);
}

async function configure(context: vscode.ExtensionContext, firstRunSelection?: FirstRunSelection): Promise<boolean> {
	const preset = await loadPreset(context);
	let [compiler, clangd] = await Promise.all([
		findPreferredCompiler(preset.compilerCandidates),
		findFirstExecutable(preset.clangdCandidates),
	]);
	let installerStarted = false;
	const configuration = vscode.workspace.getConfiguration(undefined, null);
	const preservedCompilerFlags = firstRunSelection?.mode === 'repair'
		? configuration.inspect<string>('judger.language.cpp.Args')?.globalValue
		?? configuration.inspect<string>('c-cpp-compile-run.cpp-flags')?.globalValue
		: undefined;

	if (firstRunSelection) {
		if (firstRunSelection.installToolchain && (!compiler || !clangd)) {
			await offerInstaller(context, preset, !compiler, !clangd, firstRunSelection.mode === 'repair');
			installerStarted = true;
		}
	} else if (!compiler || !clangd) {
		await offerInstaller(context, preset, !compiler, !clangd);
		installerStarted = true;
	}

	if (installerStarted) {
		const installedPreset = await loadPreset(context);
		[compiler, clangd] = await Promise.all([
			findPreferredCompiler(installedPreset.compilerCandidates),
			findFirstExecutable(installedPreset.clangdCandidates),
		]);
	}
	if (compiler && await isAppleClang(compiler)) {
		await vscode.window.showWarningMessage(
			localize('未检测到 Homebrew GCC，当前将使用 Apple Clang（g++ 兼容包装器）。它可以编译代码，但为保持竞赛环境一致，建议执行“修复工具链”安装 Homebrew GCC。'),
			{ modal: true },
			localize('修复工具链'),
			localize('继续使用 Apple Clang')
		).then(action => action === localize('修复工具链') ? repairToolchain() : undefined);
	}

	const settings: Record<string, unknown> = {
		'files.exclude': addMissingShortestPathFileExcludes(getGlobalFileExcludes())
	};
	if (firstRunSelection?.mode === 'recommended') {
		const [cph, recommended] = await Promise.all([
			loadDefaultSettings(context, 'cph-defaults.json'),
			loadDefaultSettings(context, 'recommended-settings.json'),
		]);
		Object.assign(settings, cph, withPlatformSettings(recommended));
	}
	const cppStandard = firstRunSelection?.cppStandard ?? 'c++23';
	if (compiler) {
		if (process.platform === 'win32' && preset.portableToolchain) {
			compiler = getSafePortableCompilerPath(context, compiler);
		}
		settings['judger.language.cpp.Command'] = compiler;
		settings['c-cpp-compile-run.output-location'] = '.';
		settings['c-cpp-compile-run.cpp-compiler'] = compiler;
		if (firstRunSelection?.mode !== 'repair' || preservedCompilerFlags !== undefined) {
			const compilerFlags = portableToolchain.withCompilerPathFlags(preservedCompilerFlags ?? [
				`-std=${cppStandard}`,
				'-O2',
				'-g',
				'-Wall',
				'-Wextra',
				'-DDEBUG',
			].join(' '), compiler);
			settings['judger.language.cpp.Args'] = compilerFlags;
			settings['c-cpp-compile-run.cpp-flags'] = compilerFlags;
		} else {
			for (const key of ['judger.language.cpp.Args', 'c-cpp-compile-run.cpp-flags']) {
				const flags = configuration.inspect<string>(key)?.defaultValue ?? '';
				const updatedFlags = portableToolchain.withCompilerPathFlags(flags, compiler);
				if (updatedFlags !== flags) { settings[key] = updatedFlags; }
			}
		}
		settings['clangd.fallbackFlags'] = await compilerFallbackFlags(compiler, runToolchainCommand, findCppStandard(String(settings['judger.language.cpp.Args'] ?? preservedCompilerFlags ?? '')));
		if (usesGeneratedClangdArguments(configuration.inspect<string[]>('clangd.arguments')?.globalValue, configuration.inspect<string>('judger.language.cpp.Command')?.globalValue)) {
			settings['clangd.arguments'] = clangdArgumentsForCompiler(compiler);
		}
	}
	if (clangd) {
		settings['clangd.path'] = clangd;
	}
	const ready = async (file: string | undefined) => !!file && (!path.isAbsolute(file) || await pathExists(file));
	const [compilerReady, clangdReady] = await Promise.all([ready(compiler), ready(clangd)]);
	await updateGlobalSettings(settings);
	await rebasePortableToolchain(context);
	if (compiler) { configureCompilerRuntime(context, compiler); }
	if (firstRunSelection) {
		const firstRunConfiguration = vscode.workspace.getConfiguration('shortestpath.setup');
		await firstRunConfiguration.update('pending', undefined, vscode.ConfigurationTarget.Global);
		await firstRunConfiguration.update('repair', false, vscode.ConfigurationTarget.Global);
		if (firstRunSelection.completeSetup !== false && compilerReady && clangdReady) {
			await firstRunConfiguration.update('completed', true, vscode.ConfigurationTarget.Global);
		}
	}
	if (!firstRunSelection || (firstRunSelection.completeSetup !== false && compilerReady && clangdReady)) {
		await context.globalState.update(SETUP_COMPLETE, true);
	}

	if (firstRunSelection?.completeSetup !== false) {
		if (installerStarted && preset.portableToolchain) {
			void vscode.window.showInformationMessage(localize('ShortestPath IDE 已配置为使用便携工具链。'));
		} else if (!compiler || !clangd) {
			void vscode.window.showWarningMessage(localize('预设已保存，但一个或多个编译器尚未安装。请完成终端安装，然后再次运行“ShortestPath IDE: Configure Competitive Programming Environment”以检测其实际路径。'));
		} else {
			void vscode.window.showInformationMessage(localizeFormat('ShortestPath IDE 已就绪。正在使用 {0}。', compiler));
		}
	}
	return compilerReady && clangdReady;
}

function configureCompilerRuntime(context: vscode.ExtensionContext, compiler?: string): void {
	if (process.platform !== 'win32') { return; }
	compiler ??= vscode.workspace.getConfiguration('judger.language.cpp', null).get<string>('Command');
	if (!compiler || !path.win32.isAbsolute(compiler)) { return; }
	const environment = withCompilerRuntime(process.env, compiler);
	// All bundled Node extensions share this process. Their compiler and runner
	// children inherit the same DLL search path, including Judger and Compile Run.
	const pathKeys = Object.keys(process.env).filter(key => key.toLowerCase() === 'path');
	const pathKey = pathKeys[0] ?? 'PATH';
	if (pathKeys.length !== 1 || process.env[pathKey] !== environment[pathKey]) {
		for (const key of pathKeys) { delete process.env[key]; }
		process.env[pathKey] = environment[pathKey];
	}
	context.environmentVariableCollection.prepend('PATH', `${path.win32.dirname(compiler)};`);
}

async function rebasePortableToolchain(context: vscode.ExtensionContext): Promise<void> {
	if (process.platform !== 'win32' || !vscode.env.isAppPortable) {
		return;
	}

	const toolchainRoot = getToolchainRoot(context);
	const preset = await loadPreset(context, toolchainRoot);
	const installedCompiler = preset.compilerCandidates[0];
	const clangd = preset.clangdCandidates[0];
	const [compilerExists, clangdExists] = await Promise.all([pathExists(installedCompiler), pathExists(clangd)]);
	const compiler = compilerExists ? portableToolchain.getSafeCompilerPath(installedCompiler, toolchainRoot) : installedCompiler;
	const configuration = vscode.workspace.getConfiguration(undefined, null);
	const settings: Record<string, unknown> = {};

	if (compilerExists) {
		const fallbackFlagsByStandard = new Map<string, string[]>();
		const globalSettings = rebasedToolchainSettings(configuration, 'globalValue', compiler, clangd);
		await rebaseFallbackFlags(configuration, 'globalValue', globalSettings, compiler, clangd, fallbackFlagsByStandard);
		Object.assign(settings, globalSettings);
		const workspaceSettings = rebasedToolchainSettings(configuration, 'workspaceValue', compiler, clangd);
		await rebaseFallbackFlags(configuration, 'workspaceValue', workspaceSettings, compiler, clangd, fallbackFlagsByStandard);
		await updateScopedSettings(configuration, workspaceSettings, vscode.ConfigurationTarget.Workspace);
		for (const folder of vscode.workspace.workspaceFolders ?? []) {
			if (folder.uri.scheme !== 'file') { continue; }
			const folderConfiguration = vscode.workspace.getConfiguration(undefined, folder.uri);
			const folderSettings = rebasedToolchainSettings(folderConfiguration, 'workspaceFolderValue', compiler, clangd);
			await rebaseFallbackFlags(folderConfiguration, 'workspaceFolderValue', folderSettings, compiler, clangd, fallbackFlagsByStandard);
			await updateScopedSettings(folderConfiguration, folderSettings, vscode.ConfigurationTarget.WorkspaceFolder);
		}
	}

	if (clangdExists) {
		const value = configuration.inspect<string>('clangd.path')?.globalValue;
		if (value && rebaseManagedToolchainPath(value, compiler, clangd) === clangd && value !== clangd) {
			settings['clangd.path'] = clangd;
		}
	}

	await updateGlobalSettings(settings);
	await enableBundledConptyWhenUnset();
	if (!compilerExists) {
		return;
	}

	for (const workspaceFolder of vscode.workspace.workspaceFolders ?? []) {
		if (workspaceFolder.uri.scheme !== 'file') {
			continue;
		}
		const configPath = path.join(workspaceFolder.uri.fsPath, '.clangd');
		let content: string;
		try {
			content = await fs.promises.readFile(configPath, 'utf8');
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code === 'ENOENT' || code === 'ENOTDIR') {
				continue;
			}
			throw error;
		}
		const rebasedContent = rebaseGeneratedClangdConfig(content, compiler);
		if (rebasedContent !== content) {
			await fs.promises.writeFile(configPath, rebasedContent, 'utf8');
		}
	}
}

type ConfigurationValueKey = 'globalValue' | 'workspaceValue' | 'workspaceFolderValue';

function rebasedToolchainSettings(configuration: vscode.WorkspaceConfiguration, valueKey: ConfigurationValueKey, compiler: string, clangd: string): Record<string, string | string[]> {
	const settings: Record<string, string | string[]> = {};
	for (const [commandKey, flagsKey] of [['judger.language.cpp.Command', 'judger.language.cpp.Args'], ['c-cpp-compile-run.cpp-compiler', 'c-cpp-compile-run.cpp-flags']]) {
		const command = configuration.inspect<string>(commandKey)?.[valueKey];
		const inspectedFlags = configuration.inspect<string>(flagsKey);
		const scopedFlags = inspectedFlags?.[valueKey];
		if (!command && (valueKey === 'globalValue' || scopedFlags === undefined)) { continue; }
		const effectiveCommand = command ?? configuration.get<string>(commandKey);
		if (!effectiveCommand || rebaseManagedToolchainPath(effectiveCommand, compiler, clangd) !== compiler) { continue; }
		if (command && command !== compiler) { settings[commandKey] = compiler; }
		const flags = scopedFlags ?? (valueKey === 'globalValue' ? inspectedFlags?.defaultValue : configuration.get<string>(flagsKey)) ?? '';
		const updatedFlags = portableToolchain.withCompilerPathFlags(flags, compiler);
		if (updatedFlags !== flags) { settings[flagsKey] = updatedFlags; }
	}
	const argumentsValue = configuration.inspect<string[]>('clangd.arguments')?.[valueKey];
	if (argumentsValue) {
		const rebasedArguments = argumentsValue.map(argument => rebaseManagedQueryDriver(argument, compiler));
		if (rebasedArguments.some((argument, index) => argument !== argumentsValue[index])) { settings['clangd.arguments'] = rebasedArguments; }
	}
	return settings;
}

async function rebaseFallbackFlags(configuration: vscode.WorkspaceConfiguration, valueKey: ConfigurationValueKey, settings: Record<string, string | string[]>, compiler: string, clangd: string, fallbackFlagsByStandard: Map<string, string[]>): Promise<void> {
	if (!Object.keys(settings).length) { return; }
	const selectedCompiler = valueKey === 'globalValue'
		? configuration.inspect<string>('judger.language.cpp.Command')?.globalValue ?? configuration.inspect<string>('c-cpp-compile-run.cpp-compiler')?.globalValue
		: configuration.get<string>('judger.language.cpp.Command') ?? configuration.get<string>('c-cpp-compile-run.cpp-compiler');
	if (!selectedCompiler || rebaseManagedToolchainPath(selectedCompiler, compiler, clangd) !== compiler) { return; }
	const fallback = configuration.inspect<string[]>('clangd.fallbackFlags')?.[valueKey] ?? (valueKey === 'globalValue' ? undefined : configuration.get<string[]>('clangd.fallbackFlags'));
	if (!fallback) { return; }
	try {
		const flags = configuration.inspect<string>('judger.language.cpp.Args');
		const compilerFlags = flags?.[valueKey] ?? (valueKey === 'globalValue' ? flags?.defaultValue : configuration.get<string>('judger.language.cpp.Args')) ?? '';
		const standard = findCppStandard(compilerFlags);
		let fallbackFlags = fallbackFlagsByStandard.get(standard);
		if (!fallbackFlags) {
			fallbackFlags = await compilerFallbackFlags(compiler, runToolchainCommand, standard);
			fallbackFlagsByStandard.set(standard, fallbackFlags);
		}
		settings['clangd.fallbackFlags'] = fallbackFlags;
	} catch (error) {
		void vscode.window.showWarningMessage(localizeFormat('无法更新代码提示配置：{0}', localize(error instanceof Error ? error.message : String(error))));
	}
}

/**
 * MinGW derives header paths that can exceed MAX_PATH and passes unquoted
 * tool paths to ld. Use a short drive-root junction for managed compilers.
 */
function getSafePortableCompilerPath(context: vscode.ExtensionContext, compiler: string): string {
	return portableToolchain.getSafeCompilerPath(compiler, getToolchainRoot(context));
}

async function enableBundledConptyWhenUnset(): Promise<void> {
	const configuration = vscode.workspace.getConfiguration(undefined, null);
	if (configuration.inspect<boolean>('terminal.integrated.windowsUseConptyDll')?.globalValue !== undefined) {
		return;
	}
	await configuration.update('terminal.integrated.windowsUseConptyDll', true, vscode.ConfigurationTarget.Global);
}

function isFirstRunSelection(candidate: unknown): candidate is FirstRunSelection {
	if (!candidate || typeof candidate !== 'object') {
		return false;
	}
	const value = candidate as Partial<FirstRunSelection>;
	return (value.mode === 'recommended' || value.mode === 'repair')
		&& typeof value.installToolchain === 'boolean'
		&& (value.cppStandard === 'c++11' || value.cppStandard === 'c++14' || value.cppStandard === 'c++17' || value.cppStandard === 'c++20' || value.cppStandard === 'c++23')
		&& (value.workspaceFolder === undefined || (typeof value.workspaceFolder === 'string' && path.isAbsolute(value.workspaceFolder)));
}

function getToolchainRoot(context: vscode.ExtensionContext): string {
	return portableToolchain.getRoot(path.join(context.globalStorageUri.fsPath, 'toolchains'));
}

async function chooseHardlinkRecovery(context: vscode.ExtensionContext): Promise<string | undefined> {
	const messages = portableToolchain.getRecoveryMessages(vscode.env.language);
	const relocate = localize(messages.relocate);
	const copy = localize(messages.copy);
	const choice = await vscode.window.showWarningMessage(localize(messages.message), { modal: true, detail: localize(messages.detail) }, relocate, copy);
	if (choice === copy) {
		return 'copy';
	}
	if (choice !== relocate) {
		return undefined;
	}
	return portableToolchain.getRelocatedRoot(path.join(context.globalStorageUri.fsPath, 'toolchains'));
}

async function loadPreset(context: vscode.ExtensionContext, toolchainRoot = getToolchainRoot(context)): Promise<PlatformPreset> {
	const name = getPlatformName() + '.json';
	const preset = JSON.parse(await fs.promises.readFile(path.join(context.extensionPath, 'resources', name), 'utf8')) as PlatformPreset;
	return {
		...preset,
		compilerCandidates: preset.compilerCandidates.map(candidate => candidate.replaceAll('{{TOOLCHAIN_ROOT}}', toolchainRoot)),
		clangdCandidates: preset.clangdCandidates.map(candidate => candidate.replaceAll('{{TOOLCHAIN_ROOT}}', toolchainRoot))
	};
}

async function loadDefaultSettings(context: vscode.ExtensionContext, name: string): Promise<Record<string, unknown>> {
	const defaultsPath = path.join(context.extensionPath, 'resources', name);
	return JSON.parse(await fs.promises.readFile(defaultsPath, 'utf8')) as Record<string, unknown>;
}

function getPlatformName(): 'windows' | 'mac' | 'linux' {
	return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
}

function loadPlatformInstaller(context: vscode.ExtensionContext): PlatformInstaller {
	// Platform installers are plain CommonJS resources so the main-process first-run
	// window and this extension command execute the exact same platform logic.
	// eslint-disable-next-line eslint-js/no-restricted-syntax -- These shared CommonJS resources are selected by platform at runtime.
	return require(path.join(context.extensionPath, 'resources', `${getPlatformName()}.js`)) as PlatformInstaller;
}

async function pickWorkspaceFolder(): Promise<string | undefined> {
	const result = await vscode.window.showOpenDialog({
		canSelectFiles: false,
		canSelectFolders: true,
		canSelectMany: false,
		openLabel: localize('选择目录')
	});
	return result?.[0]?.fsPath;
}

async function prepareFirstRunStage(context: vscode.ExtensionContext, options: SetupEnvironmentOptions = {}): Promise<ToolchainInstallResult> {
	const report = options.reportProgress ?? (() => undefined);
	let detected = false;
	if (process.platform === 'darwin' && options.stage === 'xcode') {
		try { await runToolchainCommand('/usr/bin/xcode-select', ['-p'], report); detected = true; } catch { /* Install below. */ }
	} else if (process.platform === 'darwin' && options.stage === 'homebrew') {
		const brew = await findFirstExecutable(['/opt/homebrew/bin/brew', '/usr/local/bin/brew', 'brew']);
		if (brew) { await runToolchainCommand(brew, ['--version'], report); detected = true; }
	} else if (options.stage === 'toolchain') {
		const preset = await loadPreset(context);
		const [compiler, clangd] = await Promise.all([
			findPreferredCompiler(preset.compilerCandidates),
			findFirstExecutable(preset.clangdCandidates),
		]);
		if (compiler && clangd && !await isAppleClang(compiler)) {
			await runToolchainCommand(compiler, ['--version'], report);
			await runToolchainCommand(clangd, ['--version'], report);
			detected = true;
		}
	}
	if (detected) { return { success: true, message: localize('已检测到可用环境，无需安装。') }; }
	return installToolchainStage(context, options);
}

async function selfTestEnvironment(options: SetupEnvironmentOptions = {}): Promise<ToolchainInstallResult> {
	const configuration = vscode.workspace.getConfiguration(undefined, null);
	const compiler = configuration.get<string>('judger.language.cpp.Command');
	const clangd = configuration.get<string>('clangd.path');
	const flags = configuration.get<string[]>('clangd.fallbackFlags');
	if (!compiler || !clangd || !flags?.length) { return { success: false, message: localize('编译环境尚未准备完成。请完成安装后重试。') }; }
	try {
		await runToolchainSelfTest(compiler, clangd, flags, options.reportProgress ?? (() => undefined), async (file, samples, report) => {
			const result = await vscode.commands.executeCommand<{ success: boolean; reason?: string; detail?: string }>('judger.selfTestEnvironment', {
				sourcePath: file, samples,
				reportProgress: (event: { type: string; text?: string; index?: number; input?: string; expected?: string; actual?: string; pass?: boolean }) => {
					if (event.type === 'compilerOutput') { report(event.text ?? ''); }
					if (event.type === 'sample') {
						report(localizeFormat('Judger 样例 {0}：输入 {1}，期望 {2}，实际 {3}，{4}', (event.index ?? 0) + 1, event.input?.trim(), event.expected?.trim(), event.actual?.trim(), event.pass ? localize('通过') : localize('失败')));
					}
				}
			});
			if (!result?.success) { throw new Error(localizeFormat('Judger 自检失败：{0}', result?.reason === 'compile' ? localize('编译失败') : result?.reason === 'judge' ? localize('错误答案未被正确识别') : localize('样例运行或判题失败')) + (result?.detail ? `\n${result.detail}` : '')); }
			report(localize('Judger 编译、样例通过与错误答案识别检查均通过。'));
		});
		return { success: true, message: localize('环境已就绪，自测通过。') };
	} catch (error) {
		return { success: false, message: localizeFormat('环境自测失败：{0}', localize(error instanceof Error ? error.message : String(error))) };
	}
}

async function installToolchainStage(context: vscode.ExtensionContext, options: SetupEnvironmentOptions = {}): Promise<ToolchainInstallResult> {
	const preset = await loadPreset(context);
	const source = selectDownloadSource(preset, options.sourceId);
	const stage = typeof options.stage === 'string' && options.stage ? options.stage : 'toolchain';
	return runInstallerStage(
		context,
		source,
		stage,
		message => options.reportProgress?.(message)
	);
}

function selectDownloadSource(preset: PlatformPreset, sourceId: unknown): DownloadSource | undefined {
	const available = preset.downloadSources?.filter(source => !source.unavailable) ?? [];
	if (typeof sourceId === 'string') {
		return available.find(source => source.id === sourceId);
	}
	return available.find(source => source.id === 'tuna') ?? available[0];
}

async function runInstallerStage(context: vscode.ExtensionContext, source: DownloadSource | undefined, stage: string, reportProgress: (message: string) => void): Promise<ToolchainInstallResult> {
	const toolchainRoot = getToolchainRoot(context);
	const installer = loadPlatformInstaller(context);
	const assets = stage === 'toolchain' ? installer.getPortableAssets?.({ toolchainRoot, source, stage, locale: vscode.env.language }) : undefined;
	if (assets?.length) {
		const { installPortableAssets } = await import('./portableToolchainInstaller');
		const options = { appRoot: vscode.env.appRoot, toolchainRoot, assets, reportProgress, onHardlinkError: process.platform === 'win32' ? () => chooseHardlinkRecovery(context) : undefined };
		let result = await installPortableAssets(options);
		while (result.relocateTo) {
			const root = result.relocateTo;
			result = await installPortableAssets({ ...options, toolchainRoot: root });
			if (result.success) {
				await portableToolchain.saveRoot(path.join(context.globalStorageUri.fsPath, 'toolchains'), root);
			}
		}
		if (!result.success || !installer.createProcess) {
			return result;
		}
	}
	if (!installer.createProcess) {
		return { success: false, message: localize('没有可用的编译环境安装程序。') };
	}
	let processDefinition: ReturnType<NonNullable<PlatformInstaller['createProcess']>>;
	try {
		processDefinition = installer.createProcess({ toolchainRoot, source, stage, locale: vscode.env.language });
	} catch (error) {
		return { success: false, message: localizeFormat('编译环境准备失败：{0}', error instanceof Error ? error.message : String(error)) };
	}
	reportProgress(`Preparing ${processDefinition.displayName}${source ? ` via ${source.id}` : ''}…`);
	return new Promise(resolve => {
		const child = spawn(processDefinition.executable, processDefinition.args, { windowsHide: true });
		const onData = (data: Buffer) => {
			for (const line of data.toString().split(/\r?\n/)) {
				if (line.trim()) {
					reportProgress(line.trim());
				}
			}
		};
		child.stdout?.on('data', onData);
		child.stderr?.on('data', onData);
		child.on('error', error => resolve({ success: false, message: error.message }));
		child.on('close', code => resolve(code === 0
			? { success: true, message: 'Toolchain download completed.' }
			: { success: false, message: `Toolchain installer exited with code ${code ?? 'unknown'}.` }));
	});
}

async function offerInstaller(context: vscode.ExtensionContext, preset: PlatformPreset, compilerMissing: boolean, clangdMissing: boolean, repair = false): Promise<void> {
	const missingTools = [
		compilerMissing ? (process.platform === 'darwin' ? 'Homebrew GCC' : 'g++') : undefined,
		clangdMissing ? 'clangd' : undefined
	].filter((tool): tool is string => !!tool);
	const choice = await vscode.window.showWarningMessage(
		localizeFormat('未检测到 {0}。{1}。安装命令会在集成终端中运行，可能需要管理员权限。', missingTools.join(` ${localize('和')} `), localize(preset.installDescription)),
		{ modal: true },
		localize('安装并修复'),
		localize('暂不处理')
	);
	if (choice === localize('安装并修复')) {
		const toolchainRoot = getToolchainRoot(context);
		const source = selectDownloadSource(preset, undefined);
		const installer = loadPlatformInstaller(context);
		if (installer.getPortableAssets || !installer.createCommand) {
			const restartLabel = localize('立即重新启动设置');
			const restart = await vscode.window.showInformationMessage(
				localize('便携工具链由开箱配置页下载。请重新启动开箱配置以完成下载。'),
				restartLabel
			);
			if (restart === restartLabel) {
				await rerunFirstRunSetup(repair);
			}
			return;
		}
		const installCommand = process.platform === 'darwin'
			? `${installer.createCommand({ toolchainRoot, source, stage: 'xcode', locale: vscode.env.language })}; ${installer.createCommand({ toolchainRoot, source, stage: 'homebrew', locale: vscode.env.language })}; ${installer.createCommand({ toolchainRoot, source, stage: 'toolchain', locale: vscode.env.language })}`
			: installer.createCommand({ toolchainRoot, source, stage: 'toolchain', locale: vscode.env.language });
		const terminal = vscode.window.createTerminal('ShortestPath IDE Toolchain Setup');
		terminal.show();
		terminal.sendText(installCommand, true);
	}
}

async function updateGlobalSettings(settings: Record<string, unknown>): Promise<void> {
	await updateScopedSettings(vscode.workspace.getConfiguration(undefined, null), settings, vscode.ConfigurationTarget.Global);
}

async function updateScopedSettings(configuration: vscode.WorkspaceConfiguration, settings: Record<string, unknown>, target: vscode.ConfigurationTarget): Promise<void> {
	for (const [key, value] of Object.entries(settings)) {
		// Compare only explicit user settings. An inherited default still needs
		// writing, and a remote window may combine local and remote user values.
		if (target === vscode.ConfigurationTarget.Global && !vscode.env.remoteName && value !== undefined &&
			JSON.stringify(configuration.inspect(key)?.globalValue) === JSON.stringify(value)) {
			continue;
		}
		await configuration.update(key, value, target);
	}
}

function getGlobalFileExcludes(): Record<string, boolean> {
	return vscode.workspace.getConfiguration('files', null).inspect<Record<string, boolean>>('exclude')?.globalValue ?? {};
}

function hasShortestPathHiddenFiles(): boolean {
	const excludes = vscode.workspace.getConfiguration('files', null).get<Record<string, boolean>>('exclude') ?? {};
	return Object.keys(shortestPathHiddenFiles).some(pattern => excludes[pattern] === true);
}

function addMissingShortestPathFileExcludes(excludes: Record<string, boolean>): Record<string, boolean> {
	const updatedExcludes = { ...excludes };
	for (const [pattern, excluded] of Object.entries(shortestPathHiddenFiles)) {
		if (!Object.hasOwn(updatedExcludes, pattern)) {
			updatedExcludes[pattern] = excluded;
		}
	}
	return updatedExcludes;
}

async function ensureShortestPathFileExcludes(): Promise<void> {
	const excludes = getGlobalFileExcludes();
	const updatedExcludes = addMissingShortestPathFileExcludes(excludes);
	if (Object.keys(updatedExcludes).length === Object.keys(excludes).length) {
		return;
	}
	await vscode.workspace.getConfiguration('files', null).update('exclude', updatedExcludes, vscode.ConfigurationTarget.Global);
}

async function toggleHiddenFiles(): Promise<void> {
	const excludes = { ...getGlobalFileExcludes() };
	if (hasShortestPathHiddenFiles()) {
		for (const pattern of Object.keys(shortestPathHiddenFiles)) {
			delete excludes[pattern];
		}
	} else {
		Object.assign(excludes, shortestPathHiddenFiles);
	}
	await vscode.workspace.getConfiguration('files', null).update('exclude', excludes, vscode.ConfigurationTarget.Global);
}

function pathExists(file: string): Promise<boolean> {
	return fs.promises.stat(file).then(() => true, () => false);
}

async function findFirstExecutable(candidates: readonly string[]): Promise<string | undefined> {
	for (const candidate of candidates) {
		if (path.isAbsolute(candidate) && await pathExists(candidate)) {
			return candidate;
		}
		const located = await locateOnPath(candidate);
		if (located) {
			return located;
		}
	}
	return undefined;
}

async function findPreferredCompiler(candidates: readonly string[]): Promise<string | undefined> {
	if (process.platform !== 'darwin') {
		return findFirstExecutable(candidates);
	}

	const brew = await locateOnPath('brew');
	const directories = ['/opt/homebrew/bin', '/usr/local/bin'];
	if (brew) {
		const prefix = await getHomebrewGccPrefix(brew);
		if (prefix) {
			// Prefer the executable that Homebrew exposes on PATH (`which g++-16`).
			// clangd's query-driver matching is path-sensitive, while the formula
			// prefix is an additional symlink that can differ from user config.
			directories.push(path.join(prefix, 'bin'));
		}
	}

	const matches = await Promise.all(directories.map(async directory => {
		try {
			return (await fs.promises.readdir(directory))
				.filter(name => /^g\+\+-\d+$/.test(name))
				.map(name => path.join(directory, name));
		} catch {
			return [];
		}
	}));
	// Check candidates in preference order, stopping at the first intact symlink.
	for (const candidate of matches.flat().sort((left, right) => getGccVersion(right) - getGccVersion(left))) {
		if (await pathExists(candidate)) { return candidate; }
	}
	// macOS ships /usr/bin/g++ as an Apple Clang compatibility wrapper. It is a
	// usable fallback, but diagnostics and the setup warning make that explicit.
	return findFirstExecutable(['/usr/bin/g++', '/usr/bin/clang++', 'g++', 'clang++']);
}

function getHomebrewGccPrefix(brew: string): Promise<string | undefined> {
	return new Promise(resolve => execFile(brew, ['--prefix', 'gcc'], { windowsHide: true }, (error, stdout) => resolve(error ? undefined : stdout.trim() || undefined)));
}

function getGccVersion(candidate: string): number {
	return Number(/g\+\+-(\d+)$/.exec(candidate)?.[1] ?? 0);
}

function isAppleClang(compiler: string): Promise<boolean> {
	return new Promise(resolve => execFile(compiler, ['--version'], { windowsHide: true }, (error, stdout, stderr) => {
		resolve(!error && /apple clang/i.test(`${stdout}\n${stderr}`));
	}));
}

function locateOnPath(command: string): Promise<string | undefined> {
	const locator = process.platform === 'win32' ? 'where.exe' : 'which';
	return new Promise(resolve => {
		execFile(locator, [command], { windowsHide: true }, (error, stdout) => {
			const result = error ? undefined : stdout.split(/\r?\n/, 1)[0]?.trim();
			resolve(result || undefined);
		});
	});
}
