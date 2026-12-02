/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import { localize, localizeFormat, localizeWebviewHtml } from './localization';
import type { SettingsPageHost } from './settingsNavigation';

type Field = { key: string; label: string; hint?: string; options?: readonly { value: string; label: string }[] };
type Mapping = Record<string, Record<string, string>>;

const ojFields: Field[] = [
	{ key: 'host', label: localize('域名（键）') }, { key: 'oj', label: localize('OJ 代号') }, { key: 'ojName', label: localize('OJ 名称') },
	{ key: 'contestIdRegex', label: localize('比赛 ID 正则') }, { key: 'problemIdRegex', label: localize('题目 ID 正则') },
	{ key: 'problemSource', label: localize('题面来源'), hint: localize('留空时使用 Judger 设置中的默认题面来源。'), options: [{ value: '', label: localize('使用默认值') }, { value: 'vjudge', label: 'VJudge' }, { value: 'original', label: localize('原 OJ') }, { value: 'none', label: localize('不显示') }] }
];
const vjudgeFields: Field[] = [
	{ key: 'name', label: localize('VJudge OJ 名称（键）') }, { key: 'urlTemplate', label: localize('原题 URL 模板'), hint: localize('可用 {contestId}、{problemId}') },
	{ key: 'problemIdRegex', label: localize('题号正则') }, { key: 'compositeFormat', label: localize('组合题号格式') }, { key: 'vjudgeUrlKey', label: localize('VJudge URL 名称覆盖') }
];

export function openOjMappings(host?: SettingsPageHost): void { open(localize('在线评测映射'), 'ojMapping', ojFields, host); }
export function openVjudgeMappings(host?: SettingsPageHost): void { open(localize('VJudge 映射'), 'vjudgeOjNames', vjudgeFields, host); }

function open(title: string, setting: 'ojMapping' | 'vjudgeOjNames', fields: readonly Field[], host?: SettingsPageHost): void {
	const current = vscode.workspace.getConfiguration('judger.general').get<Record<string, unknown>>(setting) ?? {};
	const entries = Object.entries(current).map(([name, value]) => {
		const entry = { [fields[0].key]: name, ...(objectStrings(value)) };
		return setting === 'ojMapping' && entry.oj === 'ShortestPath' ? { ...entry, problemSource: 'none' } : entry;
	});
	const panel = host ?? vscode.window.createWebviewPanel(`shortestpath.${setting}`, title, vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
	panel.webview.html = localizeWebviewHtml(html(title, fields, entries));
	panel.webview.onDidReceiveMessage(async message => {
		if (message?.type !== 'save' || !Array.isArray(message.entries)) { return; }
		try {
			const result: Mapping = {};
			for (const input of message.entries as Record<string, unknown>[]) {
				const name = string(input[fields[0].key]);
				if (!name) { throw new Error(localizeFormat('“{0}”不能为空。', fields[0].label)); }
				if (result[name]) { throw new Error(localizeFormat('“{0}”重复。', name)); }
				const item: Record<string, string> = {};
				for (const field of fields.slice(1)) { const value = string(input[field.key]); if (value) { item[field.key] = value; } }
				result[name] = item;
			}
			await vscode.workspace.getConfiguration('judger.general').update(setting, result, vscode.ConfigurationTarget.Global);
			await panel.webview.postMessage({ type: 'saved' });
		} catch (error) { await panel.webview.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }); }
	});
}

function objectStrings(value: unknown): Record<string, string> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) { return {}; }
	return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => typeof item === 'string' ? [[key, item]] : []));
}
function string(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

function html(title: string, fields: readonly Field[], entries: readonly Record<string, string>[]): string {
	const initial = JSON.stringify(entries).replace(/</g, '\\u003c');
	const fieldData = JSON.stringify(fields).replace(/</g, '\\u003c');
	return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';"><style>body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font-family:var(--vscode-font-family)}main{max-width:1050px;margin:auto;padding:34px 28px}.entry{border:1px solid var(--vscode-editorWidget-border);border-radius:var(--vscode-cornerRadius-xLarge, 12px);background:color-mix(in srgb, var(--vscode-foreground) 4%, var(--vscode-editor-background));padding:12px;margin:12px 0}.row{display:grid;grid-template-columns:minmax(130px,2fr) minmax(0,3fr);gap:12px;align-items:center;padding:6px 0}.hint{font-size:12px;color:var(--vscode-descriptionForeground)}input,select{width:100%;box-sizing:border-box;padding:7px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,transparent);border-radius:var(--vscode-cornerRadius-large, 8px);font:inherit}button{padding:7px 12px;border:0;border-radius:var(--vscode-cornerRadius-circle, 999px);margin-right:8px;background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.danger{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}#error{color:var(--vscode-errorForeground)}@media(max-width:650px){.row{grid-template-columns:1fr}}@media(max-width:620px){.row{grid-template-columns:minmax(0,1fr);gap:6px}}</style></head><body><main><h1>${title}</h1><p>以条目方式配置；留空的可选字段不会写入。正则请使用捕获组表示比赛和题目 ID。</p><div id="entries"></div><button id="add">新增映射</button><button id="save">保存</button><span id="status"></span><p id="error"></p></main><script>const vscode=acquireVsCodeApi(),fields=${fieldData},entries=${initial},root=document.getElementById('entries'),esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),save=()=>vscode.postMessage({type:'save',entries});function control(field,value){if(!field.options)return '<input data-key="'+esc(field.key)+'" value="'+esc(value)+'">';return '<select data-key="'+esc(field.key)+'">'+field.options.map(option=>'<option value="'+esc(option.value)+'"'+(option.value===value?' selected':'')+'>'+esc(option.label)+'</option>').join('')+'</select>'}function render(){root.innerHTML='';entries.forEach((entry,index)=>{const card=document.createElement('div');card.className='entry';const visibleFields=fields.filter(field=>field.key!=='problemSource'||entry.oj!=='ShortestPath');card.innerHTML=visibleFields.map(field=>'<div class="row"><div><b>'+esc(field.label)+'</b>'+(field.hint?'<div class="hint">'+esc(field.hint)+'</div>':'')+'</div>'+control(field,entry[field.key])+'</div>').join('')+'<button class="danger">删除此映射</button>';card.querySelectorAll('input,select').forEach(input=>{const update=()=>entry[input.dataset.key]=input.value;input.oninput=update;input.onchange=()=>{update();if(input.dataset.key==='problemSource')save()}});card.querySelector('button').onclick=()=>{entries.splice(index,1);render()};root.append(card)})}document.getElementById('add').onclick=()=>{entries.push({});render()};document.getElementById('save').onclick=save;window.onmessage=e=>{if(e.data?.type==='saved'){document.getElementById('status').textContent='已保存';document.getElementById('error').textContent=''}if(e.data?.type==='error')document.getElementById('error').textContent=e.data.message};render();</script></body></html>`;
}
