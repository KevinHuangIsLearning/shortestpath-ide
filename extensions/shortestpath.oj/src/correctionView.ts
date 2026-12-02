/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { localize, localizeFormat } from './localization';
import type { BridgeCorrectionSnapshot } from './generated/ide-bridge-contract';

export class CorrectionView implements vscode.Disposable {
	private panel: vscode.WebviewPanel | undefined;
	private task: BridgeCorrectionSnapshot | undefined;

	show(task: BridgeCorrectionSnapshot): void {
		this.task = task;
		if (!this.panel) {
			this.panel = vscode.window.createWebviewPanel('shortestpath.correction', localize('AI 订正'), vscode.ViewColumn.Beside, { enableScripts: true });
			this.panel.onDidDispose(() => { this.panel = undefined; });
			this.panel.webview.onDidReceiveMessage(async message => {
				if (message?.command !== 'openCandidate') { return; }
				const code = this.task?.latest_attempt?.corrected_code;
				if (code) { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'cpp', content: code })); }
			});
		}
		const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[char]!));
		const attempt = task.latest_attempt;
		const diagnosis = attempt?.protocol?.diagnosis;
		const lang = vscode.env.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
		const status = localize(correctionStatus(task));
		const round = task.current_round > 0 && task.max_rounds > 0
			? localizeFormat('第 {0} 轮，最多 {1} 轮', String(task.current_round), String(task.max_rounds))
			: '';
		const nonce = randomBytes(16).toString('base64');
		this.panel.webview.html = `<!doctype html>
<html lang="${lang}"><head>
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<style>
		body { margin: 0; color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); font: var(--vscode-font-size, 13px)/1.5 var(--vscode-font-family); }
		main { max-width: 920px; margin: auto; padding: 24px; overflow-wrap: anywhere; }
		h1 { margin: 0 0 8px; font-size: 20px; }
		h2 { margin: 0 0 8px; font-size: 13px; }
		section { margin-block: 24px; }
		dl { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 16px 0; padding: 12px; background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: var(--vscode-cornerRadius-xLarge, 12px); }
		dt, .round { color: var(--vscode-descriptionForeground); }
		dd { margin: 0; }
		pre { padding: 12px; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--vscode-textCodeBlock-background); border-radius: var(--vscode-cornerRadius-large, 8px); font-family: var(--vscode-editor-font-family, monospace); }
		button { min-height: 28px; padding: 4px 12px; font: inherit; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: var(--vscode-cornerRadius-circle, 999px); }
		button:hover { background: var(--vscode-button-hoverBackground); }
		button:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
		[role="alert"] { color: var(--vscode-errorForeground); }
		@media (max-width: 480px) { main { padding: 16px; } }
	</style>
</head><body><main>
	<h1>${localize('AI 订正')}</h1>
	<div role="status"><strong>${status}</strong>${round ? ` <span class="round">${round}</span>` : ''}</div>
	<dl>
		<div><dt>${localize('费用')}</dt><dd>${task.cost_amount} ${escape(task.cost_currency)}</dd></div>
		<div><dt>${localize('退款')}</dt><dd>${task.refund_amount} ${escape(task.cost_currency)}</dd></div>
	</dl>
	${task.error_message ? `<p role="alert" data-i18n-ignore>${escape(task.error_message)}</p>` : ''}
	${diagnosis ? `<section><h2>${localize('发现的问题')}</h2><div data-i18n-ignore><p>${escape(diagnosis.summary ?? '')}</p>${diagnosis.issue?.length ? `<ul>${diagnosis.issue.map(issue => `<li>${escape(issue)}</li>`).join('')}</ul>` : ''}</div></section>` : ''}
	${attempt?.verification_verdict ? `<section><h2>${localize('验证结果')}</h2><p data-i18n-ignore>${escape(attempt.verification_verdict)}</p></section>` : ''}
	${attempt?.unified_diff ? `<section><h2>${localize('代码改动')}</h2><pre data-i18n-ignore>${escape(attempt.unified_diff)}</pre></section>` : ''}
	${attempt?.corrected_code ? `<section><h2>${localize('订正后的代码')}</h2><button id="candidate">${localize('在编辑器中打开')}</button><pre data-i18n-ignore>${escape(attempt.corrected_code)}</pre></section>` : ''}
</main><script nonce="${nonce}">const vscode=acquireVsCodeApi();document.getElementById('candidate')?.addEventListener('click',()=>vscode.postMessage({command:'openCandidate'}));</script></body></html>`;
	}

	dispose(): void { this.panel?.dispose(); this.panel = undefined; }
}

function correctionStatus(task: BridgeCorrectionSnapshot): string {
	switch (task.status) {
		case 'pending':
		case 'queued': return '等待订正';
		case 'timeout': return '订正超时';
		case 'cancelled': return '订正已取消';
		case 'exhausted': return '已达到订正次数上限';
		case 'approach_wrong': return '解题思路需要调整';
		case 'unrelated_submission': return '提交的代码与题目不匹配';
		case 'stale': return '这次订正已失效';
		case 'system_error':
		case 'failed': return '订正失败';
		case 'succeeded':
		case 'completed': return '订正已结束';
		default: return task.finished_at ? '订正已结束' : '正在订正…';
	}
}
