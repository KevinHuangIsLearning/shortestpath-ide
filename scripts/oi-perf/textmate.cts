/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const extension = path.resolve(__dirname, '../../extensions/jeff-hykin.better-cpp-syntax');
const grammars = require(path.join(extension, 'package.json')).contributes.grammars;
const files = new Map(grammars.map(grammar => [grammar.scopeName, path.join(extension, grammar.path)]));
const lines = Array.from({ length: 1000 }, (_, index) => [
	'// \u7b2c ' + index + ' \u4e2a\u8282\u70b9',
	'template<class T> T add' + index + '(T x, T y) {',
	'    return (x + y) % 1000000007;',
	'}',
]).flat();

async function measure(wasm, worker = false) {
	const start = performance.now();
	let textMate;
	let onig;
	if (wasm) {
		const data = fs.readFileSync(path.resolve(__dirname, '../../node_modules/vscode-textmate/release/wasm/vscode-textmate.wasm'));
		textMate = await require('vscode-textmate/wasm').loadWASM({ data });
	} else {
		textMate = require('vscode-textmate');
		onig = require('vscode-oniguruma');
		await onig.loadWASM(fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')));
	}
	const registry = new textMate.Registry({
		onigLib: Promise.resolve(onig),
		async loadGrammar(scope) {
			const file = files.get(scope);
			if (!file) { return null; }
			const data = fs.readFileSync(file, 'utf8');
			if (wasm) { JSON.parse(data); } // Match the workbench's validation before registering the grammar.
			return textMate.parseRawGrammar(data, file);
		},
	});
	try {
		if (worker) {
			const { parse } = await import('../../out/vs/base/common/json.js');
			const settings = ['dark_vs', 'dark_plus'].flatMap(name =>
				parse(fs.readFileSync(path.resolve(__dirname, '../../extensions/theme-defaults/themes', name + '.json'), 'utf8')).tokenColors);
			registry.setTheme({ settings });
		}
		const grammar = await registry.loadGrammar('source.cpp');
		if (worker) { return await measureWorker(textMate, grammar); }
		const ready = performance.now();
		let state = textMate.INITIAL;
		const parts = [];
		for (const line of lines) {
			const result = grammar.tokenizeLine2(line, state);
			state = result.ruleStack;
			parts.push(result.tokens);
		}
		return {
			wasm, loadMs: ready - start, tokenizeMs: performance.now() - ready,
			hash: createHash('sha256').update(JSON.stringify(parts)).digest('hex'),
		};
	} finally {
		registry.dispose();
	}
}

// Use the compiled worker and renderer, substituting structuredClone for the
// message channel so the measurement excludes thread scheduling and painting.
async function measureWorker(tm, grammar) {
	const { TextMateWorkerTokenizer } = await import('../../out/vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateWorkerTokenizer.js');
	const { TextMateWorkerTokenizerController } = await import('../../out/vs/workbench/services/textMate/browser/backgroundTokenization/textMateWorkerTokenizerController.js');
	const { URI } = await import('../../out/vs/base/common/uri.js');
	const { Event } = await import('../../out/vs/base/common/event.js');
	const { constObservable } = await import('../../out/vs/base/common/observable.js');
	const input = [...lines, '/* comment', 'continued */', 'auto s = R"(first', 'second)";'];
	const uri = URI.file('/probe.cpp');
	const states = [], tokens = [], fonts = [];
	const done = Promise.withResolvers();
	let diffCalls = 0, applyCalls = 0, bytes = 0, transferred = 0;
	let received = Promise.resolve();
	let receiverMs = 0;
	const api = {
		...tm,
		diffStateStacksRefEq(a, b) { diffCalls++; return tm.diffStateStacksRefEq(a, b); },
		applyStateStackDiff(a, b) { applyCalls++; return tm.applyStateStackDiff(a, b); },
	};
	const controller = new TextMateWorkerTokenizerController({
		uri, getVersionId: () => 1, getLanguageId: () => 'cpp', getLinesContent: () => input,
		getLineCount: () => input.length, getEOL: () => '\n', onDidChangeContent: Event.None, onDidChangeLanguage: Event.None,
	}, { $acceptNewModel() {}, $acceptMaxTokenizationLineLength() {}, $acceptRemovedModel() {} }, { encodeLanguageId: () => 1 }, {
		setEndState(line, state) { states[line - 1] = state; },
		setTokens(blocks) { tokens.push(...blocks); },
		backgroundTokenizationFinished() {},
		setFontInfo(update) {
			fonts.push(...update.annotations);
			if (states.length === input.length) { done.resolve(); }
		},
	}, { getValue: () => false, onDidChangeConfiguration: Event.None }, constObservable(20000), async () => api);
	const start = performance.now();
	const tokenizer = new TextMateWorkerTokenizer(uri, input, '\n', 1, {
		getOrCreateGrammar: async () => ({ grammar, initialState: tm.INITIAL }),
		getTextMateLib: async () => api, reportTokenizationTime() {},
		setTokensAndStates(version, data, annotations, deltas) {
			received = received.then(async () => {
				const before = performance.now();
				bytes += data.byteLength;
				const args = [controller.controllerId, version, data, annotations, deltas];
				const transfer = args.filter(value => value instanceof ArrayBuffer);
				if (data instanceof ArrayBuffer) { transferred += data.byteLength; }
				await controller.setTokensAndStates(...structuredClone(args, { transfer }));
				receiverMs += performance.now() - before;
			}).catch(done.reject);
		},
	}, 'cpp', 1, 20000);
	const timer = setTimeout(() => done.reject(new Error('Missing final token state')), 10000);
	try {
		await done.promise;
		await received;
		const ms = performance.now() - start;
		const hash = createHash('sha256');
		for (const block of tokens) {
			for (let line = block.startLineNumber; line <= block.endLineNumber; line++) {
				hash.update(JSON.stringify([line, block.getLineTokens(line), tm.diffStateStacksRefEq(tm.INITIAL, states[line - 1])]));
			}
		}
		hash.update(JSON.stringify(fonts));
		return { lines: input.length, ms, receiverMs, diffCalls, applyCalls, bytes, transferred, hash: hash.digest('hex') };
	} finally {
		clearTimeout(timer);
		tokenizer.dispose();
		controller.dispose();
	}
}

// Isolate message processing for dense lines. Recreate the previous typed
// array path on the same data, excluding token generation and hashing.
async function measureTransfer(packed) {
	const { ContiguousMultilineTokensBuilder } = await import('../../out/vs/editor/common/tokens/contiguousMultilineTokensBuilder.js');
	const { packFontTokens, unpackFontTokens } = await import('../../out/vs/workbench/services/textMate/browser/backgroundTokenization/worker/textMateWorkerHost.js');
	const { AnnotationsUpdate } = await import('../../out/vs/editor/common/model/tokens/annotations.js');
	const { deserializeFontTokenOptions } = await import('../../out/vs/editor/common/textModelEvents.js');
	const hash = createHash('sha256');
	let ms = 0, bytes = 0;
	for (let i = 0; i < 20000; i += 200) {
		const builder = new ContiguousMultilineTokensBuilder();
		const fonts = [];
		for (let j = i; j < i + 200; j++) {
			builder.add(j + 1, Uint32Array.from({ length: 64 }, (_, k) => k % 2 === 0 ? k + 2 : 0x2008001));
			fonts.push({ range: { start: j * 65, endExclusive: j * 65 + 64 }, annotation: undefined });
		}
		const data = builder.serialize();
		bytes += data.byteLength;
		const start = performance.now();
		const args = packed ? [data.buffer, packFontTokens(fonts)] : [data, fonts];
		const [raw, font] = structuredClone(args, { transfer: packed ? args : [] });
		const received = new Uint8Array(raw);
		const blocks = ContiguousMultilineTokensBuilder.deserialize(received);
		const info = packed ? unpackFontTokens(font) : AnnotationsUpdate.deserialize(font, deserializeFontTokenOptions());
		ms += performance.now() - start;
		hash.update(received);
		hash.update(JSON.stringify(info.annotations));
		if (blocks.length !== 1) { throw new Error('Expected one block per batch'); }
	}
	return { packed, bytes, ms, hash: hash.digest('hex') };
}

async function measureAnnotations() {
	const { AnnotatedString, AnnotationsUpdate } = await import('../../out/vs/editor/common/model/tokens/annotations.js');
	const { TokenizationFontDecorationProvider } = await import('../../out/vs/editor/common/model/tokens/tokenizationFontDecorationsProvider.js');
	const { OffsetRange } = await import('../../out/vs/editor/common/core/ranges/offsetRange.js');
	const { StringEdit } = await import('../../out/vs/editor/common/core/edits/stringEdit.js');
	const { Emitter } = await import('../../out/vs/base/common/event.js');
	const count = 20000;
	const ranges = Array.from({ length: count }, (_, i) => new OffsetRange(i * 32, i * 32 + 31));
	const annotated = new AnnotatedString(ranges.map((range, annotation) => ({ range, annotation })));
	const edit = StringEdit.replace(new OffsetRange(15, 16), 'abc');
	const start = performance.now();
	const deleted = annotated.applyEdit(edit);
	const editMs = performance.now() - start;
	const hash = createHash('sha256').update(JSON.stringify([annotated.getAllAnnotations(), deleted])).digest('hex');

	let positions = 0, notifications = 0;
	const updates = new Emitter();
	const provider = new TokenizationFontDecorationProvider({
		getPositionAt(offset) { positions++; return { lineNumber: Math.floor(offset / 32) + 1 }; },
		getOffsetAt({ lineNumber, column }) { return (lineNumber - 1) * 32 + column - 1; },
		getLineMaxColumn: () => 32,
	}, { onDidChangeFontTokens: updates.event });
	provider.onDidChangeFont(() => notifications++);
	const batches = [];
	for (let i = 0; i < count; i += 200) {
		batches.push({ changes: AnnotationsUpdate.create(ranges.slice(i, i + 200).map(range => ({ range, annotation: undefined }))) });
	}
	const clearStart = performance.now();
	for (const batch of batches) { updates.fire(batch); }
	const clearMs = performance.now() - clearStart;
	provider.dispose();
	updates.dispose();
	return { count, editMs, hash, clearMs, positions, notifications };
}

async function main() {
	if (process.argv.includes('--annotations')) {
		console.log(JSON.stringify(await measureAnnotations(), null, 2));
		return;
	}
	if (process.argv.includes('--transfer')) {
		console.log(JSON.stringify([await measureTransfer(false), await measureTransfer(true)], null, 2));
		return;
	}
	if (process.argv.includes('--worker')) {
		console.log(JSON.stringify(await measure(true, true), null, 2));
		return;
	}
	const js = await measure(false);
	const wasm = await measure(true);
	console.log(JSON.stringify({ lines: lines.length, js, wasm }, null, 2));
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
