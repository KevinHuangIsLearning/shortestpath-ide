/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { localize, localizeFormat, localizeWebviewHtml } from './localization';
import { getSystemFonts } from './systemFonts';
import { codeFontDetectionScript } from './fontSelection';
import { getCppSnippetsHtml, type SnippetEntry, type SnippetsState } from './snippetsView';
import { defaultCppTemplate, type PreviewToken } from './firstRunPreview';
import { installBundledCppSnippets } from './bundledSnippets';
import { withBundledCodeFont } from './bundledFont';
import { withCompilerPathFlags } from './compilerRuntime';
import { templateEditorLayoutScript } from './templateEditor';
import { settingsSwitchStyles } from './settingsAppearance';
import { SettingsNavigation, type SettingsPageHost } from './settingsNavigation';
import { ensureGlobalCppFormatConfig } from './cppFormatting';

export type CppStandard = 'c++11' | 'c++14' | 'c++17' | 'c++20' | 'c++23';

export type ThemeOption = {
	id: string;
	label: string;
};

export const defaultCompilerFlags = '-std=c++23 -O2 -g -Wall -Wextra -DDEBUG';
const fontPreviewSource = [
	'#include <bits/stdc++.h>',
	'',
	'int main() {',
	'  auto valid = [](int x) -> bool {',
	'    return x >= 0 && x <= 10 && x != 5;',
	'  };',
	'  for (int i = 0; i <= 10; ++i) {',
	'    if (valid(i) || i == 5) {',
	'      std::cout << i << " => OK\\n";',
	'    }',
	'  }',
	'}',
].join('\n');

type SimpleSettingsState = {
	fontFamily: string;
	fontLigatures: boolean;
	fontSize: number;
	tabSize: number;
	autoFormat: boolean;
	cppStandard: CppStandard;
	compilerFlags: string;
	cppTemplate: string;
	clangdVariableTypeHints: boolean;
	errorLensEnabled: boolean;
	executableCleanupEnabled: boolean;
	executableCleanupDelaySeconds: number;
	colorTheme: string;
	compactMode: boolean;
	windowMaterial: 'auto' | 'on' | 'off';
	autoDetectColorScheme: boolean;
	autoSave: string;
	displayLanguage: string;
	useExtensionMarketplace: boolean;
	atcoderBetterEnabled: boolean;
	codeforcesBetterEnabled: boolean;
	browserDarkReaderMode: 'off' | 'on' | 'auto';
	notesDefaultWebsite: string;
	browserDarkReaderDetectDarkTheme: boolean;
	browserDarkReaderExcludedHosts: string[];
	shortestPathImportCategoryEnabled: boolean;
	shortestPathCppSubmissionLanguage: string;
	defaultSubmitMethod: string;
	themes: ThemeOption[];
};

// A compact support action sits in the settings header. Dismissing it hides
// the action for a week; the deadline is persisted so
// it survives window reloads and restarts.
const buyMeACoffeeUrl = 'https://kevinhuang.feishu.cn/wiki/Z6a6w3M9riOFXXkXLAoc1G7inJd';
const buyMeACoffeeDismissedUntilKey = 'shortestpath.buyMeACoffee.dismissedUntil';
const buyMeACoffeeHideDuration = 7 * 24 * 60 * 60 * 1000;

function isBuyMeACoffeeVisible(context: vscode.ExtensionContext): boolean {
	const dismissedUntil = context.globalState.get<unknown>(buyMeACoffeeDismissedUntilKey);
	return typeof dismissedUntil !== 'number' || !Number.isFinite(dismissedUntil) || Date.now() >= dismissedUntil;
}

async function openBuyMeACoffeePage(): Promise<void> {
	try {
		await vscode.window.openBrowserTab(buyMeACoffeeUrl, { viewColumn: vscode.ViewColumn.Active, preserveFocus: false });
	} catch (error) {
		void vscode.window.showErrorMessage(localizeFormat('无法打开支持页面：{0}', error instanceof Error ? error.message : String(error)));
	}
}

// The documentation entry opens the ShortestPath IDE user guide in the
// system browser.
const documentationUrl = 'https://kevinhuang.feishu.cn/wiki/LLBBwJQQGil2NnkJXWxcAeaLndd';

async function openDocumentationPage(): Promise<void> {
	try {
		await vscode.env.openExternal(vscode.Uri.parse(documentationUrl));
	} catch (error) {
		void vscode.window.showErrorMessage(localizeFormat('无法打开文档页面：{0}', error instanceof Error ? error.message : String(error)));
	}
}

let snippetsPanel: vscode.WebviewPanel | undefined;
let settingsPanel: vscode.WebviewPanel | undefined;

export function registerSimpleSettings(context: vscode.ExtensionContext): void {
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.openSettings', () => openSimpleSettings(context)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.configureCppSnippets', () => openCppSnippets(context)));
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.configureAutoFormat', () => openAutoFormatSettings(context)));
}

function defaultLanguageSnippets(language: string): string {
	return `{
	// Place your snippets for ${language} here. Each snippet is defined under a snippet name and has a prefix, body and
	// description. The prefix is what is used to trigger the snippet and the body will be expanded and inserted. Possible variables are:
	// $1, $2 for tab stops, $0 for the final cursor position, and \${1:label}, \${2:another} for placeholders. Placeholders with the
	// same ids are connected.
	// Example:
	// "Print to console": {
	// \t"prefix": "log",
	// \t"body": [
	// \t\t"console.log('$1');",
	// \t\t"$2"
	// \t],
	// \t"description": "Log output to console"
	// }
	//
	// You can also restrict snippets to specific files using include/exclude patterns:
	// "Test snippet": {
	// \t"prefix": "test",
	// \t"body": "test('$1', () => {\\n\\t$0\\n});",
	// \t"include": ["**/*.test.ts", "*.spec.ts"],
	// \t"exclude": ["**/temp/*.ts"],
	// \t"description": "Insert test block"
	// }
}`;
}

async function getSnippetsFile(language: string): Promise<vscode.Uri> {
	const snippetsHome = await vscode.commands.executeCommand<string>('_shortestpath.snippetsHome');
	if (!snippetsHome) { throw new Error('Current profile snippets directory is unavailable'); }
	return vscode.Uri.joinPath(vscode.Uri.parse(snippetsHome), `${language}.json`);
}

export async function initializeCppSnippets(context: vscode.ExtensionContext): Promise<void> {
	await installBundledCppSnippets((await getSnippetsFile('cpp')).fsPath, context.extensionPath);
}

async function ensureSnippetsFile(context: vscode.ExtensionContext, language: string): Promise<vscode.Uri> {
	const snippetsFile = await getSnippetsFile(language);
	try {
		await vscode.workspace.fs.stat(snippetsFile);
	} catch {
		if (language === 'cpp') {
			await initializeCppSnippets(context);
			return snippetsFile;
		}
		await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(snippetsFile, '..'));
		await vscode.workspace.fs.writeFile(snippetsFile, Buffer.from(defaultLanguageSnippets(language), 'utf8'));
	}
	return snippetsFile;
}

function parseJsonc(text: string): unknown {
	let result = '';
	let inString = false;
	let escaping = false;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (inString) {
			result += character;
			if (escaping) {
				escaping = false;
			} else if (character === '\\') {
				escaping = true;
			} else if (character === '"') {
				inString = false;
			}
		} else if (character === '"') {
			inString = true;
			result += character;
		} else if (character === '/' && text[index + 1] === '/') {
			while (index < text.length && text[index] !== '\n') {
				index++;
			}
			result += '\n';
		} else if (character === '/' && text[index + 1] === '*') {
			index += 2;
			while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
				index++;
			}
			index++;
		} else {
			result += character;
		}
	}
	return JSON.parse(result);
}

async function readSnippets(context: vscode.ExtensionContext, language: string): Promise<SnippetEntry[]> {
	const snippetsFile = await ensureSnippetsFile(context, language);
	try {
		const parsed = parseJsonc(Buffer.from(await vscode.workspace.fs.readFile(snippetsFile)).toString('utf8'));
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return [];
		}
		return Object.entries(parsed).flatMap(([name, value]) => {
			if (!value || typeof value !== 'object' || Array.isArray(value)) {
				return [];
			}
			const snippet = value as Record<string, unknown>;
			const prefix = Array.isArray(snippet.prefix) ? snippet.prefix.join(', ') : snippet.prefix;
			const body = Array.isArray(snippet.body) ? snippet.body.join('\n') : snippet.body;
			return [{ name, prefix: typeof prefix === 'string' ? prefix : '', body: typeof body === 'string' ? body : '', description: typeof snippet.description === 'string' ? snippet.description : '', include: Array.isArray(snippet.include) ? snippet.include.join(', ') : '', exclude: Array.isArray(snippet.exclude) ? snippet.exclude.join(', ') : '' }];
		});
	} catch {
		void vscode.window.showWarningMessage(localizeFormat('无法读取 {0}.json。请检查 JSON 格式。', language));
		return [];
	}
}

async function writeSnippets(context: vscode.ExtensionContext, language: string, entries: readonly SnippetEntry[]): Promise<void> {
	const snippets: Record<string, Record<string, unknown>> = {};
	for (const entry of entries) {
		const baseName = entry.name.trim() || 'Untitled Snippet';
		let name = baseName;
		let suffix = 2;
		while (snippets[name]) {
			name = `${baseName} ${suffix++}`;
		}
		const snippet: Record<string, unknown> = { prefix: entry.prefix.trim(), body: entry.body.split('\n') };
		if (entry.description.trim()) { snippet.description = entry.description.trim(); }
		const include = entry.include.split(',').map(value => value.trim()).filter(Boolean);
		if (include.length) { snippet.include = include; }
		const exclude = entry.exclude.split(',').map(value => value.trim()).filter(Boolean);
		if (exclude.length) { snippet.exclude = exclude; }
		snippets[name] = snippet;
	}
	await vscode.workspace.fs.writeFile(await ensureSnippetsFile(context, language), Buffer.from(`${JSON.stringify(snippets, undefined, '\t')}\n`, 'utf8'));
}

async function openCppSnippets(context: vscode.ExtensionContext): Promise<void> {
	if (snippetsPanel) {
		snippetsPanel.reveal();
		return;
	}
	const language = 'cpp';
	const state: SnippetsState = { language, entries: await readSnippets(context, language) };
	const panel = vscode.window.createWebviewPanel('shortestpath.cppSnippets', localize('代码片段'), vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
	context.subscriptions.push(panel);
	snippetsPanel = panel;
	const disposables: vscode.Disposable[] = [];
	panel.onDidDispose(() => {
		if (snippetsPanel === panel) { snippetsPanel = undefined; }
		for (const disposable of disposables) { disposable.dispose(); }
	}, undefined, context.subscriptions);
	let saves = Promise.resolve();
	let snippetEditorLayouts = Promise.resolve();
	const snippetEditorSources = new Map<number, string>();
	disposables.push(panel.webview.onDidReceiveMessage(async message => {
		if (message?.type === 'save' && message.language === language && Array.isArray(message.entries)) {
			saves = saves.then(async () => {
				await writeSnippets(context, language, message.entries as SnippetEntry[]);
				await panel.webview.postMessage({ type: 'saved', revision: message.revision });
			}).catch(async error => {
				await panel.webview.postMessage({ type: 'saved', revision: message.revision, error: localizeFormat('无法保存模板：{0}', String(error)) });
			});
		} else if (message?.type === 'snippetEditorLayout' && typeof message.selectionRevision === 'number') {
			if (typeof message.source === 'string') {
				snippetEditorSources.set(message.selectionRevision, message.source);
			}
			snippetEditorLayouts = snippetEditorLayouts.then(async () => {
				const source = snippetEditorSources.get(message.selectionRevision) ?? message.source;
				const snapshot = await vscode.commands.executeCommand<{ selectionRevision: number; contentRevision: number; source: string } | undefined>(
					'_shortestpath.layoutSnippetEditor', message.bounds, message.selectionRevision, source
				);
				if (snapshot) {
					snippetEditorSources.delete(snapshot.selectionRevision);
					await panel.webview.postMessage({ type: 'snippetBodySnapshot', ...snapshot });
				}
			}).catch(error => console.error('Failed to update the C++ snippet editor', error));
		} else if (message?.type === 'confirmDelete' && message.language === language && typeof message.name === 'string' && typeof message.requestId === 'number') {
			const deleteLabel = localize('删除模板');
			const action = await vscode.window.showWarningMessage(
				localizeFormat('确定删除模板“{0}”吗？删除后会立即保存到 {1}.json。', message.name || localize('未命名模板'), message.language),
				{ modal: true },
				deleteLabel
			);
			await panel.webview.postMessage({ type: action === deleteLabel ? 'deleteConfirmed' : 'deleteCancelled', language, requestId: message.requestId });
		}
	}));
	panel.webview.html = withBundledCodeFont(localizeWebviewHtml(getCppSnippetsHtml(state, {
		title: localize('代码模板'), list: localize('模板列表'), add: localize('新建模板'), delete: localize('删除模板'),
		unnamed: localize('未命名模板'), newSnippet: localize('新模板'), prefixUnset: localize('尚未设置触发前缀'), prefixLabel: localize('触发：'),
		name: localize('模板名称'), description: localize('说明（可选）'), prefix: localize('触发前缀'), body: localize('模板内容'),
		intro: localize('更改会自动保存。输入触发前缀，可在 C++ 文件中展开模板。'), empty: localize('还没有模板。点击左侧 ＋ 新建一个。'),
		saving: localize('正在保存…'), saved: localize('已自动保存')
	})), panel.webview, context.extensionUri);
}

type AutoFormatState = {
	enabled: boolean;
	basedOnStyle: string;
	allowShortIfStatementsOnASingleLine: string;
	allowShortLoopsOnASingleLine: boolean;
	allowShortBlocksOnASingleLine: boolean;
	allowShortFunctionsOnASingleLine: string;
	columnLimit: number;
	indentWidth: number;
	tabWidth: number;
	useTab: string;
	accessModifierOffset: number;
	breakBeforeBraces: string;
	alwaysBreakTemplateDeclarations: string;
	pointerAlignment: string;
	spacesBeforeTrailingComments: number;
	separateDefinitionBlocks: string;
	standard: string;
};

const defaultAutoFormatState: AutoFormatState = {
	enabled: false,
	basedOnStyle: 'Google',
	allowShortIfStatementsOnASingleLine: 'AllIfsAndElse',
	allowShortLoopsOnASingleLine: true,
	allowShortBlocksOnASingleLine: true,
	allowShortFunctionsOnASingleLine: 'None',
	columnLimit: 0,
	indentWidth: 2,
	tabWidth: 2,
	useTab: 'Never',
	accessModifierOffset: -2,
	breakBeforeBraces: 'Attach',
	alwaysBreakTemplateDeclarations: 'No',
	pointerAlignment: 'Left',
	spacesBeforeTrailingComments: 4,
	separateDefinitionBlocks: 'Always',
	standard: 'Latest'
};

function readAutoFormatValue(content: string, key: string): string | undefined {
	const match = new RegExp(`^${key}:\\s*(.+?)\\s*(?:#.*)?$`, 'm').exec(content);
	return match?.[1]?.trim();
}

async function readAutoFormatState(configFile: vscode.Uri): Promise<AutoFormatState> {
	const tabSize = vscode.workspace.getConfiguration('editor', null).get<number>('tabSize') ?? 2;
	const state = { ...defaultAutoFormatState, indentWidth: tabSize, tabWidth: tabSize };
	state.enabled = vscode.workspace.getConfiguration('editor', null).get<boolean>('formatOnSave') === true
		&& vscode.workspace.getConfiguration('editor', null).get<boolean>('formatOnPaste') === true;
	try {
		const content = Buffer.from(await vscode.workspace.fs.readFile(configFile)).toString('utf8');
		const stringKeys = [
			'basedOnStyle', 'allowShortIfStatementsOnASingleLine', 'allowShortFunctionsOnASingleLine', 'useTab',
			'breakBeforeBraces', 'alwaysBreakTemplateDeclarations', 'pointerAlignment', 'separateDefinitionBlocks', 'standard'
		] as const;
		const yamlKeys: Record<typeof stringKeys[number], string> = {
			basedOnStyle: 'BasedOnStyle', allowShortIfStatementsOnASingleLine: 'AllowShortIfStatementsOnASingleLine',
			allowShortFunctionsOnASingleLine: 'AllowShortFunctionsOnASingleLine', useTab: 'UseTab',
			breakBeforeBraces: 'BreakBeforeBraces', alwaysBreakTemplateDeclarations: 'AlwaysBreakTemplateDeclarations',
			pointerAlignment: 'PointerAlignment', separateDefinitionBlocks: 'SeparateDefinitionBlocks', standard: 'Standard'
		};
		for (const key of stringKeys) { state[key] = readAutoFormatValue(content, yamlKeys[key]) ?? state[key]; }
		const numberKeys = ['columnLimit', 'indentWidth', 'tabWidth', 'accessModifierOffset', 'spacesBeforeTrailingComments'] as const;
		const numberYamlKeys: Record<typeof numberKeys[number], string> = {
			columnLimit: 'ColumnLimit', indentWidth: 'IndentWidth', tabWidth: 'TabWidth',
			accessModifierOffset: 'AccessModifierOffset', spacesBeforeTrailingComments: 'SpacesBeforeTrailingComments'
		};
		for (const key of numberKeys) {
			const value = Number(readAutoFormatValue(content, numberYamlKeys[key]));
			if (Number.isFinite(value)) { state[key] = value; }
		}
		const booleanKeys = ['allowShortLoopsOnASingleLine', 'allowShortBlocksOnASingleLine'] as const;
		const booleanYamlKeys: Record<typeof booleanKeys[number], string> = {
			allowShortLoopsOnASingleLine: 'AllowShortLoopsOnASingleLine', allowShortBlocksOnASingleLine: 'AllowShortBlocksOnASingleLine'
		};
		for (const key of booleanKeys) {
			const value = readAutoFormatValue(content, booleanYamlKeys[key]);
			if (value === 'true' || value === 'false') { state[key] = value === 'true'; }
		}
	} catch {
		// A missing .clang-format simply uses ShortestPath IDE's defaults.
	}
	return state;
}

function autoFormatString(value: unknown, allowed: readonly string[], fallback: string): string {
	return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

function autoFormatNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.floor(value))) : fallback;
}

function normalizeAutoFormatState(value: Partial<AutoFormatState>): AutoFormatState {
	return {
		enabled: value.enabled === true,
		basedOnStyle: autoFormatString(value.basedOnStyle, ['Google', 'LLVM', 'Chromium', 'Mozilla', 'WebKit'], 'Google'),
		allowShortIfStatementsOnASingleLine: autoFormatString(value.allowShortIfStatementsOnASingleLine, ['Never', 'WithoutElse', 'OnlyFirstIf', 'AllIfsAndElse'], 'AllIfsAndElse'),
		allowShortLoopsOnASingleLine: value.allowShortLoopsOnASingleLine !== false,
		allowShortBlocksOnASingleLine: value.allowShortBlocksOnASingleLine !== false,
		allowShortFunctionsOnASingleLine: autoFormatString(value.allowShortFunctionsOnASingleLine, ['None', 'InlineOnly', 'Empty', 'Inline', 'All'], 'None'),
		columnLimit: autoFormatNumber(value.columnLimit, 0, 0, 10000),
		indentWidth: autoFormatNumber(value.indentWidth, vscode.workspace.getConfiguration('editor').get<number>('tabSize') ?? 2, 1, 32),
		tabWidth: autoFormatNumber(value.tabWidth, vscode.workspace.getConfiguration('editor').get<number>('tabSize') ?? 2, 1, 32),
		useTab: autoFormatString(value.useTab, ['Never', 'ForIndentation', 'ForContinuationAndIndentation', 'Always'], 'Never'),
		accessModifierOffset: autoFormatNumber(value.accessModifierOffset, -2, -32, 32),
		breakBeforeBraces: autoFormatString(value.breakBeforeBraces, ['Attach', 'Linux', 'Mozilla', 'Stroustrup', 'Allman', 'Whitesmiths', 'GNU', 'WebKit', 'Custom'], 'Attach'),
		alwaysBreakTemplateDeclarations: autoFormatString(value.alwaysBreakTemplateDeclarations, ['No', 'Yes', 'MultiLine'], 'No'),
		pointerAlignment: autoFormatString(value.pointerAlignment, ['Left', 'Right', 'Middle'], 'Left'),
		spacesBeforeTrailingComments: autoFormatNumber(value.spacesBeforeTrailingComments, 4, 0, 100),
		separateDefinitionBlocks: autoFormatString(value.separateDefinitionBlocks, ['Leave', 'Never', 'Always'], 'Always'),
		standard: autoFormatString(value.standard, ['Auto', 'c++03', 'c++11', 'c++14', 'c++17', 'c++20', 'Latest'], 'Latest')
	};
}

function cppFormatDocument(lines: string[]): { start: number; end: number } | undefined {
	const documents: { start: number; end: number; language?: string }[] = [];
	let start = 0;
	for (let end = 0; end <= lines.length; end++) {
		if (end < lines.length && !/^(?:---|\.\.\.)(?:\s|$)/.test(lines[end])) { continue; }
		if (end > start || end === lines.length && !documents.length) {
			const content = lines.slice(start, end).join('\n');
			if (!content.trim() || /^\s*[^#\s]/m.test(content)) {
				documents.push({ start, end, language: readAutoFormatValue(content, 'Language')?.replace(/^['"]|['"]$/g, '') });
			}
		}
		start = end + 1;
	}
	return documents.find(document => document.language === 'Cpp') ?? documents.find(document => !document.language);
}

function updateAutoFormatContent(content: string, patch: Partial<AutoFormatState>): string {
	const state = normalizeAutoFormatState(patch);
	const eol = content.includes('\r\n') ? '\r\n' : '\n';
	const lines = content.split(/\r?\n/);
	const target = cppFormatDocument(lines);
	if (!target) {
		if (lines.at(-1) !== '') { lines.push(''); }
		lines.push('---', 'Language: Cpp', '');
	}
	const { start, end } = target ?? { start: lines.length - 2, end: lines.length - 1 };
	const added: string[] = [];
	for (const field of Object.keys(state) as (keyof AutoFormatState)[]) {
		if (field === 'enabled' || !Object.hasOwn(patch, field)) { continue; }
		const key = field[0].toUpperCase() + field.slice(1);
		const pattern = new RegExp(`^((?:${key}|"${key}"|'${key}'):)[ \\t]*([^#]*?)([ \\t]*(?:#.*)?)$`);
		const index = lines.findIndex((line, index) => index >= start && index < end && pattern.test(line));
		if (index < 0) { added.push(`${key}: ${state[field]}`); continue; }
		const [, prefix, previous, suffix] = pattern.exec(lines[index])!;
		// Only replace a scalar. Preserve user-authored YAML structures.
		if (!/^(?:[\w+.-]+|"[\w+.-]+"|'[\w+.-]+')$/.test(previous)) {
			throw new Error(`Cannot update non-scalar formatting rule ${key}.`);
		}
		lines[index] = `${prefix} ${state[field]}${suffix}`;
	}
	const insertAt = end > start && lines[end - 1] === '' ? end - 1 : end;
	lines.splice(insertAt, 0, ...added);
	return lines.join(eol);
}

async function openAutoFormatSettings(context: vscode.ExtensionContext, host?: SettingsPageHost): Promise<void> {
	const configFile = await ensureGlobalCppFormatConfig(context);
	const panel = host ?? vscode.window.createWebviewPanel('shortestpath.autoFormat', localize('格式化规则'), vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
	panel.webview.html = localizeWebviewHtml(getAutoFormatHtml(await readAutoFormatState(configFile)));
	panel.webview.onDidReceiveMessage(async message => {
		if (message?.type === 'save') {
			const patch = message.value as Partial<AutoFormatState> | undefined;
			if (!patch || typeof patch !== 'object') { return; }
			if (Object.keys(defaultAutoFormatState).some(key => key !== 'enabled' && Object.hasOwn(patch, key))) {
				const content = Buffer.from(await vscode.workspace.fs.readFile(configFile)).toString('utf8');
				const updated = updateAutoFormatContent(content, patch);
				if (updated !== content) { await vscode.workspace.fs.writeFile(configFile, Buffer.from(updated, 'utf8')); }
			}
			if (typeof patch.enabled === 'boolean') {
				const editor = vscode.workspace.getConfiguration('editor', null);
				await Promise.all([
					editor.update('formatOnSave', patch.enabled, vscode.ConfigurationTarget.Global),
					editor.update('formatOnPaste', patch.enabled, vscode.ConfigurationTarget.Global)
				]);
			}
		} else if (message?.type === 'openFile') {
			await vscode.window.showTextDocument(configFile, { preview: false });
		}
	});
}

function openSimpleSettings(context: vscode.ExtensionContext): void {
	if (settingsPanel) {
		settingsPanel.reveal();
		return;
	}
	let isSaving = false;
	let isDisposed = false;
	const panel = vscode.window.createWebviewPanel(
		'shortestpath.settings',
		localize('ShortestPath IDE 设置'),
		vscode.ViewColumn.Active,
		{ enableScripts: true, retainContextWhenHidden: true }
	);
	context.subscriptions.push(panel);
	settingsPanel = panel;
	let returnCategory = 'editor';
	let returnScroll = 0;
	let detailOpening = false;
	let pendingSave: Promise<void> = Promise.resolve();
	const mainHtml = () => withBundledCodeFont(localizeWebviewHtml(getHtml(getState(), isBuyMeACoffeeVisible(context), returnCategory, returnScroll)), panel.webview, context.extensionUri);
	const restore = () => {
		if (isDisposed) { return; }
		panel.webview.html = mainHtml();
		void getSystemFonts().then(value => { if (!isDisposed && !navigation.active) { void panel.webview.postMessage({ type: 'systemFonts', value }); } });
	};
	const navigation = new SettingsNavigation(panel.webview, (html, title) => decorateSettingsSubpage(html, mainHtml(), title, returnCategory), restore, () => panel.dispose());
	panel.webview.html = mainHtml();
	void getSystemFonts().then(async result => {
		if (isDisposed) {
			return;
		}
		try {
			const delivered = await panel.webview.postMessage({ type: 'systemFonts', value: result });
			if (!delivered && !isDisposed) {
				console.warn('ShortestPath settings webview did not accept the system font result.');
			}
		} catch (error) {
			if (!isDisposed) {
				console.warn('Failed to deliver system fonts to the ShortestPath settings webview.', error);
			}
		}
	});
	panel.webview.onDidReceiveMessage(async message => {
		if (message?.type === 'settingsHeaderAction') {
			if (message.action === 'openDocumentation') { await openDocumentationPage(); }
			else if (message.action === 'openBuyMeACoffee') { await openBuyMeACoffeePage(); }
			else if (message.action === 'dismissBuyMeACoffee') { await context.globalState.update(buyMeACoffeeDismissedUntilKey, Date.now() + buyMeACoffeeHideDuration); }
			else if (message.action === 'advanced') { await vscode.commands.executeCommand('workbench.action.openSettings2'); }
			return;
		}
		if (message?.type === 'settingsBack') {
			if (['editor', 'compiler', 'tools'].includes(message.category)) { returnCategory = message.category; returnScroll = 0; }
			await navigation.back(typeof message.category === 'string');
			return;
		}
		if (navigation.active || detailOpening) { return; }
		if (message?.type === 'save') {
			isSaving = true;
			try {
				pendingSave = pendingSave.catch(() => undefined).then(() => saveState(message.value));
				await pendingSave;
			} finally {
				isSaving = false;
			}
		} else if (message?.type === 'templateEditorLayout') {
			await vscode.commands.executeCommand('_shortestpath.layoutTemplateEditor', message.bounds, getState().cppTemplate);
		} else if (message?.type === 'toggleExtensionMarketplace' && typeof message.enabled === 'boolean') {
			if (message.enabled) {
				const enableLabel = localize('我已了解并启用');
				const action = await vscode.window.showWarningMessage(
					localize('Open VSX 是独立的第三方插件市场。其内容不由 ShortestPath IDE 审核、担保或提供支持；安装第三方扩展可能执行代码并访问你的工作区数据。'),
					{
						modal: true,
						detail: localize('启用后，你需要自行判断扩展的来源、权限、安全性与许可证，并承担相应风险。')
					},
					enableLabel
				);
				if (action !== enableLabel) {
					await panel.webview.postMessage({ type: 'state', value: getState() });
					return;
				}
			}
			await vscode.workspace.getConfiguration(undefined, null).update('shortestpath.useExtensionMarketplace', message.enabled, vscode.ConfigurationTarget.Global);
		} else if (message?.type === 'advanced') {
			await vscode.commands.executeCommand('workbench.action.openSettings2');
		} else if (message?.type === 'fontPreview' && typeof message.requestId === 'number') {
			try {
				const lines = await vscode.commands.executeCommand<PreviewToken[][]>('_shortestpath.cppPreviewTokens', fontPreviewSource);
				if (!lines) { throw new Error(localize('无法加载代码预览。')); }
				if (!isDisposed) {
					await panel.webview.postMessage({ type: 'fontPreview', requestId: message.requestId, lines });
				}
			} catch (error) {
				if (!isDisposed) {
					await panel.webview.postMessage({ type: 'fontPreview', requestId: message.requestId, error: localizeFormat('无法加载代码预览：{0}', String(error)) });
				}
			}
		} else if (message?.type === 'configureLocale') {
			await vscode.commands.executeCommand('workbench.action.configureLocale');
		} else if (message?.type === 'gettingStarted') {
			panel.dispose();
			await vscode.commands.executeCommand('shortestpath.openGettingStarted');
		} else if (message?.type === 'openDocumentation') {
			await openDocumentationPage();
		} else if (message?.type === 'autoFormat') {
			await openDetail(localize('格式化规则'), host => openAutoFormatSettings(context, host), message);
		} else if (message?.type === 'toolchainDiagnostics') {
			const { openToolchainDiagnostics } = await import('./toolchainDiagnostics');
			await openDetail(localize('编程环境检查'), host => openToolchainDiagnostics(context, host), message);
		} else if (message?.type === 'cphSettings') {
			const { openCphSettings } = await import('./cphSettings');
			await openDetail(localize('评测设置'), openCphSettings, message);
		} else if (message?.type === 'customSubmitScripts') {
			const { openPage } = await import('./browserScriptTester');
			await openDetail(localize('自定义提交脚本'), openPage, message);
		} else if (message?.type === 'checkForUpdates') {
			await panel.webview.postMessage({ type: 'checkForUpdatesStatus', status: 'checking' });
			try {
				const outcome = await vscode.commands.executeCommand<{ status: 'latest' | 'available' | 'failed'; version?: string; reason?: string }>('shortestpath.action.checkForUpdates', true);
				if (!outcome) {
					throw new Error(localize('更新检查命令未返回结果，可能是扩展尚未激活。'));
				}
				if (outcome.status === 'failed') {
					const message = localizeFormat('检查更新失败：{0}', outcome.reason ?? localize('未返回具体原因。'));
					console.error(message);
					void vscode.window.showErrorMessage(message);
					await panel.webview.postMessage({ type: 'checkForUpdatesStatus', status: 'failed', message });
					return;
				}
				const status = outcome.status;
				void vscode.window.showInformationMessage(outcome.status === 'latest'
					? localizeFormat('当前已是 ShortestPath IDE 最新版本（{0}）。', outcome.version ?? 'Unknown')
					: localizeFormat('发现 ShortestPath IDE 新版本（{0}），请查看更新窗口。', outcome.version ?? 'Unknown'));
				await panel.webview.postMessage({ type: 'checkForUpdatesStatus', status });
			} catch (error) {
				console.error('Failed to check for ShortestPath IDE updates.', error);
				const reason = error instanceof Error ? error.message : String(error);
				const message = localizeFormat('检查更新失败：{0}', reason);
				void vscode.window.showErrorMessage(message);
				await panel.webview.postMessage({ type: 'checkForUpdatesStatus', status: 'failed', message });
			}
		} else if (message?.type === 'buyMeACoffee') {
			await openBuyMeACoffeePage();
		} else if (message?.type === 'dismissBuyMeACoffee') {
			await context.globalState.update(buyMeACoffeeDismissedUntilKey, Date.now() + buyMeACoffeeHideDuration);
		}
	}, undefined, context.subscriptions);
	async function openDetail(title: string, render: (host: SettingsPageHost) => void | Promise<void>, message: { category?: string; scrollTop?: number }): Promise<void> {
		if (isDisposed || navigation.active || detailOpening) { return; }
		detailOpening = true;
		try {
			await pendingSave;
			if (isDisposed) { return; }
			returnCategory = ['editor', 'compiler', 'tools'].includes(message.category ?? '') ? message.category! : 'editor';
			returnScroll = typeof message.scrollTop === 'number' && Number.isFinite(message.scrollTop) ? Math.max(0, message.scrollTop) : 0;
			await vscode.commands.executeCommand('_shortestpath.flushTemplateEditor');
			await vscode.commands.executeCommand('_shortestpath.layoutTemplateEditor', { left: 0, top: 0, width: 0, height: 0, clipTop: 0, clipBottom: 0 }, getState().cppTemplate);
			await navigation.open(title, render);
		} finally { detailOpening = false; }
	}
	const configurationListener = vscode.workspace.onDidChangeConfiguration(event => {
		if (!isSaving && !navigation.active && (event.affectsConfiguration('editor.fontFamily')
			|| event.affectsConfiguration('editor.fontLigatures')
			|| event.affectsConfiguration('editor.fontSize')
			|| event.affectsConfiguration('editor.tabSize')
			|| event.affectsConfiguration('editor.formatOnSave')
			|| event.affectsConfiguration('editor.formatOnPaste')
			|| event.affectsConfiguration('judger.language.cpp.Args')
			|| event.affectsConfiguration('judger.language.cpp.Template')
			|| event.affectsConfiguration('judger.general.shortestPathImportCategoryEnabled')
			|| event.affectsConfiguration('c-cpp-compile-run.cpp-flags')
			|| event.affectsConfiguration('editor.inlayHints.enabled')
			|| event.affectsConfiguration('errorLens.enabled')
			|| event.affectsConfiguration('shortestpath.executableCleanupEnabled')
			|| event.affectsConfiguration('shortestpath.executableCleanupDelaySeconds')
			|| event.affectsConfiguration('workbench.colorTheme')
			|| event.affectsConfiguration('shortestpath.compactMode')
			|| event.affectsConfiguration('shortestpath.windowMaterial')
			|| event.affectsConfiguration('shortestpath.problemNotes.defaultWebsite')
			|| event.affectsConfiguration('window.autoDetectColorScheme')
			|| event.affectsConfiguration('files.autoSave')
			|| event.affectsConfiguration('shortestpath.useExtensionMarketplace')
			|| event.affectsConfiguration('shortestpath.ojbetter')
			|| event.affectsConfiguration('workbench.browser.darkReader'))) {
			void panel.webview.postMessage({ type: 'state', value: getState() });
		}
	});
	context.subscriptions.push(configurationListener);
	const themeListener = vscode.window.onDidChangeActiveColorTheme(() => {
		void panel.webview.postMessage({ type: 'refreshFontPreview' });
	});
	context.subscriptions.push(themeListener);
	panel.onDidDispose(() => {
		if (settingsPanel === panel) { settingsPanel = undefined; }
		isDisposed = true;
		navigation.dispose();
		configurationListener.dispose();
		themeListener.dispose();
	}, undefined, context.subscriptions);
}

function getState(): SimpleSettingsState {
	const editor = vscode.workspace.getConfiguration('editor', null);
	const files = vscode.workspace.getConfiguration('files', null);
	const workbench = vscode.workspace.getConfiguration('workbench', null);
	const windowConfiguration = vscode.workspace.getConfiguration('window', null);
	const cphFlags = vscode.workspace.getConfiguration('judger.language.cpp', null).get<string>('Args');
	const compileRunFlags = vscode.workspace.getConfiguration('c-cpp-compile-run', null).get<string>('cpp-flags');
	const compilerFlags = cphFlags || compileRunFlags || defaultCompilerFlags;
	const inlayHintsEnabled = editor.get<boolean | string>('inlayHints.enabled') ?? 'on';
	const errorLensEnabled = vscode.workspace.getConfiguration('errorLens', null).get<boolean>('enabled') ?? true;
	const executableCleanupEnabled = vscode.workspace.getConfiguration('shortestpath', null).get<boolean>('executableCleanupEnabled') ?? true;
	const executableCleanupDelaySeconds = vscode.workspace.getConfiguration('shortestpath', null).get<number>('executableCleanupDelaySeconds') ?? 60;
	const colorTheme = workbench.get<string>('colorTheme') ?? 'One Monokai';
	return {
		fontFamily: editor.get<string>('fontFamily') ?? '',
		fontLigatures: editor.get<boolean | string>('fontLigatures') === true || editor.get<boolean | string>('fontLigatures') === 'true',
		fontSize: editor.get<number>('fontSize') ?? 14,
		tabSize: editor.get<number>('tabSize') ?? 2,
		autoFormat: editor.get<boolean>('formatOnSave') === true && editor.get<boolean>('formatOnPaste') === true,
		cppStandard: findCppStandard(compilerFlags),
		compilerFlags,
		cppTemplate: vscode.workspace.getConfiguration('judger.language.cpp', null).get<string>('Template') ?? defaultCppTemplate,
		clangdVariableTypeHints: inlayHintsEnabled !== false && inlayHintsEnabled !== 'off',
		errorLensEnabled,
		executableCleanupEnabled,
		executableCleanupDelaySeconds,
		colorTheme,
		compactMode: vscode.workspace.getConfiguration('shortestpath', null).get<boolean>('compactMode') ?? false,
		windowMaterial: vscode.workspace.getConfiguration('shortestpath', null).get<SimpleSettingsState['windowMaterial']>('windowMaterial') ?? 'auto',
		autoDetectColorScheme: windowConfiguration.get<boolean>('autoDetectColorScheme') ?? false,
		autoSave: files.get<string>('autoSave') ?? 'off',
		displayLanguage: vscode.env.language,
		useExtensionMarketplace: vscode.workspace.getConfiguration('shortestpath', null).get<boolean>('useExtensionMarketplace') ?? false,
		atcoderBetterEnabled: vscode.workspace.getConfiguration('shortestpath.ojbetter', null).get<boolean>('atcoder') ?? true,
		codeforcesBetterEnabled: vscode.workspace.getConfiguration('shortestpath.ojbetter', null).get<boolean>('codeforces') ?? true,
		browserDarkReaderMode: workbench.get<SimpleSettingsState['browserDarkReaderMode']>('browser.darkReader.mode') ?? 'off',
		notesDefaultWebsite: vscode.workspace.getConfiguration('shortestpath.problemNotes', null).get<string>('defaultWebsite') ?? '',
		browserDarkReaderDetectDarkTheme: workbench.get<boolean>('browser.darkReader.detectDarkTheme') ?? true,
		browserDarkReaderExcludedHosts: workbench.get<string[]>('browser.darkReader.excludedHosts') ?? [],
		shortestPathImportCategoryEnabled: vscode.workspace.getConfiguration('judger.general', null).get<boolean>('shortestPathImportCategoryEnabled') ?? true,
		shortestPathCppSubmissionLanguage: vscode.workspace.getConfiguration('shortestpath.oj', null).get<string>('cppSubmissionLanguage') ?? 'cpp20',
		defaultSubmitMethod: vscode.workspace.getConfiguration('judger.general', null).get<string>('defaultSubmitMethod') ?? 'ask',
		themes: getThemeOptions(colorTheme)
	};
}

export function getThemeOptions(currentTheme: string): ThemeOption[] {
	const themes = new Map<string, string>([[currentTheme, currentTheme]]);
	for (const extension of vscode.extensions.all) {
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

export function applyCppStandard(flags: string, cppStandard: CppStandard): string {
	const withoutStandard = flags.replace(/(^|\s)-std=(?:gnu\+\+|c\+\+)\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
	return `-std=${cppStandard}${withoutStandard ? ` ${withoutStandard}` : ''}`;
}

async function saveState(value: Partial<SimpleSettingsState>): Promise<void> {
	if (typeof value.cppTemplate === 'string' && value.cppTemplate.length > 100_000) {
		throw new Error(localize('模版内容无效或过长。'));
	}
	const settings = vscode.workspace.getConfiguration(undefined, null);
	const updates: PromiseLike<void>[] = [];
	const update = (key: string, next: unknown) => {
		updates.push(settings.update(key, next, vscode.ConfigurationTarget.Global));
	};
	const set = <K extends keyof SimpleSettingsState>(field: K, key: string) => {
		if (Object.hasOwn(value, field)) { update(key, value[field]); }
	};
	const tabSize = value.tabSize;
	if (typeof tabSize === 'number' && Number.isInteger(tabSize) && tabSize >= 1 && tabSize <= 100 && tabSize !== settings.get<number>('editor.tabSize')) {
		update('editor.tabSize', tabSize);
		update('editor.insertSpaces', true);
		update('editor.detectIndentation', false);
	}
	set('fontFamily', 'editor.fontFamily');
	set('fontLigatures', 'editor.fontLigatures');
	if (typeof value.fontSize === 'number' && Number.isFinite(value.fontSize) && value.fontSize > 0) { update('editor.fontSize', value.fontSize); }
	set('autoFormat', 'editor.formatOnSave');
	set('autoFormat', 'editor.formatOnPaste');
	if (typeof value.compilerFlags === 'string' || isCppStandard(value.cppStandard)) {
		for (const [flagsKey, compilerKey] of [['judger.language.cpp.Args', 'judger.language.cpp.Command'], ['c-cpp-compile-run.cpp-flags', 'c-cpp-compile-run.cpp-compiler']]) {
			const flags = value.compilerFlags ?? settings.get<string>(flagsKey) ?? defaultCompilerFlags;
			update(flagsKey, withCompilerPathFlags(isCppStandard(value.cppStandard) ? applyCppStandard(flags, value.cppStandard) : flags, settings.get<string>(compilerKey) ?? ''));
		}
	}
	set('cppTemplate', 'judger.language.cpp.Template');
	if (typeof value.clangdVariableTypeHints === 'boolean') { update('editor.inlayHints.enabled', value.clangdVariableTypeHints ? 'on' : 'off'); }
	set('errorLensEnabled', 'errorLens.enabled');
	set('executableCleanupEnabled', 'shortestpath.executableCleanupEnabled');
	if (typeof value.executableCleanupDelaySeconds === 'number' && Number.isFinite(value.executableCleanupDelaySeconds)) {
		update('shortestpath.executableCleanupDelaySeconds', Math.max(0, Math.min(86_400, Math.floor(value.executableCleanupDelaySeconds))));
	}
	set('colorTheme', 'workbench.colorTheme');
	set('compactMode', 'shortestpath.compactMode');
	set('windowMaterial', 'shortestpath.windowMaterial');
	set('autoDetectColorScheme', 'window.autoDetectColorScheme');
	set('autoSave', 'files.autoSave');
	set('atcoderBetterEnabled', 'shortestpath.ojbetter.atcoder');
	set('codeforcesBetterEnabled', 'shortestpath.ojbetter.codeforces');
	set('browserDarkReaderMode', 'workbench.browser.darkReader.mode');
	if (typeof value.notesDefaultWebsite === 'string') {
		update('shortestpath.problemNotes.defaultWebsite', value.notesDefaultWebsite.trim());
	}
	set('browserDarkReaderDetectDarkTheme', 'workbench.browser.darkReader.detectDarkTheme');
	if (Array.isArray(value.browserDarkReaderExcludedHosts) && value.browserDarkReaderExcludedHosts.every(host => typeof host === 'string')) {
		update('workbench.browser.darkReader.excludedHosts', [...new Set(value.browserDarkReaderExcludedHosts.map(host => host.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean))]);
	}
	set('shortestPathImportCategoryEnabled', 'judger.general.shortestPathImportCategoryEnabled');
	set('shortestPathCppSubmissionLanguage', 'shortestpath.oj.cppSubmissionLanguage');
	set('defaultSubmitMethod', 'judger.general.defaultSubmitMethod');
	await Promise.all(updates);
}

export function isCppStandard(value: unknown): value is CppStandard {
	return value === 'c++11' || value === 'c++14' || value === 'c++17' || value === 'c++20' || value === 'c++23';
}

function decorateSettingsSubpage(html: string, parentHtml: string, title: string, category: string): string {
	const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
	const styles = [...parentHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]).join('\n');
	const sidebar = parentHtml.match(/<aside class="sidebar">[\s\S]*?<\/aside>/)?.[0] ?? '';
	const parentHeader = parentHtml.match(/<header class="settings-header">[\s\S]*?<\/header>/)?.[0] ?? '';
	const header = `<header class="settings-header detail-header"><button id="settingsBack" class="secondary" type="button" aria-label="${escape(localize('返回'))}">‹</button><h1>${escape(title)}</h1></header>`;
	const navigationScript = `<script>
function flushDetailSave() {
  if (typeof flushSettingsSave === 'function') {
    flushSettingsSave();
  } else if (typeof fields !== 'undefined' && typeof el === 'function') {
    clearTimeout(timer); vscode.postMessage({ type: 'save', value: Object.fromEntries(fields.map(id => [id, el(id).type === 'checkbox' ? el(id).checked : el(id).type === 'number' ? Number(el(id).value) : el(id).value])) });
  }
}
document.getElementById('settingsBack').onclick = () => { flushDetailSave(); vscode.postMessage({ type: 'settingsBack' }); };
['openDocumentation', 'openBuyMeACoffee', 'dismissBuyMeACoffee', 'advanced'].forEach(action => {
  const button = document.getElementById(action);
  if (button) button.onclick = event => { event.preventDefault(); vscode.postMessage({ type: 'settingsHeaderAction', action }); if (action === 'dismissBuyMeACoffee') document.getElementById('buyMeACoffee')?.remove(); };
});
document.querySelectorAll('.sidebar .category').forEach(button => {
  const active = button.dataset.category === ${JSON.stringify(category)};
  button.classList.toggle('active', active);
  if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  button.removeAttribute('aria-controls');
  button.onclick = () => { flushDetailSave(); vscode.postMessage({ type: 'settingsBack', category: button.dataset.category }); };
});
document.querySelectorAll('input[type="checkbox"]').forEach(input => {
  input.setAttribute('role', 'switch');
  const label = input.closest('.row')?.querySelector('label');
  if (label && !label.contains(input)) input.setAttribute('aria-label', label.textContent.trim());
});
document.querySelectorAll('.toggle').forEach(label => { [...label.childNodes].filter(node => node.nodeType === 3).forEach(node => node.remove()); });
document.addEventListener('click', event => { if (event.target.closest('#ojMapping, #vjudgeMapping')) flushDetailSave(); }, true);
</script>`;
	return html.replace('</head>', `<style>${styles}
.detail-layout { display: grid; grid-template-columns: 156px minmax(0, 760px); grid-template-rows: auto auto minmax(0, 1fr); gap: 24px; height: 100vh; max-width: 1010px; margin: auto; padding: 24px; box-sizing: border-box; }
.detail-layout > main { display: block; grid-column: 2; grid-row: 3; min-width: 0; min-height: 0; width: auto; height: auto; max-width: none; margin: 0; padding: 2px 4px 24px 2px; overflow: auto; }
.detail-layout > main > h1, .settings-sidebar { display: none; }
.detail-header { grid-column: 2; grid-row: 2; align-items: center; justify-content: flex-start; gap: 12px; }
.detail-header h1 { margin: 0; font-size: 18px; }
.detail-header button { min-width: 32px; font-size: 24px; line-height: 24px; padding: 0 8px; }
.detail-layout .sidebar { grid-column: 1; grid-row: 2 / 4; }
.detail-layout .card, .detail-layout .entry { border: 0; padding: 0; border-radius: var(--settings-group-radius); background: var(--settings-group-background); overflow: hidden; }
.detail-layout .card > h2 { margin: 16px; font-size: 14px; }
.detail-layout .row { grid-template-columns: minmax(0, 3fr) minmax(0, 7fr); border-bottom: 0; margin: 0; }
.detail-layout .toggle { justify-content: flex-end; }
.detail-layout input[type="checkbox"] { width: 36px; }
@media(max-width: 900px) { .detail-layout .row { grid-template-columns: minmax(0, 1fr); } }
@media(max-width: 600px) { .detail-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto minmax(0, 1fr); gap: 16px; padding: 16px; } .detail-layout .detail-header { grid-column: 1; grid-row: 3; } .detail-layout .sidebar { grid-row: 2; } .detail-layout > main { grid-column: 1; grid-row: 4; } }
</style></head>`).replace('<body>', `<body><div class="detail-layout">${parentHeader}${header}${sidebar}`).replace('</body>', `</div>${navigationScript}</body>`);
}

function getHtml(state: SimpleSettingsState, showBuyMeACoffee: boolean, initialCategory = 'editor', initialScroll = 0): string {
	const serializedState = JSON.stringify(state).replace(/</g, '\\u003c');
	const previewText = fontPreviewSource.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const advancedLink = '<a id="advanced" href="#">' + localize('高级设置') + '</a>';
	const description = localizeFormat('更改会自动保存。更多选项见{0}。', advancedLink);
	const buyMeACoffeeHtml = showBuyMeACoffee
		? '<div class="support-actions" id="buyMeACoffee">'
		+ '<button id="openBuyMeACoffee" class="header-action support-action" type="button" aria-label="Buy Me a Coffee" aria-describedby="supportTooltip"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h8v5a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3zM10.5 6h1.5a2 2 0 0 1 0 4h-1.5M4 1.5v2m3-2v2m3-2v2M1.5 14.5h10"/></svg><span id="supportTooltip" class="action-tooltip" role="tooltip"><strong>Buy Me a Coffee</strong><span>如果 ShortestPath IDE 对你有帮助，欢迎支持项目持续维护与更新。</span></span></button>'
		+ '<button id="dismissBuyMeACoffee" class="header-action dismiss-support" type="button" title="7 天内不再显示" aria-label="7 天内不再显示"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg></button>'
		+ '</div>'
		: '';
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<title>ShortestPath IDE 设置</title>
<style>
:root {
  --settings-control-radius: var(--vscode-cornerRadius-large, 8px);
  --settings-group-radius: var(--vscode-cornerRadius-xLarge, 12px);
  --settings-popover-radius: calc(var(--vscode-cornerRadius-xLarge, 12px) + 4px);
  --settings-action-radius: var(--vscode-cornerRadius-circle, 999px);
  --settings-separator: var(--vscode-editorWidget-border, var(--vscode-panel-border, transparent));
  --settings-group-background: color-mix(in srgb, var(--vscode-foreground) 4%, var(--vscode-editor-background));
  --settings-feedback-duration: 120ms;
  --settings-ease: cubic-bezier(.2, .8, .2, 1);
}
* { box-sizing: border-box; }
body { margin: 0; height: 100vh; overflow: hidden; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size, 13px); }
main { display: grid; grid-template-columns: 156px minmax(0, 760px); grid-template-rows: auto minmax(0, 1fr); column-gap: 24px; row-gap: 24px; height: 100vh; max-width: 1010px; margin: 0 auto; padding: 24px; }
.settings-header { grid-column: 1 / -1; grid-row: 1; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.settings-header h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
.settings-header p { margin: 0; color: var(--vscode-descriptionForeground); line-height: 1.6; }
.header-actions, .support-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.header-action { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; background: transparent; color: var(--vscode-foreground); border-radius: var(--settings-action-radius); }
.header-action:hover { background: var(--vscode-toolbar-hoverBackground); }
.header-action svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.25; stroke-linecap: round; stroke-linejoin: round; }
.dismiss-support { width: 24px; color: var(--vscode-descriptionForeground); }
.dismiss-support svg { width: 12px; height: 12px; }
.documentation-action { color: var(--vscode-textLink-foreground); background: color-mix(in srgb, var(--vscode-textLink-foreground) 12%, transparent); }
.support-action { color: var(--vscode-editorWarning-foreground); background: color-mix(in srgb, var(--vscode-editorWarning-foreground) 12%, transparent); }
.action-tooltip { display: none; position: absolute; top: calc(100% + 8px); right: 0; z-index: 10; width: 240px; max-width: calc(100vw - 32px); padding: 12px; border: 1px solid var(--vscode-editorHoverWidget-border); border-radius: var(--settings-popover-radius); background: var(--vscode-editorHoverWidget-background); color: var(--vscode-editorHoverWidget-foreground); font-size: 12px; line-height: 1.6; text-align: left; white-space: normal; pointer-events: none; box-shadow: 0 4px 12px var(--vscode-widget-shadow); }
.action-tooltip strong, .action-tooltip span { display: block; }
.action-tooltip strong { margin-bottom: 4px; }
.header-action:hover .action-tooltip, .header-action:focus-visible .action-tooltip { display: block; }
a { color: var(--vscode-textLink-foreground); text-decoration: none; }
a:hover { color: var(--vscode-textLink-activeForeground); text-decoration: underline; }
a:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
.sidebar { grid-column: 1; grid-row: 2; min-height: 0; overflow-y: auto; padding-right: 16px; border-right: 1px solid var(--settings-separator); }
.categories { display: grid; gap: 4px; }
.category { width: 100%; min-height: 32px; border: 1px solid transparent; border-radius: var(--settings-control-radius); padding: 8px 10px; color: var(--vscode-foreground); background: transparent; text-align: left; font: inherit; cursor: pointer; }
.category:hover { background: var(--vscode-list-hoverBackground); }
.category.active { color: var(--vscode-list-activeSelectionForeground); background: var(--vscode-list-activeSelectionBackground); border-color: var(--vscode-contrastActiveBorder, transparent); }
.settings-content { grid-column: 2; grid-row: 2; min-width: 0; min-height: 0; overflow-y: auto; padding: 2px 4px 12px 2px; }
h2 { font-size: 18px; font-weight: 600; margin: 0 0 20px; }
h3 { font-size: 13px; font-weight: 500; color: var(--vscode-descriptionForeground); margin: 0 4px 8px; }
.card { border: 0; padding: 0; margin: 0 0 24px; }
.row { position: relative; display: grid; grid-template-columns: minmax(160px, 1fr) minmax(0, 1fr); gap: 20px; align-items: center; padding: 14px 16px; background: var(--settings-group-background); }
.row + .row::after { content: ''; position: absolute; top: 0; left: 16px; right: 16px; height: 1px; background: var(--settings-separator); pointer-events: none; }
.row > select, .row > button { justify-self: end; width: auto; min-width: min(140px, 100%); }
.disclosure-row { width: 100%; text-align: left; color: var(--vscode-foreground); border: 0; border-radius: 0; }
.disclosure-row:hover { background: var(--vscode-list-hoverBackground); }
.disclosure-row > span:last-child { justify-self: end; color: var(--vscode-descriptionForeground); font-size: 22px; }
.disclosure-row .hint { display: block; }
.card > h3 + .row { border-top-left-radius: var(--settings-group-radius); border-top-right-radius: var(--settings-group-radius); }
.row:last-child { border-bottom: 0; border-bottom-left-radius: var(--settings-group-radius); border-bottom-right-radius: var(--settings-group-radius); }
.row > div { min-width: 0; }
label { font-weight: 400; }
.hint { color: var(--vscode-descriptionForeground); font-size: 12px; line-height: 1.6; margin-top: 4px; }
input, select, textarea { max-width: 100%; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); border-radius: var(--settings-control-radius); font: inherit; }
input, select { width: 100%; min-height: 30px; padding: 5px 9px; }
select { color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border-color: var(--vscode-dropdown-border, transparent); }
${settingsSwitchStyles}
.excluded-hosts { width: 100%; padding: 8px 10px; resize: vertical; }
.code-template { height: 360px; min-width: 0; background: var(--vscode-editor-background); border: 1px solid var(--settings-separator); border-radius: var(--settings-control-radius); overflow: hidden; }
.template-row { grid-template-columns: minmax(0, 1fr); align-items: stretch; }
.font-row { grid-template-columns: minmax(0, 3fr) minmax(0, 7fr); align-items: start; }
.font-preview { color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); border: 1px solid var(--settings-separator); border-radius: var(--settings-control-radius); font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size, 14px); font-weight: var(--vscode-editor-font-weight, normal); line-height: 1.6; margin: 12px 0 0; padding: 12px; white-space: pre; overflow-x: auto; }
.row.disabled { opacity: .6; }
.row.disabled input, .row.disabled select { cursor: not-allowed; }
.update-actions { display: grid; gap: 8px; }
.update-actions button { width: 100%; }
.inline-status { display: block; color: var(--vscode-descriptionForeground); font-size: 12px; }
.actions { display: flex; align-items: center; gap: 12px; margin-top: 24px; }
button { min-height: 30px; border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: var(--settings-action-radius); padding: 5px 12px; font: inherit; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); transition: background-color var(--settings-feedback-duration) var(--settings-ease), color var(--settings-feedback-duration) var(--settings-ease); }
button:hover:not(:disabled):not(.category):not(.header-action):not(.secondary):not(.disclosure-row) { background: var(--vscode-button-hoverBackground); }
button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
button.secondary:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground); }
button:disabled { opacity: .5; cursor: default; }
#saved { color: var(--vscode-testing-iconPassed); }
[hidden] { display: none !important; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
body.vscode-high-contrast .row, body.vscode-high-contrast-light .row { outline: 1px solid var(--vscode-contrastBorder); outline-offset: -1px; }
body.vscode-reduce-motion { --settings-feedback-duration: 0ms; }
@media (prefers-reduced-motion: reduce) { :root { --settings-feedback-duration: 0ms; } }
@media (max-width: 900px) { .row { grid-template-columns: minmax(0, 1fr); gap: 8px; } }
@media (max-width: 600px) {
  main { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); gap: 16px; padding: 16px; }
  .settings-header { grid-column: 1; grid-row: 1; gap: 12px; }
  .settings-header h1 { font-size: 18px; }
  .sidebar { grid-column: 1; grid-row: 2; padding: 0 0 12px; border-right: 0; border-bottom: 1px solid var(--settings-separator); overflow: visible; }
  .categories { display: flex; flex-wrap: wrap; gap: 4px; }
  .category { width: auto; padding: 6px 10px; }
  .settings-content { grid-column: 1; grid-row: 3; }
  .row { padding: 12px; }
}
</style>
</head>
<body><main>
<header class="settings-header"><div><h1>ShortestPath IDE 设置</h1><p>${description}</p></div><div class="header-actions"><button id="openDocumentation" class="header-action documentation-action" type="button" aria-label="查看文档" aria-describedby="documentationTooltip"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v11M8 3C6 1.5 3.5 1.5 1.5 2.5v10C3.5 11.5 6 11.5 8 13c2-1.5 4.5-1.5 6.5-.5v-10C12.5 1.5 10 1.5 8 3z"/></svg><span id="documentationTooltip" class="action-tooltip" role="tooltip"><strong>查看文档</strong><span>在外部浏览器中查看 ShortestPath IDE 的功能说明与使用教程。</span></span></button>${buyMeACoffeeHtml}</div></header>
<aside class="sidebar"><nav class="categories" aria-label="设置分类"><button class="category active" data-category="editor" aria-current="page" aria-controls="settingsContent">编辑器</button><button class="category" data-category="compiler" aria-controls="settingsContent">编译器</button><button class="category" data-category="tools" aria-controls="settingsContent">工具</button></nav></aside>
<div class="settings-content" id="settingsContent" role="region" aria-labelledby="categoryTitle">
<h2 id="categoryTitle">编辑器</h2>
<section class="card" data-category="editor"><h3>字体</h3>
<div class="row font-row"><div><label for="fontFamily">代码字体</label><div class="hint">可使用内置字体 Fira Code，也可从系统字体中选择。</div></div><div id="fontControl" aria-busy="true"><select id="fontFamily" aria-describedby="fontLoadStatus"><option value="Fira Code">Fira Code</option></select><div id="fontLoadStatus" class="hint" role="status" aria-live="polite">正在读取系统字体，请稍候。</div><pre id="fontPreview" class="font-preview" data-i18n-ignore>${previewText}</pre><div id="fontPreviewStatus" class="hint" role="status"></div></div></div>
<div class="row"><div><label for="fontLigatures">字体连字</label><div id="fontLigaturesStatus" class="hint" role="status"></div></div><label class="toggle"><input id="fontLigatures" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="fontSize">字体大小</label></div><input id="fontSize" type="number" min="1" step="1"></div>
<div class="row"><div><label for="tabSize">缩进</label></div><input id="tabSize" type="number" min="1" max="100" step="1"></div>
</section>
<section class="card" data-category="editor"><h3>外观与保存</h3>
<div class="row"><div><label for="colorTheme">主题</label></div><select id="colorTheme"></select></div>
<div class="row"><div><label>显示语言</label><div class="hint">当前：<span id="displayLanguage"></span>。更改语言需要重新启动。</div></div><button id="configureLocale" class="secondary">切换显示语言</button></div>
<div class="row"><div><label for="compactMode">紧凑导航</label><div class="hint">缩窄左侧导航栏，为编辑区留出更多空间。</div></div><label class="toggle"><input id="compactMode" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="windowMaterial">毛玻璃</label><div class="hint">自动模式会根据设备表现调整。所有模式都遵循系统的辅助功能设置。</div><div class="hint">切换后若未生效，请重新打开 IDE 窗口。</div></div><select id="windowMaterial"><option value="auto">自动</option><option value="on">启用</option><option value="off">禁用</option></select></div>
<div class="row"><div><label for="autoDetectColorScheme">同步系统主题</label></div><label class="toggle"><input id="autoDetectColorScheme" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="autoSave">自动保存</label></div><select id="autoSave"><option value="off">关闭</option><option value="afterDelay">稍后保存</option><option value="onFocusChange">离开编辑区时保存</option><option value="onWindowChange">切换窗口时保存</option></select></div>
</section>
<section class="card" data-category="editor"><h3>编辑行为</h3>
<div class="row"><div><label for="autoFormat">自动格式化</label><div class="hint">保存文件或粘贴代码时自动整理格式。</div></div><label class="toggle"><input id="autoFormat" type="checkbox" role="switch"></label></div>
<button id="autoFormatSettings" class="row disclosure-row" type="button"><span><span>格式化规则</span><span class="hint">设置默认的缩进、换行和大括号样式。</span></span><span aria-hidden="true">›</span></button>
<div class="row"><div><label for="clangdVariableTypeHints">显示变量类型</label><div class="hint">在使用 auto 等写法时，在变量旁显示实际类型。</div></div><label class="toggle"><input id="clangdVariableTypeHints" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="errorLensEnabled">突出显示错误行</label><div class="hint">在代码行中直接显示错误和警告。</div></div><label class="toggle"><input id="errorLensEnabled" type="checkbox" role="switch"></label></div>
</section>
<section class="card" data-category="compiler" hidden><h3>编译与运行</h3>
<div class="row"><div><label for="cppStandard">C++ 版本</label></div><select id="cppStandard"><option>c++11</option><option>c++14</option><option>c++17</option><option>c++20</option><option>c++23</option></select></div>
<div class="row"><div><label for="compilerFlags">编译选项</label><div class="hint">用于评测和直接运行代码。</div></div><input id="compilerFlags" type="text"></div>
<div class="row"><div><label for="executableCleanupEnabled">自动删除编译产物</label><div class="hint">适用于评测和直接运行生成的程序。</div></div><label class="toggle"><input id="executableCleanupEnabled" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="executableCleanupDelaySeconds">生成文件保留时间</label><div class="hint">程序运行结束后保留多少秒。填 0 可立即删除。</div></div><input id="executableCleanupDelaySeconds" type="number" min="0" max="86400" step="1"></div>
</section>
<section class="card" data-category="compiler" hidden><h3>编程环境检查</h3>
<button id="toolchainDiagnostics" class="row disclosure-row" type="button"><span><span>编程环境检查</span><span class="hint">检查代码能否正常编译、运行和显示提示。</span></span><span aria-hidden="true">›</span></button>
</section>
<section class="card" data-category="tools" hidden><h3>新建文件</h3>
<div class="row template-row"><div><label id="cppTemplateLabel">默认代码模板</label><div class="hint">通过评测工具新建 C++ 文件时，会自动填入这段代码。</div></div><div id="cppTemplate" class="code-template" role="group" aria-labelledby="cppTemplateLabel" data-i18n-ignore></div></div>
</section>
<section class="card" data-category="tools" hidden><h3>提交与评测</h3>
<button id="cphSettings" class="row disclosure-row" type="button"><span><span>评测设置</span><span class="hint">设置题目下载、运行评测和提交方式。</span></span><span aria-hidden="true">›</span></button>
<button id="customSubmitScripts" class="row disclosure-row" type="button"><span><span>自定义提交脚本</span><span class="hint">为不同评测网站设置自动填写提交表单的脚本。</span></span><span aria-hidden="true">›</span></button>
<div class="row"><div><label for="shortestPathCppSubmissionLanguage">ShortestPath OJ 提交语言</label><div class="hint">“每次询问”会在 C++ 提交前选择 C++14 或 C++20。</div></div><select id="shortestPathCppSubmissionLanguage"><option value="ask">每次询问</option><option value="cpp14">C++14</option><option value="cpp20">C++20</option></select></div>
<div class="row"><div><label for="shortestPathImportCategoryEnabled">按题目分类存放</label><div class="hint">将 ShortestPath OJ 的新题目按分类放入专题文件夹，已有解答的位置不变。</div></div><label class="toggle"><input id="shortestPathImportCategoryEnabled" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="defaultSubmitMethod">Judger 默认提交方式</label><div class="hint">当原网站和 VJudge 都支持提交时，选择默认使用哪一个。</div></div><select id="defaultSubmitMethod"><option value="ask">每次询问</option><option value="vjudge">VJudge</option><option value="native">原评测网站</option></select></div>
</section>
<section class="card" data-category="tools" hidden><h3>内置浏览器</h3>
<div class="row"><div><label for="notesDefaultWebsite">速记默认网页</label><div class="hint">首次切到速记的网页视图时打开此网址。留空时从空白页开始。</div></div><input id="notesDefaultWebsite" type="text" placeholder="https://docs.new" spellcheck="false" data-i18n-ignore></div>
<div class="row"><div><label for="browserDarkReaderMode">网页深色模式</label><div class="hint">选择内置浏览器中的网页何时使用深色。</div></div><select id="browserDarkReaderMode"><option value="auto">跟随 IDE 主题</option><option value="on">始终开启</option><option value="off">关闭</option></select></div>
<div class="row"><div><label for="browserDarkReaderDetectDarkTheme">自动检测网页深色主题</label><div class="hint">保留网站自带的深色主题。</div></div><label class="toggle"><input id="browserDarkReaderDetectDarkTheme" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="browserDarkReaderExcludedHosts">保持原样的网站</label><div class="hint">每行填写一个网站，例如 www.example.com。请去掉 https:// 和后面的页面路径。</div></div><textarea class="excluded-hosts" id="browserDarkReaderExcludedHosts" rows="3" spellcheck="false" data-i18n-ignore></textarea></div>
<div class="row"><div><label for="atcoderBetterEnabled">AtCoder Better</label><div class="hint">在 AtCoder 页面启用额外的浏览功能。已打开的页面需要刷新。</div></div><label class="toggle"><input id="atcoderBetterEnabled" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="codeforcesBetterEnabled">Codeforces Better</label><div class="hint">在 Codeforces 页面启用额外的浏览功能。已打开的页面需要刷新。</div></div><label class="toggle"><input id="codeforcesBetterEnabled" type="checkbox" role="switch"></label></div>
</section>
<section class="card" data-category="tools" hidden><h3>应用管理</h3>
<div class="row"><div><label for="useExtensionMarketplace">使用插件市场</label><div class="hint">在插件页面浏览和安装插件。</div></div><label class="toggle"><input id="useExtensionMarketplace" type="checkbox" role="switch"></label></div><div class="row"><div><label>初始配置</label><div class="hint">检查编译环境，并设置编辑器、代码模板和保存位置。</div></div><button id="gettingStarted" class="secondary">打开引导</button></div><div class="row"><div><label>ShortestPath IDE 更新</label><div class="hint">有新版本时可前往下载。</div></div><div class="update-actions"><button id="checkForUpdates" class="secondary">检查更新</button><span id="checkForUpdatesStatus" class="inline-status" aria-live="polite"></span></div></div>
</section>
<div class="actions"><span id="saved" aria-live="polite"></span></div>
</div>
</main>
<script>
const vscode = acquireVsCodeApi();
const byId = id => document.getElementById(id);
let systemFonts = [];
let monospaceSystemFonts = [];
let fontLoadError = '';
let fontLoadComplete = false;
let fontDetectionInProgress = false;
let fontDetectionGeneration = 0;
let selectedFont = 'Fira Code';
let selectedCategory = ${JSON.stringify(initialCategory).replace(/</g, '\\u003c')};
const normalizeFont = font => font.trim().replace(/^['"]|['"]$/g, '');
${codeFontDetectionScript}
function selectCategory(category) {
  selectedCategory = category;
  document.querySelectorAll('section.card[data-category]').forEach(card => { card.hidden = card.dataset.category !== selectedCategory; });
  document.querySelectorAll('.category').forEach(button => {
    const active = button.dataset.category === selectedCategory;
    button.classList.toggle('active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
      byId('categoryTitle').textContent = button.textContent;
    } else {
      button.removeAttribute('aria-current');
    }
  });
  byId('settingsContent').scrollTop = 0;
}
function setPreview() {
  const preview = byId('fontPreview');
  preview.style.fontFamily = serializeFont(selectedFont);
  preview.style.fontVariantLigatures = byId('fontLigatures').checked ? 'normal' : 'none';
  const size = Number(byId('fontSize').value);
  if (Number.isFinite(size) && size > 0) preview.style.fontSize = size + 'px';
}
let fontPreviewRequest = 0;
function requestFontPreview() { byId('fontPreview').textContent = ${JSON.stringify(fontPreviewSource)}; vscode.postMessage({ type: 'fontPreview', requestId: ++fontPreviewRequest }); }
function applyFontPreview(message) {
  if (message.requestId !== fontPreviewRequest) return;
  if (message.error) { byId('fontPreviewStatus').textContent = message.error; return; }
  const preview = byId('fontPreview');
  preview.replaceChildren();
  message.lines.forEach((line, index) => {
    if (index) preview.append(document.createTextNode('\\n'));
    line.forEach(token => { const span = document.createElement('span'); span.textContent = token.text; span.style.cssText = token.style; preview.append(span); });
  });
  byId('fontPreviewStatus').textContent = '';
}

function addOptions(select, fonts, label) { const group = document.createElement('optgroup'); group.label = label; fonts.forEach(font => { const option = document.createElement('option'); option.value = font; option.textContent = font; option.style.fontFamily = serializeFont(font); group.append(option); }); select.append(group); }
async function supportsLigatures(font) {
  const stack = serializeFont(font);
  const size = 48;
  try { await document.fonts.load(size + 'px ' + stack); } catch (error) { }
  const probe = document.createElement('canvas');
  probe.width = 240; probe.height = 96;
  const context = probe.getContext('2d');
  if (!context) return false;
  context.font = size + 'px ' + stack;
  const composed = document.createElement('canvas');
  composed.width = probe.width; composed.height = probe.height;
  const composedContext = composed.getContext('2d');
  if (!composedContext) return false;
  composedContext.font = size + 'px ' + stack;
  const cell = composedContext.measureText('M').width;
  const probes = ['->', '=>', '>=', '<=', '!=', '==', ':=', '&&', '||', 'ffi'];
  for (let index = 0; index < probes.length; index++) {
    const text = probes[index];
    composedContext.clearRect(0, 0, composed.width, composed.height);
    for (let charIndex = 0; charIndex < text.length; charIndex++) {
      composedContext.fillText(text[charIndex], charIndex * cell, size);
    }
    context.clearRect(0, 0, probe.width, probe.height);
    context.fillText(text, 0, size);
    const singleData = context.getImageData(0, 0, probe.width, probe.height).data;
    const composedData = composedContext.getImageData(0, 0, composed.width, composed.height).data;
    let difference = 0;
    for (let pixel = 0; pixel < singleData.length; pixel += 4) {
      if (singleData[pixel] !== composedData[pixel] || singleData[pixel + 1] !== composedData[pixel + 1] || singleData[pixel + 2] !== composedData[pixel + 2] || singleData[pixel + 3] !== composedData[pixel + 3]) {
        difference++;
        if (difference > 8) return true;
      }
    }
  }
  return false;
}
let ligatureGeneration = 0;
async function updateLigatureSupport() {
  const generation = ++ligatureGeneration;
  const checkbox = byId('fontLigatures');
  const status = byId('fontLigaturesStatus');
  const row = checkbox.closest('.row');
  const supported = await supportsLigatures(selectedFont);
  if (generation !== ligatureGeneration) return;
  checkbox.disabled = !supported;
  row.classList.toggle('disabled', !supported);
  if (supported) {
    status.textContent = '';
    return;
  }
  if (checkbox.checked) checkbox.checked = false;
  setPreview();
  status.textContent = '当前字体不支持连字，无法启用。';
}
function fontSelect(font, fonts, label) {
  const select = document.createElement('select');
  addOptions(select, fonts, label);
  const hasFont = fonts.includes(font);
  if (!hasFont) {
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '当前代码字体不是等宽字体，请选择';
    placeholder.disabled = true;
    select.prepend(placeholder);
  }
  select.value = hasFont ? font : '';
  select.disabled = !fonts.length;
  select.style.fontFamily = serializeFont(font);
  return select;
}
function renderFonts() {
  const primary = byId('fontFamily');
  primary.replaceChildren();
  const status = byId('fontLoadStatus');
  const isLoading = !fontLoadComplete && !fontLoadError;
  byId('fontControl').setAttribute('aria-busy', String(isLoading));
  const fonts = ['Fira Code', ...monospaceSystemFonts.filter(font => font.toLowerCase() !== 'fira code')];
  const primarySelect = fontSelect(selectedFont, fonts, '内置及系统等宽字体');
  const primaryValue = primarySelect.value;
  [...primarySelect.children].forEach(child => primary.append(child));
  primary.value = primaryValue;
  primary.disabled = false;
  primary.style.fontFamily = serializeFont(selectedFont);
  if (!fontLoadComplete) {
    status.textContent = fontDetectionInProgress
      ? '正在检测 ' + systemFonts.length + ' 个系统字体中的等宽字体，请稍候。'
      : '正在读取系统字体，请稍候。';
    void updateLigatureSupport();
    return;
  }
  status.textContent = fontLoadError
    ? fontLoadError
    : !monospaceSystemFonts.length
      ? '未发现系统等宽字体，可使用内置 Fira Code。'
      : '已检测到 ' + monospaceSystemFonts.length + ' 个系统等宽字体。';
  void updateLigatureSupport();
}
async function applySystemFonts(result) {
  const generation = ++fontDetectionGeneration;
  systemFonts = result.fonts;
  monospaceSystemFonts = [];
  fontLoadError = result.error || '';
  fontLoadComplete = false;
  fontDetectionInProgress = false;
  if (fontLoadError || !systemFonts.length) {
    fontLoadComplete = true;
    renderFonts();
    return;
  }
  fontDetectionInProgress = true;
  renderFonts();
  try {
    const detectedFonts = await getMonospaceFonts(systemFonts);
    if (generation !== fontDetectionGeneration) return;
    monospaceSystemFonts = detectedFonts.sort((left, right) => codeFontPriority(left) - codeFontPriority(right) || left.localeCompare(right));
  } catch {
    if (generation !== fontDetectionGeneration) return;
    fontLoadError = '检测系统等宽字体时出现错误。';
  } finally {
    if (generation === fontDetectionGeneration) {
      fontDetectionInProgress = false;
      fontLoadComplete = true;
      renderFonts();
    }
  }
}
function apply(state) {
  const fonts = (state.fontFamily || '').split(',').map(normalizeFont).filter(Boolean);
  selectedFont = fonts[0] || 'Fira Code';
  byId('fontLigatures').checked = !!state.fontLigatures;
  byId('fontSize').value = state.fontSize;
  byId('tabSize').value = state.tabSize;
	byId('autoFormat').checked = !!state.autoFormat;
  byId('cppStandard').value = state.cppStandard;
	byId('shortestPathImportCategoryEnabled').checked = state.shortestPathImportCategoryEnabled;
	byId('shortestPathCppSubmissionLanguage').value = state.shortestPathCppSubmissionLanguage;
	byId('defaultSubmitMethod').value = state.defaultSubmitMethod;
  byId('compilerFlags').value = state.compilerFlags;
  byId('clangdVariableTypeHints').checked = !!state.clangdVariableTypeHints;
  byId('errorLensEnabled').checked = !!state.errorLensEnabled;
  byId('executableCleanupEnabled').checked = !!state.executableCleanupEnabled;
  byId('executableCleanupDelaySeconds').value = state.executableCleanupDelaySeconds;
  const theme = byId('colorTheme'); theme.replaceChildren();
  state.themes.forEach(item => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.label; theme.append(option); });
  theme.value = state.colorTheme;
	byId('displayLanguage').textContent = state.displayLanguage === 'zh-cn' ? '中文（简体）' : state.displayLanguage === 'en' ? 'English' : state.displayLanguage;
  byId('compactMode').checked = !!state.compactMode;
  byId('windowMaterial').value = state.windowMaterial;
  byId('autoDetectColorScheme').checked = !!state.autoDetectColorScheme;
  byId('autoSave').value = state.autoSave;
	byId('useExtensionMarketplace').checked = !!state.useExtensionMarketplace;
	byId('atcoderBetterEnabled').checked = !!state.atcoderBetterEnabled;
	byId('codeforcesBetterEnabled').checked = !!state.codeforcesBetterEnabled;
	byId('browserDarkReaderMode').value = state.browserDarkReaderMode ?? 'off';
	if (document.activeElement !== byId('notesDefaultWebsite')) {
		byId('notesDefaultWebsite').value = state.notesDefaultWebsite ?? '';
	}
	byId('browserDarkReaderDetectDarkTheme').checked = state.browserDarkReaderDetectDarkTheme !== false;
	byId('browserDarkReaderExcludedHosts').value = (state.browserDarkReaderExcludedHosts ?? []).join('\\n');
  setPreview(); renderFonts();
}
${settingsSaveScript()}
document.querySelectorAll('input:not(#fontFamily):not(#useExtensionMarketplace):not(#notesDefaultWebsite), select:not(#fontFamily), textarea').forEach(control => {
  const immediate = control.type === 'checkbox' || control.tagName === 'SELECT';
  const read = () => control.type === 'checkbox' ? control.checked : control.type === 'number' ? Number(control.value) : control.id === 'browserDarkReaderExcludedHosts' ? control.value.split(/\\r?\\n/) : control.value;
  control.addEventListener('input', () => saveSetting(control.id, read(), immediate ? 0 : 250));
  control.addEventListener('change', () => saveSetting(control.id, read(), 0));
});
byId('notesDefaultWebsite').addEventListener('change', event => saveSetting('notesDefaultWebsite', event.target.value, 0));
byId('notesDefaultWebsite').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) event.target.blur();
});
${templateEditorLayoutScript('settingsContent')}
window.addEventListener('message', event => {
  if (event.data?.type === 'templateSaveStatus' && event.data.saved) byId('saved').textContent = '已自动保存';
});
byId('useExtensionMarketplace').addEventListener('change', () => vscode.postMessage({ type: 'toggleExtensionMarketplace', enabled: byId('useExtensionMarketplace').checked }));
byId('fontFamily').addEventListener('change', () => { selectedFont = byId('fontFamily').value; setPreview(); saveSetting('fontFamily', serializeFont(selectedFont), 0); void updateLigatureSupport(); });
byId('fontLigatures').addEventListener('change', () => setPreview());
byId('fontSize').addEventListener('input', () => setPreview());
byId('cppStandard').addEventListener('change', () => { const flags = byId('compilerFlags'); const standard = byId('cppStandard').value; const withoutStandard = flags.value.replace(/(^|\\s)-std=(?:gnu\\+\\+|c\\+\\+)\\d+\\b/g, ' ').replace(/\\s+/g, ' ').trim(); flags.value = '-std=' + standard + (withoutStandard ? ' ' + withoutStandard : ''); });
document.querySelectorAll('.category').forEach(button => button.addEventListener('click', () => { selectCategory(button.dataset.category); scheduleTemplateLayout(); }));
byId('advanced').addEventListener('click', event => { event.preventDefault(); vscode.postMessage({ type: 'advanced' }); });
byId('configureLocale').addEventListener('click', () => vscode.postMessage({ type: 'configureLocale' }));
byId('gettingStarted').addEventListener('click', () => vscode.postMessage({ type: 'gettingStarted' }));
byId('openDocumentation').addEventListener('click', () => vscode.postMessage({ type: 'openDocumentation' }));
function openSettingsDetail(type) {
  flushSettingsSave();
  vscode.postMessage({ type, category: selectedCategory, scrollTop: byId('settingsContent').scrollTop });
}
byId('autoFormatSettings').addEventListener('click', () => openSettingsDetail('autoFormat'));
byId('cphSettings').addEventListener('click', () => openSettingsDetail('cphSettings'));
byId('customSubmitScripts').addEventListener('click', () => openSettingsDetail('customSubmitScripts'));
const checkForUpdatesButton = byId('checkForUpdates');
const checkForUpdatesStatus = byId('checkForUpdatesStatus');
const updateCheckLabels = { checking: '正在检查更新…', latest: '当前已是最新版本。', available: '发现新版本，请查看更新窗口。', failed: '检查更新失败，请稍后重试。' };
window.addEventListener('message', event => {
  if (event.data?.type === 'checkForUpdatesStatus') {
    const status = event.data.status;
    checkForUpdatesButton.disabled = status === 'checking';
    checkForUpdatesButton.textContent = status === 'checking' ? '正在检查更新…' : '检查更新';
    checkForUpdatesStatus.textContent = event.data.message || updateCheckLabels[status] || '';
  }
});
checkForUpdatesButton.addEventListener('click', () => vscode.postMessage({ type: 'checkForUpdates' }));
byId('toolchainDiagnostics').addEventListener('click', () => openSettingsDetail('toolchainDiagnostics'));
const openBuyMeACoffeeButton = byId('openBuyMeACoffee');
if (openBuyMeACoffeeButton) openBuyMeACoffeeButton.addEventListener('click', () => vscode.postMessage({ type: 'buyMeACoffee' }));
const dismissBuyMeACoffeeButton = byId('dismissBuyMeACoffee');
if (dismissBuyMeACoffeeButton) dismissBuyMeACoffeeButton.addEventListener('click', () => { vscode.postMessage({ type: 'dismissBuyMeACoffee' }); const entry = byId('buyMeACoffee'); if (entry) entry.hidden = true; });
window.addEventListener('message', event => { if (event.data?.type === 'state') apply(event.data.value); if (event.data?.type === 'systemFonts') void applySystemFonts(event.data.value); if (event.data?.type === 'fontPreview') applyFontPreview(event.data); if (event.data?.type === 'refreshFontPreview') requestFontPreview(); });
apply(${serializedState});
selectCategory(selectedCategory);
byId('settingsContent').scrollTop = ${initialScroll};
scheduleTemplateLayout();
requestFontPreview();
</script></body></html>`;
}

function settingsSaveScript(): string {
	return `
let saveTimer;
let pendingSettings = {};
function flushSettingsSave() {
  clearTimeout(saveTimer);
  if (!Object.keys(pendingSettings).length) return;
  vscode.postMessage({ type: 'save', value: pendingSettings });
  pendingSettings = {};
  byId('saved').textContent = '已自动保存';
  setTimeout(() => byId('saved').textContent = '', 1200);
}
function saveSetting(id, value, delay) {
  pendingSettings[id] = value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSettingsSave, delay);
}`;
}

function getAutoFormatHtml(state: AutoFormatState): string {
	const serializedState = JSON.stringify(state).replace(/</g, '\\u003c');
	return `<!doctype html>
<html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<title>格式化规则</title><style>
body { margin: 0; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); }
main { max-width: 800px; margin: 0 auto; padding: 40px 28px 64px 250px; } .settings-sidebar { position: fixed; top: 28px; left: max(18px, calc(50vw - 505px)); width: 190px; }.settings-sidebar strong { display: block; margin-bottom: 12px; }.settings-sidebar input { margin-bottom: 10px; }.settings-sidebar nav { display: grid; gap: 3px; }.settings-sidebar button { border-radius: var(--vscode-cornerRadius-large, 8px); text-align: left; padding: 7px 9px; background: transparent; color: var(--vscode-foreground); }.settings-sidebar button.active, .settings-sidebar button:hover { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
.card { border: 1px solid var(--vscode-editorWidget-border); border-radius: var(--vscode-cornerRadius-xLarge, 12px); background: color-mix(in srgb, var(--vscode-foreground) 4%, var(--vscode-editor-background)); padding: 4px 20px; margin: 14px 0; } h2 { font-size: 15px; margin: 18px 0 2px; color: var(--vscode-descriptionForeground); }
.row { display: grid; grid-template-columns: minmax(150px, 2fr) minmax(0, 3fr); gap: 18px; align-items: center; padding: 13px 0; border-bottom: 1px solid var(--vscode-editorWidget-border); } .row:last-child { border: 0; } label { font-weight: 600; } .hint { color: var(--vscode-descriptionForeground); font-size: 12px; margin-top: 4px; }
input, select { width: 100%; box-sizing: border-box; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); border-radius: var(--vscode-cornerRadius-large, 8px); padding: 7px 9px; font: inherit; }
${settingsSwitchStyles}
button { border: 0; border-radius: var(--vscode-cornerRadius-circle, 999px); padding: 8px 14px; font: inherit; cursor: pointer; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); } .actions { display: flex; align-items: center; gap: 12px; margin-top: 24px; } #saved { color: var(--vscode-testing-iconPassed); } code { font-family: var(--vscode-editor-font-family); } section.card[hidden], .row[hidden] { display: none; } @media(max-width:900px) { main { padding-left: 28px; }.settings-sidebar { position: static; width: auto; margin: 20px 28px 0; }.settings-sidebar nav { grid-template-columns: repeat(2, minmax(0, 1fr)); } } @media(max-width:600px) { .row { grid-template-columns: minmax(0, 1fr); gap: 8px; } }
</style></head><body><main>
<h1>格式化规则</h1><p>这些规则会自动保存，作为代码格式化的默认样式。项目已有自己的规则时，会优先使用项目的规则。</p>
<section class="card"><div class="row"><div><label for="enabled">自动格式化</label><div class="hint">保存文件或粘贴代码时自动整理格式。</div></div><label class="toggle"><input id="enabled" type="checkbox" role="switch"></label></div></section>
<h2>默认风格</h2><section class="card"><div class="row"><div><label for="basedOnStyle">默认风格</label><div class="hint">未在此页列出的规则会沿用这个风格。</div></div><select id="basedOnStyle"><option value="Google">Google（Google C++ 风格）</option><option value="LLVM">LLVM（LLVM 默认风格）</option><option value="Chromium">Chromium（Chromium 项目风格）</option><option value="Mozilla">Mozilla（Mozilla 项目风格）</option><option value="WebKit">WebKit（WebKit 项目风格）</option></select></div></section>
<h2>行为</h2><section class="card">
<div class="row"><div><label for="allowShortIfStatementsOnASingleLine">单行 if 语句</label><div class="hint">选择哪些短小的条件语句可以写在一行。</div></div><select id="allowShortIfStatementsOnASingleLine"><option value="Never">始终换行</option><option value="WithoutElse">仅没有 else 时允许</option><option value="OnlyFirstIf">仅允许第一条 if</option><option value="AllIfsAndElse">允许 if 和 else</option></select></div>
<div class="row"><div><label for="allowShortLoopsOnASingleLine">允许单行循环</label><div class="hint">如 <code>for (...) x++;</code> 不强制拆成多行。</div></div><label class="toggle"><input id="allowShortLoopsOnASingleLine" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="allowShortBlocksOnASingleLine">允许单行代码块</label><div class="hint">如 <code>{ return 0; }</code> 不强制拆成多行。</div></div><label class="toggle"><input id="allowShortBlocksOnASingleLine" type="checkbox" role="switch"></label></div>
<div class="row"><div><label for="allowShortFunctionsOnASingleLine">单行函数</label><div class="hint">控制短小函数是否保持为一行。</div></div><select id="allowShortFunctionsOnASingleLine"><option value="None">所有函数都换行</option><option value="InlineOnly">仅类内定义的函数</option><option value="Empty">仅空函数</option><option value="Inline">空函数和类内定义的函数</option><option value="All">所有短函数</option></select></div>
</section>
<h2>行长与缩进</h2><section class="card">
<div class="row"><div><label for="columnLimit">每行字符上限</label><div class="hint">超过此长度时尽量换行。填 0 表示不限长度。</div></div><input id="columnLimit" type="number" min="0" max="10000" step="1"></div>
<div class="row"><div><label for="indentWidth">缩进宽度</label><div class="hint">每一级缩进使用的空格数。</div></div><input id="indentWidth" type="number" min="1" max="32" step="1"></div>
<div class="row"><div><label for="tabWidth">Tab 宽度</label><div class="hint">一个 Tab 显示为几个空格的宽度。</div></div><input id="tabWidth" type="number" min="1" max="32" step="1"></div>
<div class="row"><div><label for="useTab">何时用 Tab 缩进</label><div class="hint">选择缩进时使用 Tab 还是空格。</div></div><select id="useTab"><option value="Never">始终使用空格</option><option value="ForIndentation">仅行首缩进用 Tab</option><option value="ForContinuationAndIndentation">行首缩进和续行都用 Tab</option><option value="Always">尽量使用 Tab</option></select></div>
<div class="row"><div><label for="accessModifierOffset">访问标签缩进</label><div class="hint">public、private 和 protected 相对类成员的缩进。负数向左。</div></div><input id="accessModifierOffset" type="number" min="-32" max="32" step="1"></div>
</section>
<h2>大括号、指针与代码块</h2><section class="card">
<div class="row"><div><label for="breakBeforeBraces">左大括号位置</label><div class="hint">控制函数、类、if 等代码块的左大括号是否另起一行。</div></div><select id="breakBeforeBraces"><option value="Attach">左大括号留在行尾</option><option value="Linux">Linux（函数、命名空间和类换行）</option><option value="Mozilla">Mozilla（枚举、函数、类和结构体换行）</option><option value="Stroustrup">Stroustrup（函数、else 和 catch 换行）</option><option value="Allman">所有左大括号另起一行</option><option value="Whitesmiths">大括号换行并多缩进一级</option><option value="GNU">GNU</option><option value="WebKit">WebKit（函数定义左大括号换行）</option><option value="Custom">使用自定义换行规则</option></select></div>
<div class="row"><div><label for="alwaysBreakTemplateDeclarations">模板声明换行</label><div class="hint">控制 <code>template &lt;...&gt;</code> 与后续声明是否分为两行。</div></div><select id="alwaysBreakTemplateDeclarations"><option value="No">尽量不换行</option><option value="Yes">始终换行</option><option value="MultiLine">仅后续声明占多行时换行</option></select></div>
<div class="row"><div><label for="pointerAlignment">指针星号位置</label><div class="hint">控制 <code>*</code> 靠近类型、变量名，还是两者之间。</div></div><select id="pointerAlignment"><option value="Left">int* p</option><option value="Right">int *p</option><option value="Middle">int * p</option></select></div>
<div class="row"><div><label for="spacesBeforeTrailingComments">行尾注释前的空格数</label><div class="hint">如 <code>int x;    // comment</code> 中注释前的空格数。</div></div><input id="spacesBeforeTrailingComments" type="number" min="0" max="100" step="1"></div>
<div class="row"><div><label for="separateDefinitionBlocks">定义之间的空行</label><div class="hint">控制相邻函数、类等定义之间是否插入空行。</div></div><select id="separateDefinitionBlocks"><option value="Leave">保留原有空行</option><option value="Never">不添加空行</option><option value="Always">始终添加空行</option></select></div>
<div class="row"><div><label for="standard">格式化使用的 C++ 版本</label><div class="hint">用于判断可使用的语法和格式化规则。</div></div><select id="standard"><option value="Auto">自动判断</option><option value="c++03">c++03</option><option value="c++11">c++11</option><option value="c++14">c++14</option><option value="c++17">c++17</option><option value="c++20">c++20</option><option value="Latest">最新支持的版本</option></select></div>
</section>
<div class="actions"><button id="openFile">查看规则文件</button><span id="saved" aria-live="polite"></span></div>
</main><script>
const vscode = acquireVsCodeApi();
const byId = id => document.getElementById(id);
${settingsSaveScript()}
const settingsSidebar = document.createElement('aside'); settingsSidebar.className = 'settings-sidebar'; settingsSidebar.innerHTML = '<strong>格式化规则</strong><input id="settingsSearch" type="search" placeholder="搜索设置"><nav></nav>'; document.body.prepend(settingsSidebar);
const formatCategoryLabels = ['通用', '默认风格', '行为', '行长与缩进', '大括号、指针与代码块']; const formatSections = [...document.querySelectorAll('main > section')].map((section, index) => ({ section, label: formatCategoryLabels[index] || '格式化' }));
const formatHeadings = [...document.querySelectorAll('main > h2')];
let selectedFormatCategory = 'all'; const formatNav = settingsSidebar.querySelector('nav'); const addFormatCategory = (id, label) => { const button = document.createElement('button'); button.textContent = label; button.classList.toggle('active', id === 'all'); button.onclick = () => { selectedFormatCategory = id; formatNav.querySelectorAll('button').forEach(item => item.classList.toggle('active', item === button)); filterFormatSettings(); }; formatNav.append(button); }; addFormatCategory('all', '全部'); formatSections.forEach((item, index) => addFormatCategory(String(index), item.label));
function filterFormatSettings() { const query = document.getElementById('settingsSearch').value.trim().toLocaleLowerCase(); formatSections.forEach((item, index) => { const categoryMatches = selectedFormatCategory === 'all' || selectedFormatCategory === String(index); let hasVisibleRow = false; item.section.querySelectorAll('.row').forEach(row => { const visible = categoryMatches && (!query || row.textContent.toLocaleLowerCase().includes(query)); row.hidden = !visible; hasVisibleRow ||= visible; }); item.section.hidden = !hasVisibleRow; if (index > 0) formatHeadings[index - 1].hidden = !hasVisibleRow; }); } document.getElementById('settingsSearch').oninput = filterFormatSettings;
function apply(state) { Object.entries(state).forEach(([key, value]) => { const control = byId(key); if (!control) return; if (control.type === 'checkbox') control.checked = !!value; else control.value = value; }); }
document.querySelectorAll('input:not(#settingsSearch), select').forEach(control => {
  const immediate = control.type === 'checkbox' || control.tagName === 'SELECT';
  const read = () => control.type === 'checkbox' ? control.checked : control.type === 'number' ? Number(control.value) : control.value;
  control.addEventListener('input', () => saveSetting(control.id, read(), immediate ? 0 : 250));
  control.addEventListener('change', () => saveSetting(control.id, read(), 0));
});
byId('openFile').addEventListener('click', () => { flushSettingsSave(); vscode.postMessage({ type: 'openFile' }); });
apply(${serializedState});
filterFormatSettings();
</script></body></html>`;
}
