/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import * as vscode from 'vscode';
import { localize, localizeFormat, localizeWebviewHtml } from './localization';
import { checkClangdSystemHeaders, diagnoseClangdSystemHeaders } from './clangdSystemHeaders';
import type { SettingsPageHost } from './settingsNavigation';

type DiagnosticStatus = 'ok' | 'warning' | 'error';
type DiagnosticItem = { label: string; status: DiagnosticStatus; detail: string; path?: string; repairable?: boolean };

export function registerToolchainDiagnostics(context: vscode.ExtensionContext): void {
	context.subscriptions.push(vscode.commands.registerCommand('shortestpath.openToolchainDiagnostics', () => openToolchainDiagnostics(context)));
}

export async function openToolchainDiagnostics(context: vscode.ExtensionContext, host?: SettingsPageHost): Promise<void> {
	const sourcePath = getActiveCppSourcePath();
	const standalone = host ? undefined : vscode.window.createWebviewPanel('shortestpath.toolchainDiagnostics', localize('编程环境检查'), { viewColumn: vscode.ViewColumn.Active, preserveFocus: true }, { enableScripts: true, modal: true, retainContextWhenHidden: true });
	const panel = host ?? standalone!;
	let active = true;
	let refreshGeneration = 0;
	const refresh = async () => {
		const generation = ++refreshGeneration;
		const items = await collectDiagnostics(getActiveCppSourcePath() ?? sourcePath);
		if (!active || generation !== refreshGeneration) { return; }
		await panel.webview.postMessage({ type: 'state', value: { items, needsRepair: items.some(item => item.status === 'error' || (item.status === 'warning' && item.repairable !== false)) } });
	};
	panel.webview.onDidReceiveMessage(async message => {
		if (message?.type === 'refresh') {
			await refresh();
		} else if (message?.type === 'redetect') {
			await vscode.commands.executeCommand('shortestpath.redetectToolchain');
			await refresh();
		} else if (message?.type === 'repair') {
			host?.close?.();
			standalone?.dispose();
			await vscode.commands.executeCommand('shortestpath.repairToolchain');
		} else if (message?.type === 'openPath' && typeof message.path === 'string') {
			const target = fs.existsSync(message.path) && fs.statSync(message.path).isDirectory() ? message.path : path.dirname(message.path);
			await vscode.env.openExternal(vscode.Uri.file(target));
		}
	}, undefined, context.subscriptions);
	const configurationListener = vscode.workspace.onDidChangeConfiguration(event => {
		if (active && (!standalone || standalone.visible) && (event.affectsConfiguration('clangd.arguments') || event.affectsConfiguration('clangd.fallbackFlags') || event.affectsConfiguration('clangd.path') || event.affectsConfiguration('judger.language.cpp.Command') || event.affectsConfiguration('c-cpp-compile-run.cpp-compiler'))) {
			void refresh();
		}
	});
	const viewStateListener = standalone?.onDidChangeViewState(event => {
		if (event.webviewPanel.visible) {
			void refresh();
		}
	});
	panel.onDidDispose(() => { active = false; configurationListener.dispose(); viewStateListener?.dispose(); });
	panel.webview.html = localizeWebviewHtml(getHtml());
	await refresh();
}

async function collectDiagnostics(sourcePath: string | undefined): Promise<DiagnosticItem[]> {
	const configuration = vscode.workspace.getConfiguration(undefined, sourcePath ? vscode.Uri.file(sourcePath) : null);
	const compiler = configuration.get<string>('judger.language.cpp.Command') ?? '';
	const compileRunCompiler = configuration.get<string>('c-cpp-compile-run.cpp-compiler') ?? '';
	const clangd = configuration.get<string>('clangd.path') ?? '';
	const clangdArguments = configuration.get<unknown>('clangd.arguments');
	const cphFlags = configuration.get<string>('judger.language.cpp.Args') ?? '';
	const compileRunFlags = configuration.get<string>('c-cpp-compile-run.cpp-flags') ?? '';
	const items: DiagnosticItem[] = [];
	items.push(await executableDiagnostic(localize('C++ 编译器（Judger）'), compiler, ['--version']));
	items.push(await executableDiagnostic('clangd', clangd, ['--version']));
	items.push({
		label: localize('C/C++ Compile Run 编译器'),
		status: compileRunCompiler === compiler && !!compiler ? 'ok' : 'warning',
		detail: compileRunCompiler === compiler && !!compiler ? localize('与 Judger 使用相同编译器。') : localizeFormat('当前：{0}{1}', compileRunCompiler || localize('未配置'), compiler ? localizeFormat('；Judger：{0}', compiler) : ''),
		path: compileRunCompiler || undefined
	});
	items.push({
		label: localize('编译选项'),
		status: cphFlags === compileRunFlags && !!cphFlags ? 'ok' : 'warning',
		detail: cphFlags === compileRunFlags && !!cphFlags ? localizeFormat('Judger 与 Compile Run 一致：{0}', cphFlags) : localizeFormat('Judger：{0}；Compile Run：{1}', cphFlags || localize('未配置'), compileRunFlags || localize('未配置'))
	});
	const queryDriver = Array.isArray(clangdArguments) && clangdArguments.includes(`--query-driver=${compiler}`);
	items.push({
		label: 'clangd Query Driver',
		status: compiler && queryDriver ? 'ok' : 'warning',
		detail: compiler && queryDriver ? localizeFormat('已指向 {0}', compiler) : localize('clangd 未配置与当前 C++ 编译器匹配的 --query-driver。')
	});
	items.push(await clangdSystemHeadersDiagnostic(clangd, Array.isArray(clangdArguments) ? clangdArguments.filter((argument): argument is string => typeof argument === 'string') : [], sourcePath, configuration.get<string[]>('clangd.fallbackFlags') ?? []));
	for (const extension of [
		{ id: 'shortestpath.judger', label: 'ShortestPath Judger' },
		{ id: 'danielpinto8zz6.c-cpp-compile-run', label: 'C/C++ Compile Run' },
		{ id: 'llvm-vs-code-extensions.vscode-clangd', label: 'clangd 扩展' }
	]) {
		const installed = vscode.extensions.getExtension(extension.id);
		items.push({ label: extension.label, status: installed ? 'ok' : 'error', detail: installed ? localizeFormat('已安装（{0}）。', installed.packageJSON.version ?? localize('未知版本')) : localize('未安装或未随应用打包。') });
	}
	return items;
}

async function clangdSystemHeadersDiagnostic(clangd: string, clangdArguments: string[], sourcePath: string | undefined, fallbackFlags: string[]): Promise<DiagnosticItem> {
	if (!sourcePath) {
		return {
			label: localize('clangd 系统头文件'),
			status: 'warning',
			detail: localize('请先打开一个 C/C++ 源文件，再重新检测。诊断会使用当前 clangd 默认编译参数，并保留项目配置优先。'),
			repairable: false
		};
	}
	if (!clangd || !fs.existsSync(clangd)) {
		return { label: localize('clangd 系统头文件'), status: 'error', detail: localize('clangd 未配置或路径不存在，无法检查系统头文件。'), path: clangd || undefined };
	}
	try {
		const result = await checkClangdSystemHeaders(clangd, clangdArguments, sourcePath, fallbackFlags);
		const diagnostic = diagnoseClangdSystemHeaders(result.output, result.succeeded);
		return { label: localize('clangd 系统头文件'), ...diagnostic, detail: localize(diagnostic.detail), path: clangd };
	} catch (error) {
		return { label: localize('clangd 系统头文件'), status: 'error', detail: localizeFormat('无法运行检查：{0}', error instanceof Error ? error.message : String(error)), path: clangd };
	}
}

function getActiveCppSourcePath(): string | undefined {
	const document = vscode.window.activeTextEditor?.document;
	if (!document || document.uri.scheme !== 'file' || !['c', 'cpp', 'cuda-cpp', 'objective-c', 'objective-cpp'].includes(document.languageId)) {
		return undefined;
	}
	return document.uri.fsPath;
}

async function executableDiagnostic(label: string, executable: string, args: string[]): Promise<DiagnosticItem> {
	if (!executable) { return { label, status: 'error', detail: localize('未配置路径。') }; }
	if (!fs.existsSync(executable)) { return { label, status: 'error', detail: localizeFormat('找不到文件：{0}', executable), path: executable }; }
	try {
		const output = await run(executable, args);
		if (process.platform === 'darwin' && label.startsWith('C++ 编译器') && /apple clang/i.test(output)) {
			return { label, status: 'warning', detail: localize('检测到 Apple Clang 的 g++ 兼容包装器；可以使用，但推荐安装 Homebrew GCC 以保持竞赛环境一致。'), path: executable };
		}
		return { label, status: 'ok', detail: output.split(/\r?\n/).find(Boolean)?.trim() || localize('可执行文件可正常启动。'), path: executable };
	} catch (error) {
		return { label, status: 'error', detail: localizeFormat('无法运行：{0}', error instanceof Error ? error.message : String(error)), path: executable };
	}
}

function run(executable: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => execFile(executable, args, { timeout: 8000, windowsHide: true }, (error, stdout, stderr) => error ? reject(error) : resolve(`${stdout}\n${stderr}`)));
}

function getHtml(): string {
	return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';"><style>body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font-family:var(--vscode-font-family)}main{max-width:900px;margin:auto;padding:40px 28px}h1{margin:0 0 8px;font-size:20px}p{color:var(--vscode-descriptionForeground);line-height:1.55}.toolbar{display:flex;gap:10px;margin:24px 0}button{border:0;border-radius:var(--vscode-cornerRadius-circle, 999px);padding:8px 14px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);font:inherit;cursor:pointer}.repair{background:var(--vscode-inputValidation-warningBackground);color:var(--vscode-inputValidation-warningForeground)}.list{border:1px solid var(--vscode-editorWidget-border);border-radius:var(--vscode-cornerRadius-xLarge, 12px);background:color-mix(in srgb, var(--vscode-foreground) 4%, var(--vscode-editor-background));overflow:hidden}.item{display:grid;grid-template-columns:minmax(70px,auto) minmax(100px,1fr) minmax(0,2fr) auto;gap:14px;align-items:start;padding:16px;border-bottom:1px solid var(--vscode-editorWidget-border)}.item:last-child{border:0}.result{font-size:12px}.ok{color:var(--vscode-testing-iconPassed)}.warning{color:var(--vscode-editorWarning-foreground)}.error{color:var(--vscode-errorForeground)}.label{font-weight:600}.detail{color:var(--vscode-descriptionForeground);font-family:var(--vscode-editor-font-family);font-size:12px;overflow-wrap:anywhere}.open{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:5px 9px;font-size:12px}@media(max-width:620px){.toolbar{flex-wrap:wrap}.item{grid-template-columns:auto minmax(0,1fr)}.detail,.open{grid-column:2;justify-self:start}}</style></head><body><main><h1>编程环境检查</h1><p>查看编译、运行和代码提示的检查结果。</p><div class="toolbar"><button id="refresh">重新检测</button><button id="redetect">重新查找编译器</button><button id="repair" class="repair" hidden>修复编程环境</button></div><div id="list" class="list"></div></main><script>const vscode=acquireVsCodeApi();const list=document.getElementById('list'),repair=document.getElementById('repair');document.getElementById('refresh').onclick=()=>vscode.postMessage({type:'refresh'});document.getElementById('redetect').onclick=()=>vscode.postMessage({type:'redetect'});repair.onclick=()=>vscode.postMessage({type:'repair'});window.addEventListener('message',event=>{if(event.data?.type!=='state')return;repair.hidden=!event.data.value.needsRepair;list.replaceChildren(...event.data.value.items.map(item=>{const row=document.createElement('div');row.className='item';row.innerHTML='<span class="result"></span><span class="label"></span><span class="detail"></span>';const result=row.querySelector('.result');result.classList.add(item.status);result.textContent={ok:'正常',warning:'需要注意',error:'检查失败'}[item.status];row.querySelector('.label').textContent=item.label;row.querySelector('.detail').textContent=item.detail;if(item.path){const button=document.createElement('button');button.className='open';button.textContent='打开目录';button.onclick=()=>vscode.postMessage({type:'openPath',path:item.path});row.append(button);}return row;}));});</script></body></html>`;
}
