/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Check through LSP so fallback flags and project configuration match the editor. */
export async function checkClangdSystemHeaders(executable: string, args: readonly string[], file: string, fallbackFlags: readonly string[]): Promise<{ output: string; succeeded: boolean }> {
	const uri = pathToFileURL(file).href;
	const source = readFileSync(file, 'utf8');
	return new Promise((resolve, reject) => {
		const child = spawn(executable, args.filter(argument => !/^--(?:check|log|background-index)(?:=|$)/.test(argument)), { cwd: dirname(file), windowsHide: true });
		let buffer = Buffer.alloc(0);
		let stderr = '';
		let finished = false;
		const finish = (error?: Error, result?: { output: string; succeeded: boolean }) => {
			if (finished) { return; }
			finished = true;
			clearTimeout(timer);
			child.kill();
			if (error) { reject(error); } else { resolve(result!); }
		};
		const timer = setTimeout(() => finish(new Error('clangd diagnostic timed out')), 10_000);
		const send = (message: object) => {
			const body = JSON.stringify({ jsonrpc: '2.0', ...message });
			child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
		};
		child.on('error', error => finish(error));
		child.stdin.on('error', error => finish(error));
		child.on('exit', () => finish(new Error(stderr || 'clangd exited before publishing diagnostics')));
		child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-65536); });
		child.stdout.on('data', (chunk: Buffer) => {
			buffer = Buffer.concat([buffer, chunk]);
			try {
				while (!finished) {
					const end = buffer.indexOf('\r\n\r\n');
					if (end < 0) { return; }
					const length = Number(/Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString())?.[1]);
					if (!Number.isFinite(length)) { throw new Error('Invalid clangd LSP response'); }
					if (buffer.length < end + 4 + length) { return; }
					const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString()) as {
						id?: number; method?: string; error?: { message: string };
						params?: { uri?: string; diagnostics?: { severity?: number; message: string }[] };
					};
					buffer = buffer.subarray(end + 4 + length);
					if (message.id === 1) {
						if (message.error) { throw new Error(message.error.message); }
						send({ method: 'initialized', params: {} });
						send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: /\.(?:c|m)$/i.test(file) ? 'c' : 'cpp', version: 1, text: source } } });
					} else if (message.method === 'textDocument/publishDiagnostics' && message.params?.uri === uri) {
						const errors = (message.params.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1);
						finish(undefined, { output: errors.map(diagnostic => diagnostic.message).join('\n'), succeeded: errors.length === 0 });
					}
				}
			} catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
		});
		send({ id: 1, method: 'initialize', params: { processId: process.pid, rootUri: pathToFileURL(dirname(file)).href, capabilities: {}, initializationOptions: { fallbackFlags } } });
	});
}

export type ClangdSystemHeadersDiagnostic = {
	status: 'ok' | 'error';
	detail: string;
};

export function diagnoseClangdSystemHeaders(output: string, succeeded = true): ClangdSystemHeadersDiagnostic {
	const includeExtractionFailure = output.match(/System include extraction:\s*([^\r\n]+)/i);
	if (includeExtractionFailure) {
		return {
			status: 'error',
			// allow-any-unicode-next-line
			detail: `clangd 无法从当前 C++ 编译器提取系统头文件：${includeExtractionFailure[1]}`
		};
	}
	if (/(?:bits[\\/]stdc\+\+\.h|<bits\/stdc\+\+\.h>).*?(?:no such file|file not found|not found)/i.test(output)) {
		return {
			status: 'error',
			// allow-any-unicode-next-line
			detail: 'clangd 无法解析 <bits/stdc++.h>。请检查 clangd 的默认编译参数、编译器路径及项目配置。'
		};
	}
	if (!succeeded) {
		return {
			status: 'error',
			// allow-any-unicode-next-line
			detail: 'clangd 未能完成当前 C++ 文件的检查。请检查源文件诊断、默认编译参数及项目配置。'
		};
	}
	return {
		status: 'ok',
		// allow-any-unicode-next-line
		detail: 'clangd 已成功检查当前 C++ 文件的系统头文件。'
	};
}
