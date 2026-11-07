/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkClangdSystemHeaders, diagnoseClangdSystemHeaders } from '../clangdSystemHeaders';

suite('clangd system header diagnostics', () => {
	test('reports failed query-driver system include extraction', () => {
		assert.deepStrictEqual(
			diagnoseClangdSystemHeaders('E[20:50:12.126] System include extraction: driver clang not found in PATH'),
			{
				status: 'error',
				detail: 'clangd 无法从当前 C++ 编译器提取系统头文件：driver clang not found in PATH'
			}
		);
	});

	test('reports a missing GNU umbrella header', () => {
		assert.strictEqual(
			diagnoseClangdSystemHeaders('error: <bits/stdc++.h> file not found').status,
			'error'
		);
	});

	test('accepts a successful clangd check', () => {
		assert.strictEqual(diagnoseClangdSystemHeaders('ASTWorker building file').status, 'ok');
	});

	test('reports an unsuccessful clangd check without a recognized header error', () => {
		assert.strictEqual(diagnoseClangdSystemHeaders('clangd exited after checking the file', false).status, 'error');
	});
});

test('LSP diagnostic passes fallback flags and reads fragmented server messages', async t => {
	const directory = mkdtempSync(join(tmpdir(), 'shortestpath-header-diagnostic-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const file = join(directory, 'check.cpp');
	writeFileSync(file, '#include <bits/stdc++.h>\n');
	const server = `
let buffer = Buffer.alloc(0), flags;
const send = message => {
	const data = JSON.stringify({jsonrpc:'2.0', ...message});
	const frame = 'Content-Length: '+Buffer.byteLength(data)+'\\r\\n\\r\\n'+data;
	process.stdout.write(frame.slice(0, 8)); process.stdout.write(frame.slice(8));
};
process.stdin.on('data', chunk => {
	buffer = Buffer.concat([buffer, chunk]);
	while (true) {
		const end = buffer.indexOf('\\r\\n\\r\\n'); if(end < 0) return;
		const length = Number(/Content-Length: (\\d+)/.exec(buffer.subarray(0,end).toString())[1]);
		if(buffer.length < end+4+length) return;
		const message = JSON.parse(buffer.subarray(end+4,end+4+length).toString());
		buffer = buffer.subarray(end+4+length);
		if(message.method === 'initialize') {
			flags = message.params.initializationOptions.fallbackFlags;
			send({id:message.id, result:{capabilities:{}}});
		} else if(message.method === 'textDocument/didOpen') {
			const correct = flags.includes('-DHEADER_TEST') && message.params.textDocument.text.includes('bits/stdc++.h');
			send({method:'textDocument/publishDiagnostics', params:{uri:message.params.textDocument.uri, diagnostics:correct ? [] : [{severity:1,message:'bits/stdc++.h file not found'}]}});
		}
	}
});`;
	assert.deepEqual(await checkClangdSystemHeaders(process.execPath, ['-e', server], file, ['-DHEADER_TEST']), { output: '', succeeded: true });
	assert.deepEqual(await checkClangdSystemHeaders(process.execPath, ['-e', server], file, []), { output: 'bits/stdc++.h file not found', succeeded: false });
	await assert.rejects(checkClangdSystemHeaders(process.execPath, ['-e', 'process.stderr.write("server failed"); process.exit(2)'], file, []), /server failed/);
});
