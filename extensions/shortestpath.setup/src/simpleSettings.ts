/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { localize, localizeFormat, localizeWebviewHtml } from './localization';
import { getSystemFonts } from './systemFonts';
import { codeFontDetectionScript } from './fontSelection';
import type { SnippetEntry, SnippetsState } from './snippetsView';
import { defaultCppTemplate, type PreviewToken } from './firstRunPreview';
import { findCppStandard, getSnippetsFile, getThemeOptions, initializeCppSnippets, type CppStandard, type ThemeOption } from './settingsPreferences';
import { withBundledCodeFont } from './bundledFont';
import { withCompilerPathFlags } from './compilerRuntime';
import { templateEditorLayoutScript } from './templateEditor';
import { settingsSwitchStyles } from './settingsAppearance';
import type { SettingsPageHost } from './settingsNavigation';
import { ensureGlobalCppFormatConfig } from './cppFormatting';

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
	completeFunctionParameters: boolean;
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

// A support action sits in the settings header.
const buyMeACoffeeUrl = 'https://kevinhuang.feishu.cn/wiki/Z6a6w3M9riOFXXkXLAoc1G7inJd';

async function openBuyMeACoffeePage(): Promise<void> {
	try {
		await vscode.window.openBrowserTab(buyMeACoffeeUrl, { viewColumn: vscode.ViewColumn.Active, preserveFocus: false });
	} catch (error) {
		void vscode.window.showErrorMessage(localizeFormat('无法打开支持页面：{0}', error instanceof Error ? error.message : String(error)));
	}
}

const reportIssueUrl = 'https://github.com/KevinHuangIsLearning/shortestpath-ide/issues/new';

async function openReportIssuePage(): Promise<void> {
	try {
		await vscode.env.openExternal(vscode.Uri.parse(reportIssueUrl));
	} catch (error) {
		void vscode.window.showErrorMessage(localizeFormat('无法打开问题反馈页面：{0}', error instanceof Error ? error.message : String(error)));
	}
}

let snippetsPanel: vscode.WebviewPanel | undefined;
let settingsPanel: vscode.WebviewPanel | undefined;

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

async function ensureSnippetsFile(context: vscode.ExtensionContext, language: string): Promise<vscode.Uri> {
	const snippetsFile = await getSnippetsFile(vscode, language);
	try {
		await vscode.workspace.fs.stat(snippetsFile);
	} catch {
		if (language === 'cpp') {
			await initializeCppSnippets(vscode, context);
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

export async function openCppSnippets(context: vscode.ExtensionContext): Promise<void> {
	const { getCppSnippetsHtml } = await import('./snippetsView');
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

export async function openAutoFormatSettings(context: vscode.ExtensionContext, host?: SettingsPageHost): Promise<void> {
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

export async function openSimpleSettings(context: vscode.ExtensionContext): Promise<void> {
	const { SettingsNavigation } = await import('./settingsNavigation');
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
	const schema = await loadSettingsPageSchema(context);
	const mainHtml = () => withBundledCodeFont(localizeWebviewHtml(getHtml(getState(), schema, returnCategory, returnScroll)), panel.webview, context.extensionUri);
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
		if (message?.type === 'reportBug' || message?.type === 'settingsHeaderAction') {
			if (message?.type === 'reportBug' || message.action === 'reportBug') { await openReportIssuePage(); return; }
			if (message.action === 'openBuyMeACoffee') { await openBuyMeACoffeePage(); }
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
			|| event.affectsConfiguration('clangd.completeFunctionParameters')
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
		completeFunctionParameters: vscode.workspace.getConfiguration('clangd', null).get<boolean>('completeFunctionParameters') ?? false,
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
		themes: getThemeOptions(colorTheme, vscode.extensions.all)
	};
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
	set('completeFunctionParameters', 'clangd.completeFunctionParameters');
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
	const header = `<header class="settings-header detail-header"><button id="settingsBack" class="secondary" type="button" aria-label="${escape(localize('返回'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button><h1>${escape(title)}</h1></header>`;
	const navigationScript = `<script>
function flushDetailSave() {
  if (typeof flushSettingsSave === 'function') {
    flushSettingsSave();
  } else if (typeof fields !== 'undefined' && typeof el === 'function') {
    clearTimeout(timer); vscode.postMessage({ type: 'save', value: Object.fromEntries(fields.map(id => [id, el(id).type === 'checkbox' ? el(id).checked : el(id).type === 'number' ? Number(el(id).value) : el(id).value])) });
  }
}
document.getElementById('settingsBack').onclick = () => { flushDetailSave(); vscode.postMessage({ type: 'settingsBack' }); };
['openBuyMeACoffee', 'advanced'].forEach(action => {
  const button = document.getElementById(action);
  if (button) button.onclick = event => { event.preventDefault(); vscode.postMessage({ type: 'settingsHeaderAction', action }); };
});
const reportBugButton = document.getElementById('reportBug');
if (reportBugButton) reportBugButton.onclick = () => vscode.postMessage({ type: 'reportBug' });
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
	return html.replace(/<style[^>]*>[\s\S]*?<\/style>\s*/gi, '').replace('</head>', `<style>${styles}
.detail-layout { display: grid; grid-template-columns: 196px minmax(0, 720px); grid-template-rows: auto auto minmax(0, 1fr); grid-template-areas: "header header" "sidebar detail" "sidebar main"; column-gap: 40px; row-gap: 16px; height: 100vh; max-width: 1020px; margin: 0 auto; padding: 28px 32px 0; box-sizing: border-box; }
.detail-layout > .sidebar { grid-area: sidebar; }
.detail-layout > .settings-header { grid-area: header; }
.detail-layout > .detail-header { grid-area: detail; display: flex; align-items: center; justify-content: flex-start; gap: 12px; min-width: 0; padding-left: 0; }
.detail-layout > main { grid-area: main; display: block; min-width: 0; min-height: 0; width: auto; height: auto; max-width: none; margin: 0; padding: 0 0 40px; overflow: auto; }
.detail-layout > main > h1, .detail-layout .settings-sidebar { display: none; }
.detail-header h1 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.detail-header button { display: inline-flex; align-items: center; justify-content: center; width: 32px; min-width: 32px; height: 32px; padding: 0; }
.detail-header button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.detail-layout .card, .detail-layout .entry { border: 1px solid var(--settings-line); padding: 0; border-radius: var(--settings-radius-group); background: var(--settings-surface); overflow: hidden; }
.detail-layout .card > h2 { margin: 0; padding: 14px 16px 6px; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--settings-muted); }
.detail-layout .row { grid-template-columns: minmax(0, 3fr) minmax(0, 7fr); column-gap: 24px; align-items: center; padding: 12px 16px; margin: 0; border-bottom: 0; }
.detail-layout .row > button { justify-self: end; }
.detail-layout .entry { padding: 12px 16px; margin: 12px 0; }
.detail-layout > main > h1 { display: none; }
.detail-layout > main > p { margin: 0 0 14px; color: var(--settings-muted); font-size: 12px; line-height: 18px; }
.detail-layout > main > h2 { margin: 24px 0 8px; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--settings-muted); }
.detail-layout > main > h2:first-of-type { margin-top: 0; }
.detail-layout > main > .card > h2 { margin: 0; padding: 14px 16px 6px; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--settings-muted); }
.detail-layout > main > section + section, .detail-layout > main > .card + .card { margin-top: 12px; }
.detail-layout code { padding: 1px 4px; border-radius: 4px; background: color-mix(in srgb, var(--settings-fg) 8%, transparent); font-family: var(--settings-font-code); font-size: 12px; }
.detail-layout details { margin: 4px 0 12px; }
.detail-layout summary { padding: 8px 0; color: var(--settings-muted); font-size: 12px; cursor: pointer; }
.detail-layout .row > div:first-child, .detail-layout .row > label:first-child { min-width: 0; }
.detail-layout .row > label:not(.toggle) { display: block; color: var(--settings-fg); font-size: 13px; line-height: 20px; font-weight: 400; }
.detail-layout .row b { font-weight: 500; }
.detail-layout .row .hint { margin-top: 2px; }
.detail-layout .row .toggle { margin-left: auto; }
.detail-layout .template-preview { padding: 8px 10px; border: 1px solid var(--settings-line); border-radius: var(--settings-radius-control); background: var(--settings-surface); font-family: var(--settings-font-code); font-size: 12px; overflow-wrap: anywhere; }
.detail-layout .mapping-row { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; gap: 8px; margin-top: 8px; }
.detail-layout .toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 16px; }
.detail-layout .list { border: 1px solid var(--settings-line); border-radius: var(--settings-radius-group); background: var(--settings-surface); overflow: hidden; }
.detail-layout .item { display: grid; grid-template-columns: minmax(64px, auto) minmax(120px, 1fr) minmax(0, 2fr) auto; gap: 16px; align-items: start; padding: 13px 16px; border-bottom: 1px solid var(--settings-line); }
.detail-layout .item:last-child { border-bottom: 0; }
.detail-layout .result { font-size: 12px; }
.detail-layout .ok { color: var(--settings-success); }
.detail-layout .warning { color: var(--settings-warning); }
.detail-layout .error, .detail-layout #error { color: var(--vscode-errorForeground, #f14c4c); white-space: pre-wrap; }
.detail-layout .item .label { font-size: 13px; font-weight: 500; }
.detail-layout .item .detail { color: var(--settings-muted); font-family: var(--settings-font-code); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.detail-layout button.open, .detail-layout button.danger { padding: 5px 12px; font-size: 12px; color: var(--settings-button-secondary-fg); background: var(--settings-button-secondary-bg); }
.detail-layout button.open:hover:not(:disabled), .detail-layout button.danger:hover:not(:disabled) { background: var(--settings-button-secondary-hover); }
.detail-layout button.repair { color: var(--vscode-inputValidation-warningForeground, #1b1b1b); background: var(--settings-warning); }
.detail-layout #status { color: var(--settings-success); font-size: 12px; }
.detail-layout #error { margin: 10px 0 0; font-size: 12px; line-height: 18px; }
.detail-layout .actions { display: flex; align-items: center; gap: 12px; margin-top: 16px; }
.detail-layout textarea { min-height: 80px; }
.detail-layout textarea#script, .detail-layout textarea#code { min-height: 200px; font-family: var(--settings-font-code); font-size: 12px; }
@media (max-width: 900px) { .detail-layout { grid-template-columns: 160px minmax(0, 1fr); column-gap: 24px; padding: 24px 20px 0; } .detail-layout .row { grid-template-columns: minmax(0, 1fr) 260px; column-gap: 16px; } }
@media (max-width: 640px) { .detail-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto minmax(0, 1fr); grid-template-areas: "header" "sidebar" "detail" "main"; height: auto; row-gap: 12px; padding: 20px 16px 0; } .detail-layout .row { grid-template-columns: minmax(0, 1fr); row-gap: 8px; } .detail-layout > main { overflow: visible; } }
</style></head>`).replace('<body>', `<body><div class="detail-layout">${parentHeader}${header}${sidebar}`).replace('</body>', `</div>${navigationScript}</body>`);
}

type SettingsOption = { value: string; label: string };
type SettingsRow = {
	type: 'toggle' | 'select' | 'text' | 'number' | 'textarea' | 'disclosure' | 'button' | 'update' | 'font' | 'template';
	id?: string;
	labelId?: string;
	label: string;
	hint?: string;
	hints?: string[];
	hintHtml?: string;
	statusId?: string;
	placeholder?: string;
	min?: number;
	max?: number;
	step?: number;
	options?: SettingsOption[];
	className?: string;
	rows?: number;
	spellcheck?: boolean;
	ignoreI18n?: boolean;
	buttonLabel?: string;
};
type SettingsSection = { category: string; title: string; rows: SettingsRow[] };
type SettingsPageSchema = {
	categories: Array<{ id: string; label: string }>;
	sections: SettingsSection[];
};

async function loadSettingsPageSchema(context: vscode.ExtensionContext): Promise<SettingsPageSchema> {
	const raw = Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, 'resources', 'settings-page.json'))).toString('utf8');
	return JSON.parse(raw) as SettingsPageSchema;
}

function escapeHtmlText(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function renderRowText(row: SettingsRow): string {
	const forId = row.type === 'button' || row.type === 'update' || row.type === 'disclosure'
		? undefined
		: row.id ?? (row.type === 'font' ? 'fontFamily' : undefined);
	const label = row.labelId
		? `<label id="${escapeHtmlAttribute(row.labelId)}">${escapeHtmlText(row.label)}</label>`
		: forId
			? `<label for="${escapeHtmlAttribute(forId)}">${escapeHtmlText(row.label)}</label>`
			: `<label>${escapeHtmlText(row.label)}</label>`;
	const hints = row.hintHtml !== undefined
		? `<div class="hint">${row.hintHtml}</div>`
		: [row.hint, ...(row.hints ?? [])].filter((hint): hint is string => typeof hint === 'string')
			.map(hint => `<div class="hint">${escapeHtmlText(hint)}</div>`).join('');
	return `<div class="row-text">${label}${hints}</div>`;
}

function renderRowAttributes(row: SettingsRow): string {
	let attributes = '';
	if (row.className) { attributes += ` class="${escapeHtmlAttribute(row.className)}"`; }
	if (row.placeholder) { attributes += ` placeholder="${escapeHtmlAttribute(row.placeholder)}"`; }
	if (row.spellcheck === false) { attributes += ' spellcheck="false"'; }
	if (row.ignoreI18n) { attributes += ' data-i18n-ignore'; }
	return attributes;
}

function renderRow(row: SettingsRow, previewText: string): string {
	const id = row.id ? escapeHtmlAttribute(row.id) : '';
	switch (row.type) {
		case 'font':
			return `<div class="row font-row">\n${renderRowText(row)}\n<div id="fontControl" class="row-control" aria-busy="true"><select id="fontFamily" aria-describedby="fontLoadStatus"><option value="Fira Code">Fira Code</option></select><div id="fontLoadStatus" class="hint" role="status" aria-live="polite">正在读取系统字体，请稍候。</div><pre id="fontPreview" class="font-preview" data-i18n-ignore>${previewText}</pre><div id="fontPreviewStatus" class="hint" role="status"></div></div>\n</div>`;
		case 'template':
			return `<div class="row template-row">\n${renderRowText(row)}\n<div class="row-control"><div id="cppTemplate" class="code-template" role="group" aria-labelledby="${escapeHtmlAttribute(row.labelId ?? '')}" data-i18n-ignore></div></div>\n</div>`;
		case 'toggle': {
			const status = row.statusId ? `<div id="${escapeHtmlAttribute(row.statusId)}" class="hint" role="status"></div>` : '';
			return `<div class="row">\n<div class="row-text"><label for="${id}">${escapeHtmlText(row.label)}</label>${row.hint ? `<div class="hint">${escapeHtmlText(row.hint)}</div>` : ''}${status}</div>\n<div class="row-control"><label class="toggle"><input id="${id}" type="checkbox" role="switch"></label></div>\n</div>`;
		}
		case 'disclosure':
			return `<button id="${id}" class="row disclosure-row" type="button"><span><span>${escapeHtmlText(row.label)}</span><span class="hint">${escapeHtmlText(row.hint ?? '')}</span></span><span aria-hidden="true">›</span></button>`;
		case 'select': {
			const options = (row.options ?? []).map(option => `<option value="${escapeHtmlAttribute(option.value)}">${escapeHtmlText(option.label)}</option>`).join('');
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><select id="${id}">${options}</select></div>\n</div>`;
		}
		case 'text':
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><input id="${id}" type="text"${renderRowAttributes(row)}></div>\n</div>`;
		case 'number': {
			const attributes = `${row.min !== undefined ? ` min="${row.min}"` : ''}${row.max !== undefined ? ` max="${row.max}"` : ''}${row.step !== undefined ? ` step="${row.step}"` : ''}`;
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><input id="${id}" type="number"${attributes}></div>\n</div>`;
		}
		case 'textarea':
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><textarea${renderRowAttributes(row)} id="${id}"${row.rows !== undefined ? ` rows="${row.rows}"` : ''}></textarea></div>\n</div>`;
		case 'button':
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><button id="${id}" class="secondary">${escapeHtmlText(row.buttonLabel ?? '')}</button></div>\n</div>`;
		case 'update':
			return `<div class="row">\n${renderRowText(row)}\n<div class="row-control"><div class="update-actions"><button id="${id}" class="secondary">${escapeHtmlText(row.buttonLabel ?? '')}</button><span id="${id}Status" class="inline-status" aria-live="polite"></span></div></div>\n</div>`;
	}
}

function renderCategories(schema: SettingsPageSchema, activeCategory: string): string {
	return schema.categories.map(category => {
		const active = category.id === activeCategory;
		return `<button class="category${active ? ' active' : ''}" data-category="${escapeHtmlAttribute(category.id)}"${active ? ' aria-current="page"' : ''} aria-controls="settingsContent">${escapeHtmlText(category.label)}</button>`;
	}).join('\n');
}

function renderSections(schema: SettingsPageSchema, previewText: string, activeCategory: string): string {
	return schema.sections.map(section => {
		const hidden = section.category === activeCategory ? '' : ' hidden';
		return `<section class="card" data-category="${escapeHtmlAttribute(section.category)}"${hidden}>\n<h3>${escapeHtmlText(section.title)}</h3>\n${section.rows.map(row => renderRow(row, previewText)).join('\n')}\n</section>`;
	}).join('\n');
}

function getHtml(state: SimpleSettingsState, schema: SettingsPageSchema, initialCategory = 'editor', initialScroll = 0): string {
	const serializedState = JSON.stringify(state).replace(/</g, '\\u003c');
	const previewText = fontPreviewSource.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const advancedLink = '<a id="advanced" href="#">' + localize('高级设置') + '</a>';
	const description = localizeFormat('更改会自动保存。更多选项见{0}。', advancedLink);
	const reportBugHtml = `<button id="reportBug" class="header-action bug-action" type="button" aria-label="${localize('报告问题')}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 5c1.7 0 3 1.3 3 3v3a3 3 0 0 1-6 0V8c0-1.7 1.3-3 3-3zM6.6 4.3 5.6 2.8M9.4 4.3l1-1.5M5 8.8H2.6M5 11.2H3M11 8.8h2.4M11 11.2h2"/></svg>${localize('报告问题')}</button>`;
	const buyMeACoffeeHtml = '<button id="openBuyMeACoffee" class="header-action support-action" type="button" aria-label="请我喝杯咖啡" aria-describedby="supportTooltip"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h8v5a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3zM10.5 6h1.5a2 2 0 0 1 0 4h-1.5M4 1.5v2m3-2v2m3-2v2M1.5 14.5h10"/></svg>请我喝杯咖啡<span id="supportTooltip" class="action-tooltip" role="tooltip"><strong>请我喝杯咖啡</strong><span>如果 ShortestPath IDE 对你有帮助，欢迎支持项目持续维护与更新。</span></span></button>';
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<title>ShortestPath IDE 设置</title>
<style>
:root {
  --settings-font-body: var(--vscode-font-family);
  --settings-font-code: var(--vscode-editor-font-family);
  --settings-bg: var(--vscode-editor-background);
  --settings-fg: var(--vscode-foreground);
  --settings-muted: var(--vscode-descriptionForeground);
  --settings-surface: color-mix(in srgb, var(--vscode-foreground) 4%, var(--vscode-editor-background));
  --settings-line: color-mix(in srgb, var(--vscode-foreground) 10%, transparent);
  --settings-line-strong: color-mix(in srgb, var(--vscode-foreground) 24%, transparent);
  --settings-hover: var(--vscode-list-hoverBackground);
  --settings-selected-bg: var(--vscode-list-activeSelectionBackground);
  --settings-selected-fg: var(--vscode-list-activeSelectionForeground);
  --settings-accent: var(--vscode-focusBorder);
  --settings-control-bg: var(--vscode-input-background);
  --settings-control-fg: var(--vscode-input-foreground);
  --settings-control-line: var(--vscode-input-border, var(--settings-line));
  --settings-dropdown-bg: var(--vscode-dropdown-background);
  --settings-dropdown-fg: var(--vscode-dropdown-foreground);
  --settings-dropdown-line: var(--vscode-dropdown-border, var(--settings-control-line));
  --settings-code-fg: var(--vscode-editor-foreground);
  --settings-button-bg: var(--vscode-button-background);
  --settings-button-fg: var(--vscode-button-foreground);
  --settings-button-hover: var(--vscode-button-hoverBackground);
  --settings-button-secondary-bg: var(--vscode-button-secondaryBackground);
  --settings-button-secondary-fg: var(--vscode-button-secondaryForeground);
  --settings-button-secondary-hover: var(--vscode-button-secondaryHoverBackground);
  --settings-link: var(--vscode-textLink-foreground);
  --settings-link-hover: var(--vscode-textLink-activeForeground);
  --settings-tooltip-bg: var(--vscode-editorHoverWidget-background);
  --settings-tooltip-fg: var(--vscode-editorHoverWidget-foreground);
  --settings-tooltip-line: var(--vscode-editorHoverWidget-border);
  --settings-shadow: var(--vscode-widget-shadow);
  --settings-success: var(--vscode-testing-iconPassed);
  --settings-warning: var(--vscode-editorWarning-foreground);
  --settings-contrast-border: var(--vscode-contrastBorder, transparent);
  --settings-toolbar-hover: var(--vscode-toolbar-hoverBackground);
  --settings-radius-control: var(--vscode-cornerRadius-large, 8px);
  --settings-radius-group: var(--vscode-cornerRadius-xLarge, 12px);
  --settings-radius-nav: 6px;
  --settings-radius-action: var(--vscode-cornerRadius-circle, 999px);
  --settings-duration: 120ms;
  --settings-ease: cubic-bezier(.2, .8, .2, 1);
  --settings-control-radius: var(--settings-radius-control);
  --settings-group-radius: var(--settings-radius-group);
  --settings-popover-radius: calc(var(--settings-radius-group) + 4px);
  --settings-action-radius: var(--settings-radius-action);
  --settings-separator: var(--settings-line);
  --settings-group-background: var(--settings-surface);
  --settings-feedback-duration: var(--settings-duration);
}
* { box-sizing: border-box; }
body { margin: 0; height: 100vh; overflow: hidden; color: var(--settings-fg); background: var(--settings-bg); font-family: var(--settings-font-body); font-size: var(--vscode-font-size, 13px); line-height: 1.5; }
main { display: grid; grid-template-columns: 196px minmax(0, 720px); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "header header" "sidebar content"; column-gap: 40px; row-gap: 20px; height: 100vh; max-width: 1020px; margin: 0 auto; padding: 28px 32px 0; }
.settings-header { grid-area: header; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; min-width: 0; padding-left: 12px; }
.settings-header > div:first-child { min-width: 0; }
.settings-header h1 { margin: 0 0 4px; font-size: 22px; line-height: 30px; font-weight: 600; letter-spacing: -.01em; }
.settings-header p { margin: 0; max-width: 56ch; color: var(--settings-muted); font-size: 13px; line-height: 1.55; }
a { color: var(--settings-link); text-decoration: none; }
a:hover { color: var(--settings-link-hover); text-decoration: underline; }
.header-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.header-action { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 36px; min-height: 36px; padding: 0 14px; border: 1px solid transparent; border-radius: var(--settings-radius-action); background: transparent; color: var(--settings-fg); font-family: inherit; font-size: 13px; font-weight: 600; line-height: 20px; white-space: nowrap; cursor: pointer; }
.header-action:hover { background: var(--settings-toolbar-hover); }
.header-action svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.support-action { color: var(--settings-warning); background: color-mix(in srgb, var(--settings-warning) 12%, transparent); }
.support-action:hover { background: color-mix(in srgb, var(--settings-warning) 20%, transparent); }
.bug-action { color: var(--settings-fg); background: color-mix(in srgb, var(--settings-fg) 7%, transparent); }
.bug-action:hover { background: color-mix(in srgb, var(--settings-fg) 13%, transparent); }
.action-tooltip { display: none; position: absolute; top: calc(100% + 8px); right: 0; z-index: 10; width: 240px; max-width: calc(100vw - 32px); padding: 12px; border: 1px solid var(--settings-tooltip-line); border-radius: var(--settings-popover-radius); background: var(--settings-tooltip-bg); color: var(--settings-tooltip-fg); font-size: 12px; line-height: 1.6; text-align: left; white-space: normal; pointer-events: none; box-shadow: 0 4px 12px var(--settings-shadow); }
.action-tooltip strong, .action-tooltip span { display: block; }
.action-tooltip strong { margin-bottom: 4px; font-weight: 600; }
.header-action:hover .action-tooltip, .header-action:focus-visible .action-tooltip { display: block; }
.sidebar { grid-area: sidebar; min-height: 0; overflow-y: auto; padding: 2px 0 24px; }
.categories { display: grid; gap: 2px; }
.category { display: flex; align-items: center; width: 100%; min-height: 32px; padding: 6px 12px; border: 0; border-radius: var(--settings-radius-nav); background: transparent; color: var(--settings-fg); font: inherit; font-size: 13px; line-height: 20px; text-align: left; cursor: pointer; transition: background-color var(--settings-duration) var(--settings-ease), color var(--settings-duration) var(--settings-ease); }
.category:hover { background: var(--settings-hover); }
.category.active { background: var(--settings-selected-bg); color: var(--settings-selected-fg); font-weight: 500; }
.category:focus-visible { outline: 2px solid var(--settings-accent); outline-offset: -2px; }
.settings-content { grid-area: content; min-width: 0; min-height: 0; overflow-y: auto; padding: 2px 0 40px; }
#categoryTitle { margin: 0 0 20px; font-size: 16px; line-height: 24px; font-weight: 600; }
.card { margin: 0 0 24px; padding: 0; border: 1px solid var(--settings-line); border-radius: var(--settings-radius-group); background: var(--settings-surface); overflow: hidden; }
.card:last-of-type { margin-bottom: 0; }
.card > h3 { margin: 0; padding: 14px 16px 6px; font-size: 12px; line-height: 18px; font-weight: 600; color: var(--settings-muted); }
.row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 300px; column-gap: 24px; align-items: start; margin: 0; padding: 13px 16px 14px; background: transparent; }
.row + .row::before, .row + .disclosure-row::before, .disclosure-row + .row::before, .disclosure-row + .disclosure-row::before { content: ''; position: absolute; top: 0; left: 16px; right: 16px; height: 1px; background: var(--settings-line); pointer-events: none; }
.row-text { min-width: 0; padding-top: 6px; }
.row-text > label, .row-label { display: block; color: var(--settings-fg); font-size: 13px; line-height: 20px; font-weight: 400; }
.hint { margin-top: 2px; color: var(--settings-muted); font-size: 12px; line-height: 18px; }
.row-control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; min-height: 32px; }
input, select, textarea { max-width: 100%; color: var(--settings-control-fg); background: var(--settings-control-bg); border: 1px solid var(--settings-control-line); border-radius: var(--settings-radius-control); font: inherit; font-size: 13px; line-height: 20px; }
input:not([type="checkbox"]), select { width: 100%; height: 32px; min-height: 32px; padding: 0 10px; }
select { color: var(--settings-dropdown-fg); background: var(--settings-dropdown-bg); border-color: var(--settings-dropdown-line); }
textarea { display: block; width: 100%; padding: 8px 10px; resize: vertical; }
input:not([type="checkbox"]):hover, select:hover, textarea:hover { border-color: var(--settings-line-strong); }
input:not([type="checkbox"]):focus, select:focus, textarea:focus, input:not([type="checkbox"]):focus-visible, select:focus-visible, textarea:focus-visible { outline: none; border-color: var(--settings-accent); box-shadow: 0 0 0 1px var(--settings-accent); }
.row-control > input:not([type="checkbox"]), .row-control > select, .row-control > textarea { width: 100%; }
.row.disabled { opacity: .6; }
.row.disabled input, .row.disabled select { cursor: not-allowed; }
.excluded-hosts { min-height: 80px; }
${settingsSwitchStyles}
.row-control .toggle { margin-left: auto; }
.code-template { width: 100%; height: 360px; overflow: hidden; border: 1px solid var(--settings-line); border-radius: var(--settings-radius-control); background: var(--settings-bg); }
.font-preview { margin: 10px 0 0; padding: 12px 14px; border: 1px solid var(--settings-line); border-radius: var(--settings-radius-control); background: var(--settings-bg); color: var(--settings-code-fg); font-family: var(--settings-font-code); font-size: var(--vscode-editor-font-size, 14px); font-weight: var(--vscode-editor-font-weight, normal); line-height: 1.6; white-space: pre; overflow-x: auto; }
.font-row, .template-row { grid-template-columns: minmax(0, 1fr); row-gap: 10px; padding: 16px; }
.font-row .row-text, .template-row .row-text { padding-top: 0; }
.font-row .row-control, .template-row .row-control { display: block; min-height: 0; }
#fontLoadStatus { margin-top: 6px; }
.update-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; width: 100%; }
.inline-status { display: block; color: var(--settings-muted); font-size: 12px; line-height: 18px; text-align: right; }
.actions { margin-top: 4px; min-height: 20px; }
#saved { color: var(--settings-success); font-size: 12px; }
button { min-height: 32px; padding: 5px 14px; border: 1px solid var(--settings-contrast-border); border-radius: var(--settings-radius-action); font: inherit; font-size: 13px; line-height: 20px; color: var(--settings-button-fg); background: var(--settings-button-bg); cursor: pointer; transition: background-color var(--settings-duration) var(--settings-ease), color var(--settings-duration) var(--settings-ease), border-color var(--settings-duration) var(--settings-ease); }
button:hover:not(:disabled):not(.category):not(.header-action):not(.secondary):not(.disclosure-row) { background: var(--settings-button-hover); }
button.secondary { color: var(--settings-button-secondary-fg); background: var(--settings-button-secondary-bg); }
button.secondary:hover:not(:disabled):not(.disclosure-row) { background: var(--settings-button-secondary-hover); }
button:disabled { opacity: .5; cursor: default; }
.row-control > button.secondary, .update-actions > button { width: 100%; min-width: 120px; }
.disclosure-row { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; min-height: 0; margin: 0; padding: 13px 16px 14px; border: 0; border-radius: 0; background: transparent; color: var(--settings-fg); font: inherit; text-align: left; cursor: pointer; }
.disclosure-row:hover { background: var(--settings-hover); }
.disclosure-row > span:first-child { display: block; min-width: 0; }
.disclosure-row > span:first-child > span:first-child { display: block; font-size: 13px; line-height: 20px; }
.disclosure-row .hint { display: block; }
.disclosure-row > span:last-child { flex: none; color: var(--settings-muted); font-size: 18px; line-height: 20px; }
button:focus-visible, a:focus-visible { outline: 2px solid var(--settings-accent); outline-offset: 2px; }
[hidden] { display: none !important; }
body.vscode-high-contrast .card, body.vscode-high-contrast-light .card { border-color: var(--vscode-contrastBorder); }
body.vscode-high-contrast .row, body.vscode-high-contrast-light .row { outline: 1px solid var(--vscode-contrastBorder); outline-offset: -1px; }
body.vscode-reduce-motion { --settings-duration: 0ms; }
@media (prefers-reduced-motion: reduce) { :root { --settings-duration: 0ms; } }
@media (max-width: 900px) {
  main { grid-template-columns: 160px minmax(0, 1fr); column-gap: 24px; padding: 24px 20px 0; }
  .row { grid-template-columns: minmax(0, 1fr) 260px; column-gap: 16px; }
}
@media (max-width: 640px) {
  body { overflow: auto; }
  main { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); grid-template-areas: "header" "sidebar" "content"; height: auto; min-height: 100vh; padding: 20px 16px 0; row-gap: 16px; }
  .settings-header h1 { font-size: 19px; }
  .sidebar { overflow: visible; padding: 0; }
  .categories { display: flex; flex-wrap: wrap; gap: 4px; }
  .category { width: auto; }
  .settings-content { overflow: visible; padding-bottom: 32px; }
  .row { grid-template-columns: minmax(0, 1fr); row-gap: 10px; }
  .row-text { padding-top: 0; }
  .row-control { justify-content: flex-start; }
  .row-control .toggle { margin-left: 0; }
  .row-control > button.secondary { min-width: 0; }
  .update-actions { align-items: flex-start; }
  .inline-status { text-align: left; }
}
</style>
</head>
<body><main>
<header class="settings-header">
<div>
<h1>ShortestPath IDE 设置</h1>
<p>${description}</p>
</div>
<div class="header-actions">
${reportBugHtml}
${buyMeACoffeeHtml}
</div>
</header>
<aside class="sidebar">
<nav class="categories" aria-label="设置分类">
${renderCategories(schema, initialCategory)}
</nav>
</aside>
<div class="settings-content" id="settingsContent" role="region" aria-labelledby="categoryTitle">
<h2 id="categoryTitle">${escapeHtmlText(schema.categories.find(category => category.id === initialCategory)?.label ?? schema.categories[0]?.label ?? '')}</h2>
${renderSections(schema, previewText, initialCategory)}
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
  byId('completeFunctionParameters').checked = !!state.completeFunctionParameters;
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
byId('reportBug').addEventListener('click', () => vscode.postMessage({ type: 'reportBug' }));
byId('configureLocale').addEventListener('click', () => vscode.postMessage({ type: 'configureLocale' }));
byId('gettingStarted').addEventListener('click', () => vscode.postMessage({ type: 'gettingStarted' }));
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
function apply(state) { Object.entries(state).forEach(([key, value]) => { const control = byId(key); if (!control) return; if (control.type === 'checkbox') control.checked = !!value; else control.value = value; }); }
document.querySelectorAll('input, select').forEach(control => {
  const immediate = control.type === 'checkbox' || control.tagName === 'SELECT';
  const read = () => control.type === 'checkbox' ? control.checked : control.type === 'number' ? Number(control.value) : control.value;
  control.addEventListener('input', () => saveSetting(control.id, read(), immediate ? 0 : 250));
  control.addEventListener('change', () => saveSetting(control.id, read(), 0));
});
byId('openFile').addEventListener('click', () => { flushSettingsSave(); vscode.postMessage({ type: 'openFile' }); });
apply(${serializedState});
</script></body></html>`;
}
