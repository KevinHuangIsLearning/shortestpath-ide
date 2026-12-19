/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

exports.activate = context => { void benchmark(context); };

async function observeClangd(root) {
	const uri = vscode.Uri.file(path.join(root, 'project', 'main.cpp'));
	const deadline = Date.now() + 20000;
	const marks = { probeStartMs: Date.now() };
	while (Date.now() < deadline) {
		const doc = vscode.workspace.textDocuments.find(candidate => candidate.uri.toString() === uri.toString());
		const offset = doc?.getText().indexOf('spideMissing') ?? -1;
		if (offset >= 0 && vscode.extensions.getExtension('llvm-vs-code-extensions.vscode-clangd')?.isActive) {
			const position = doc.positionAt(offset);
			if (vscode.languages.getDiagnostics(uri).some(diagnostic =>
				diagnostic.severity === vscode.DiagnosticSeverity.Error && diagnostic.range.contains(position))) {
				marks.diagnosticMs ??= Date.now();
				const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, position, '.');
				if (list?.items.some(item => item.kind === vscode.CompletionItemKind.Field &&
					(item.label.label ?? item.label).trim() === 'spideAnswer')) {
					return { ...marks, completionMs: Date.now() };
				}
			}
		}
		await sleep(50);
	}
	throw new Error('Missing C++ ' + (marks.diagnosticMs ? 'member completion' : 'diagnostic'));
}

async function benchmark(context) {
	const root = path.dirname(path.dirname(context.extensionPath));
	let result = path.join(root, 'result.json');
	try {
		await fs.writeFile(path.join(root, 'ready'), String(process.pid));
		if (context.extension.packageJSON.checkClangd) {
			result = path.join(root, 'clangd.json');
			await fs.writeFile(result, JSON.stringify(await observeClangd(root)));
			result = path.join(root, 'result.json');
		}
		if (context.extension.packageJSON.startupOnly) { return; }
		while (!await fs.stat(path.join(root, 'run')).catch(() => false)) {
			await sleep(100);
		}
		// Snapshot existing host marks before the judge command can activate more extensions.
		const hostMarks = globalThis.MonacoPerformanceMarks?.getMarks().filter(entry =>
			entry.name.startsWith('code/extHost/') || ['code/timeOrigin', 'code/fork/start', 'code/didLoadNls'].includes(entry.name)) ?? [];
		const samples = Array.from({ length: 10 }, (_, i) => ({
			input: i + ' 17\n', output: (i + 17) + '\n'
		}));
		const output = [];
		const phases = [];
		const start = performance.now();
		const verdict = await vscode.commands.executeCommand('judger.selfTestEnvironment', {
			sourcePath: path.join(root, 'project', 'judge.cpp'),
			samples,
			onPhase(phase, index) {
				phases.push({ phase, index, start: performance.now() });
			},
			reportProgress(event) {
				if (event.type === 'compilerOutput') { output.push(event.text); }
			}
		});
		const end = performance.now();
		const judgeMs = Math.round(end - start);
		if (!verdict?.success) {
			throw new Error(JSON.stringify({ verdict, output }));
		}
		// Older installed builds report only the total. Never infer a missing boundary.
		let judgePhasesMs;
		if (phases.length) {
			phases.unshift({ phase: 'command', start });
			judgePhasesMs = {};
			for (const [i, { phase, index, start }] of phases.entries()) {
				const ms = +((phases[i + 1]?.start ?? end) - start).toFixed(3);
				if (index === undefined) {
					judgePhasesMs[phase] = ms;
				} else {
					const sample = index === -1 ? 'wrongAnswer' : 'sample' + index;
					(judgePhasesMs[sample] ??= {})[phase] = ms;
				}
			}
		}
		await fs.writeFile(result, JSON.stringify({ judgeMs, judgePhasesMs, hostMarks }));
		if (await fs.readFile(path.join(root, 'run'), 'utf8') === 'settings') {
			result = path.join(root, 'settings-check.json');
			while (!await fs.stat(path.join(root, 'open-settings')).catch(() => false)) {
				await sleep(100);
			}
			await vscode.commands.executeCommand('workbench.action.openSettingsJson');
			const deadline = Date.now() + 15000;
			let lastCheck;
			while (Date.now() < deadline) {
				const doc = vscode.window.activeTextEditor?.document;
				const active = vscode.extensions.getExtension('vscode.json-language-features')?.isActive;
				lastCheck = { active, language: doc?.languageId, file: doc && path.basename(doc.uri.path) };
				if (doc?.uri.path.endsWith('/settings.json') && active) {
					// Query inside a property key, where a user would invoke completion.
					const position = doc.positionAt(doc.getText().indexOf('"') + 1);
					const suggestions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, position);
					const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri);
					lastCheck.suggestions = suggestions?.items.length;
					lastCheck.fontSizeCompletion = suggestions?.items.some(item => (item.label.label ?? item.label).includes('editor.fontSize')) ?? false;
					lastCheck.settingsSymbol = symbols?.some(symbol => symbol.name === 'window.restoreWindows') ?? false;
					if (lastCheck.settingsSymbol && lastCheck.fontSizeCompletion) {
						await vscode.commands.executeCommand('workbench.action.openSettings2');
						await fs.writeFile(result, JSON.stringify(lastCheck));
						return;
					}
				}
				await sleep(250);
			}
			throw new Error('Settings JSON symbols or completion unavailable ' + JSON.stringify(lastCheck));
		}
	} catch (error) {
		await fs.writeFile(result, JSON.stringify({ error: String(error) }));
	}
}
