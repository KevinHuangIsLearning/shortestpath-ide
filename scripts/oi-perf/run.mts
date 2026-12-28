/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { cpus, totalmem } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '../..');
const direct = process.argv.includes('--direct');
const hidden = process.argv.includes('--hidden');
const packaged = !(direct || process.argv.includes('--dev')) || Boolean(process.env.OI_APP);
const app = packaged ? path.resolve(process.env.OI_APP || '/Applications/ShortestPath IDE.app') : path.join(repo, '.build/electron/ShortestPath IDE.app');
const resources = packaged ? path.join(app, 'Contents/Resources/app') : repo;
const product = JSON.parse(readFileSync(path.join(resources, 'product.json')));
const compiler = process.env.CXX || '/opt/homebrew/bin/g++-16';
const root = await mkdtemp('/tmp/oi-perf-');
const profile = path.join(root, 'profile');
const cacheSnapshot = process.env.OI_RENDERER_CACHE;
const cacheDirectory = path.join(profile, 'CachedData', product.commit ?? '', 'chrome');
const reuseCache = cacheSnapshot && existsSync(cacheSnapshot);
const project = path.join(root, 'project');
const probe = path.join(root, 'extensions/bench.judge-1.0.0');
const source = path.join(project, 'main.cpp');
const checkClangd = process.argv.includes('--check-clangd');
const startupOnly = process.argv.includes('--startup-only');
const memoryDetails = process.argv.includes('--memory-details');
const footprint = path.join(root, 'footprint');
const command = (file, ...args) => execFileSync(file, args, { cwd: repo, encoding: 'utf8' }).trim();

function targetWindow(name) {
	if (hidden) {
		if (direct || process.argv.includes('--foreground') || name) {
			throw new Error('--hidden cannot be combined with --direct, --foreground or OI_DISPLAY');
		}
		return { hidden: true, uiState: { mode: 1, x: 0, y: 0, width: 1440, height: 900 } };
	}
	if (!name) { return undefined; }
	const displays = JSON.parse(command('/usr/bin/swift', '-e', `
		import AppKit
		let displays = NSScreen.screens.compactMap { screen -> [String:Any]? in
			let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as! UInt32
			guard CGDisplayIsMain(id) == 0 && CGDisplayIsInMirrorSet(id) == 0 else { return nil }
			let bounds = CGDisplayBounds(id)
			return ["name": screen.localizedName, "x": bounds.minX, "y": bounds.minY, "width": bounds.width, "height": bounds.height]
		}
		print(String(data: try JSONSerialization.data(withJSONObject: displays), encoding: .utf8)!)
	`));
	const matches = displays.filter(display => display.name === name);
	if (matches.length !== 1 || matches[0].width < 1440 || matches[0].height < 900) {
		throw new Error('Expected one independent secondary display of at least 1440×900 named ' + name);
	}
	const screen = matches[0];
	const x = Math.floor(screen.x + (screen.width - 1440) / 2);
	const y = Math.floor(screen.y + (screen.height - 900) / 2);
	return { screen, uiState: { mode: 1, x, y, width: 1440, height: 900 } };
}

async function prepare(target) {
	if (cacheSnapshot) {
		if (!packaged || !product.commit || !path.isAbsolute(cacheSnapshot)) {
			throw new Error('OI_RENDERER_CACHE requires a packaged build with a commit and an absolute snapshot path');
		}
		if (reuseCache) {
			const snapshot = JSON.parse(readFileSync(path.join(cacheSnapshot, 'source.json'), 'utf8'));
			if (snapshot.app !== app || snapshot.commit !== product.commit) {
				throw new Error('Renderer cache snapshot belongs to a different build');
			}
			await cp(path.join(cacheSnapshot, 'chrome'), cacheDirectory, { recursive: true });
		}
	}
	for (const dir of [project, probe, path.join(profile, 'User'), path.join(root, 'shared')]) {
		await mkdir(dir, { recursive: true });
	}
	await writeFile(source, '// benchmark\n#include <cstdio>\nint main(){int a,b; if(scanf("%d%d",&a,&b)==2) printf("%d\\n",a+b);}\n');
	await copyFile(source, path.join(project, 'judge.cpp'));
	if (checkClangd) {
		await writeFile(source, readFileSync(source, 'utf8') +
			'struct Probe { int spideAnswer; };\nint probe(Probe p) { return p.spideMissing; }\n');
	}
	// Model an existing user who has already viewed the current release notes.
	const storage = path.join(profile, 'User/globalStorage');
	await mkdir(storage);
	if (target) {
		await writeFile(path.join(storage, 'storage.json'), JSON.stringify({
			windowsState: { lastActiveWindow: { uiState: target.uiState }, openedWindows: [] }
		}));
	}
	const version = product.shortestPathVersion;
	command('sqlite3', path.join(storage, 'state.vscdb'),
		`CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);` +
		`INSERT INTO ItemTable VALUES ('shortestpath.mode', 'solve');` +
		`INSERT INTO ItemTable VALUES ('shortestpath.releaseNotes.shownVersion', '${version.replaceAll(`'`, `''`)}');`);
	await writeFile(path.join(profile, 'User/settings.json'), JSON.stringify({
		'shortestpath.setup.completed': true, 'window.restoreWindows': 'none',
		'workbench.startupEditor': 'none', 'update.mode': 'none', 'files.autoSave': 'off',
		'judger.language.cpp.Command': compiler, 'judger.language.cpp.Args': '-std=c++23 -O2'
	}));
	await copyFile(path.join(import.meta.dirname, 'judge.cts'), path.join(probe, 'judge.cjs'));
	await writeFile(path.join(probe, 'package.json'), JSON.stringify({
		publisher: 'bench', name: 'judge', version: '1.0.0', engines: { vscode: '^1.90.0' },
		checkClangd, startupOnly,
		activationEvents: ['onStartupFinished'], main: './judge.cjs'
	}));
}

function processes() {
	return command('ps', '-axo', 'pid=,ppid=,rss=,command=').split('\n').map(line => {
		const [pid, parent, rss, ...args] = line.trim().split(/\s+/);
		return { pid: Number(pid), parent: Number(parent), rss: Number(rss), args: args.join(' ') };
	});
}

function mainProcess(rows) {
	return rows.find(row => row.args.includes('/Contents/MacOS/ShortestPath ') && row.args.includes(profile));
}

function processRole(row, mainPid, hostPid) {
	if (row.pid === mainPid) { return 'main'; }
	if (row.pid === hostPid) { return 'extensionHost'; }
	if (/(?:^|\/)clangd(?:-\d+)?(?:\s|$)/.test(row.args)) { return 'clangd'; }
	if (row.args.includes('jsonServerMain')) { return 'jsonLanguageServer'; }
	if (row.args.includes('--utility-sub-type=network.mojom.NetworkService')) { return 'network'; }
	return row.args.match(/(?:^|\s)--type=([\w-]+)/)?.[1] ?? 'other';
}

function memory(hostPid) {
	const rows = processes();
	const main = mainProcess(rows);
	if (!main) { throw new Error('Missing benchmark process'); }
	const tree = new Set([main.pid]);
	for (const pid of tree) {
		for (const row of rows) {
			if (row.parent === pid) { tree.add(row.pid); }
		}
	}
	const groups = {};
	let rss = 0;
	for (const row of rows) {
		if (!tree.has(row.pid)) { continue; }
		rss += row.rss;
		const role = processRole(row, main.pid, hostPid);
		(groups[role] ??= []).push(Math.round(row.rss / 1024));
	}
	const summary = { rssMiB: Math.round(rss / 1024), processes: tree.size, rssMiBByRole: groups };
	if (memoryDetails) {
		const bytes = new Map(command(footprint, ...Array.from(tree, String)).split('\n')
			.filter(Boolean).map(line => line.split(' ').map(Number)));
		summary.details = rows.filter(row => tree.has(row.pid)).map(row => ({
			pid: row.pid, role: processRole(row, main.pid, hostPid), rssMiB: Math.round(row.rss / 1024),
			footprintMiB: bytes.has(row.pid) ? Math.round(bytes.get(row.pid) / 2 ** 20) : null
		}));
		if (bytes.size === tree.size) {
			summary.footprintMiB = Math.round([...bytes.values()].reduce((sum, n) => sum + n, 0) / 2 ** 20);
		}
	}
	return summary;
}

// Capture frame ownership after both snapshots. Never save frame URLs, titles or trace payloads.
async function identifyProcesses(browser, page, session, snapshots) {
	const names = new Map();
	const mainLog = readFileSync(path.join(session, 'main.log'), 'utf8');
	for (const [, type, pid] of mainLog.matchAll(/\[UtilityProcess [^\n]*?type: ([\w.-]+), pid: (\d+)\]: successfully created/g)) {
		names.set(Number(pid), type);
	}
	const cdp = await browser.newBrowserCDPSession();
	try {
		cdp.on('Tracing.dataCollected', ({ value }) => {
			for (const event of value) {
				if (event.name === 'spide.memory.workbench') { names.set(event.pid, 'workbench'); }
				if (event.name === 'spide.memory.webview') { names.set(event.pid, 'webview'); }
			}
		});
		const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
		await cdp.send('Tracing.start', { categories: 'blink.user_timing', transferMode: 'ReportEvents' });
		await page.evaluate(() => performance.mark('spide.memory.workbench'));
		for (const frame of page.frames()) {
			if (frame.url().startsWith('vscode-webview:')) {
				await frame.evaluate(() => performance.mark('spide.memory.webview'));
			}
		}
		await cdp.send('Tracing.end');
		await Promise.race([done, sleep(5000, undefined, { ref: false }).then(() => { throw new Error('Missing trace completion'); })]);
	} finally {
		await cdp.detach();
	}
	for (const snapshot of snapshots) {
		for (const entry of snapshot.details) {
			entry.name = names.get(entry.pid);
		}
	}
}

async function waitFor(check, timeout = 60000) {
	const deadline = performance.now() + timeout;
	while (performance.now() < deadline) {
		const value = await check();
		if (value) { return value; }
		await sleep(15);
	}
	throw new Error('Timed out waiting for ' + check);
}

async function moduleCacheStats(traceFile) {
	// Chromium finishes the trace independently of the benchmark workload.
	const { traceEvents } = await waitFor(async () => {
		if (!existsSync(traceFile)) { return; }
		try {
			return JSON.parse(readFileSync(traceFile, 'utf8'));
		} catch (error) {
			if (!(error instanceof SyntaxError)) { throw error; }
			await sleep(200);
		}
	}, 15000);
	const restored = traceEvents.find(event => event.name === 'code/didRestoreEditors');
	if (!restored) { return undefined; }
	const modules = traceEvents.filter(event => (event.name === 'v8.produceModuleCache' || event.name === 'v8.compileModule') &&
		event.pid === restored.pid && event.tid === restored.tid && event.ts < restored.ts);
	const writes = modules.filter(event => event.name === 'v8.produceModuleCache');
	const reads = modules.filter(event => event.name === 'v8.compileModule' && event.args.data?.consumedCacheSize > 0);
	return {
		accepted: reads.filter(event => event.args.data.cacheRejected === false).length,
		rejected: reads.filter(event => event.args.data.cacheRejected === true).length,
		produced: writes.length,
		producedBytes: writes.reduce((sum, event) => sum + (event.args.data?.producedCacheSize ?? 0), 0),
		productionMs: writes.reduce((sum, event) => sum + event.dur, 0) / 1000,
	};
}

async function measure(target) {
	const server = createServer();
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	const port = server.address().port;
	await new Promise(resolve => server.close(resolve));
	const traceFile = process.env.OI_STARTUP_TRACE;
	if (traceFile && (!path.isAbsolute(traceFile) || existsSync(traceFile))) {
		throw new Error('OI_STARTUP_TRACE requires an unused absolute path');
	}
	const args = [...(packaged ? [] : [repo]), '--user-data-dir=' + profile,
		...(memoryDetails ? ['--log', 'trace'] : []),
		...(traceFile ? ['--trace-startup=blink.user_timing,devtools.timeline,disabled-by-default-v8.cpu_profiler',
			'--trace-startup-format=json', '--trace-startup-duration=5', '--trace-startup-file=' + traceFile] : []),
		'--extensions-dir=' + path.dirname(probe), '--shared-data-dir=' + path.join(root, 'shared'),
		'--disable-extension=vscode.vscode-api-tests', '--disable-workspace-trust',
		'--remote-debugging-port=' + port, project, source];
	const devEnv = {
		...(packaged ? {} : { VSCODE_DEV: '1', NODE_ENV: 'development' }),
		...(target ? { SPIDE_BACKGROUND_BENCHMARK: '1' } : {}),
		...(hidden ? { SPIDE_HIDDEN_BENCHMARK_PROFILE: profile } : {}),
	};
	const start = performance.now();
	const elapsed = () => Math.round(performance.now() - start);
	if (direct) {
		spawn(path.join(app, 'Contents/MacOS/ShortestPath'), args, {
			cwd: repo, env: { ...process.env, ...devEnv },
			stdio: ['ignore', 'ignore', 'inherit']
		});
	} else {
		command('/usr/bin/open', ...(target ? ['-g'] : []), '-n', app, '--stderr', path.join(root, 'stderr.log'),
			'--stdout', path.join(root, 'stdout.log'), ...Object.entries(devEnv).flatMap(([key, value]) => ['--env', key + '=' + value]),
			'--env', 'PATH=' + process.env.PATH, '--args', ...args);
	}
	const url = 'http://127.0.0.1:' + port;
	const probeMarksMs = { launchReturned: elapsed() };
	await waitFor(() => fetch(url + '/json/version').then(r => r.ok, () => false));
	probeMarksMs.debugPort = elapsed();
	const browser = await chromium.connectOverCDP(url);
	probeMarksMs.connected = elapsed();
	const page = await waitFor(() => browser.contexts()[0]?.pages().find(p => p.url().includes('workbench')));
	probeMarksMs.workbenchPage = elapsed();
	if (target) {
		await page.waitForLoadState('domcontentloaded');
		probeMarksMs.domReadyObserved = elapsed();
		const { bounds, focused } = await page.evaluate(() => ({
			bounds: { x: screenX, y: screenY, width: outerWidth, height: outerHeight },
			focused: document.hasFocus()
		}));
		probeMarksMs.boundsChecked = elapsed();
		const { screen } = target;
		if (screen && (bounds.x < screen.x || bounds.y < screen.y || bounds.x + bounds.width > screen.x + screen.width || bounds.y + bounds.height > screen.y + screen.height)) {
			throw new Error('Window outside the requested display: ' + JSON.stringify(bounds));
		}
		target.actualBounds = bounds;
		console.error({ bounds });
		// Playwright normally emulates main-frame focus on attachment.
		if (!focused) {
			const session = await page.context().newCDPSession(page);
			await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
			probeMarksMs.focusEmulated = elapsed();
		}
	}
	const editor = '.part.editor .monaco-editor.focused .view-lines .view-line';
	await page.waitForFunction(selector => {
		const line = document.querySelector(selector);
		if (!line?.textContent.includes('benchmark')) { return false; }
		performance.mark('probe/focusedLineObserved');
		// Observe the first key inside the renderer, independently of when the
		// automation client gets control back from keyboard.press().
		window.addEventListener('keydown', event => {
			if (event.key !== 'x') { return; }
			performance.mark('probe/firstKeyDown');
			requestAnimationFrame(() => performance.mark('probe/frameAfterKeyDown'));
			const observer = new MutationObserver(() => {
				if (document.querySelector(selector)?.textContent.includes('x')) {
					observer.disconnect();
					performance.mark('probe/firstCharacterInDom');
					requestAnimationFrame(() => performance.mark('probe/frameAfterCharacter'));
				}
			});
			// Monaco can replace the view lines between readiness and the key event.
			observer.observe(document.querySelector('.part.editor'), { childList: true, characterData: true, subtree: true });
		}, { once: true, capture: true });
		return true;
	}, editor);
	const press = async expected => {
		const before = performance.now();
		await page.keyboard.press('x');
		await page.evaluate(async ({ selector, expected }) => {
			const deadline = performance.now() + 3000;
			while (!document.querySelector(selector)?.textContent.includes(expected)) {
				if (performance.now() > deadline) { throw new Error('Typed character missing: ' + document.querySelector(selector)?.textContent + ' / ' + document.activeElement.className); }
				await new Promise(requestAnimationFrame);
			}
			await new Promise(requestAnimationFrame);
		}, { selector: editor, expected });
		return performance.now() - before;
	};
	probeMarksMs.editorObserved = elapsed();
	probeMarksMs.firstPressDuration = Math.round(await press('x'));
	const startupMs = elapsed();
	console.error({ startupMs });
	if (!startupOnly) {
		await waitFor(() => existsSync(path.join(root, 'ready')));
	}
	let clangd;
	if (checkClangd) {
		const file = path.join(root, 'clangd.json');
		await waitFor(() => existsSync(file) && readFileSync(file).length, 30000);
		const observation = JSON.parse(readFileSync(file));
		if (observation.error) { throw new Error(observation.error); }
		clangd = Object.fromEntries(Object.entries(observation).map(([key, timestamp]) =>
			[key, Math.round(timestamp - (performance.timeOrigin + start))]));
	}
	if (!startupOnly) {
		await sleep(3000);
	}
	const { startupMarksMs, language, messageCount, inputMarks, textModelMarks, startupFrames } = await page.evaluate(({ origin, startupMs }) => {
		const { perfMarks, nls } = window.vscode.context.configuration();
		const entries = performance.getEntriesByType('mark');
		const elapsed = entry => Math.round(performance.timeOrigin + entry.startTime - origin);
		const startup = entries.filter(entry => elapsed(entry) <= startupMs);
		// Read the browser's existing frame buffer only after the first key.
		// A frame can extend past the probe deadline. Keep its actual duration.
		let startupFrames;
		if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
			const observer = new PerformanceObserver(() => {});
			observer.observe({ type: 'long-animation-frame', buffered: true });
			const frames = observer.takeRecords();
			observer.disconnect();
			startupFrames = frames.filter(frame => elapsed(frame) <= startupMs).map(frame => ({
				startMs: elapsed(frame),
				durationMs: Math.round(frame.duration),
				blockingMs: Math.round(frame.blockingDuration),
				layoutStartMs: frame.styleAndLayoutStart ? elapsed({ startTime: frame.styleAndLayoutStart }) : undefined,
				scripts: frame.scripts.map(script => ({
					startMs: elapsed(script),
					durationMs: Math.round(script.duration),
					forcedLayoutMs: Math.round(script.forcedStyleAndLayoutDuration),
					source: script.sourceURL.split(/[?#]/)[0].match(/([\w.-]+\.m?js)$/)?.[1],
					function: script.sourceFunctionName,
					invoker: script.invokerType,
				})),
			}));
		}
		const layout = startup.filter(entry =>
			/^code\/(will|did)(CreatePart\/workbench\.parts\.\w+|Restore(Editors|Viewlet|Panel|AuxiliaryBar)|OpenDefaultViews)$/.test(entry.name) ||
			entry.name.startsWith('code/restoreEditors/'));
		const marks = entries.filter(entry =>
			/^code\/(will|did)Init(Storage|WorkspaceService|UserConfiguration|WorkspaceConfiguration)$/.test(entry.name) ||
			entry.name === 'code/didReadFolderConfiguration' ||
			/^code\/(didStartRenderer|didWaitForWindowConfig|willLoadWorkbenchMain|willAddCssLoader|didAddCssLoader|didLoadWorkbenchMain|willStartWorkbench|didStartWorkbench|willScanInstalledExtensions|didScanInstalledExtensions|willLoadExtensions|didLoadExtensions|willHandleExtensionPoints|didHandleExtensionPoints|willPrepareLocalExtensionHost|didPrepareLocalExtensionHost|didResolveLocalShellEnv|willStartLocalExtensionHost|didConnectLocalExtensionHost)$/.test(entry.name));
		return {
			language: nls.language ?? 'en',
			messageCount: nls.messages?.length,
			startupFrames,
			inputMarks: Object.fromEntries(startup.filter(entry => entry.name.startsWith('probe/')).map(entry => [entry.name.slice(6), elapsed(entry)])),
			// Resolving multiple files can produce duplicate names. Keep every observation.
			textModelMarks: startup.filter(entry => /^code\/(will|did)ResolveTextFileEditorModel$/.test(entry.name))
				.map(entry => ({ name: entry.name.slice(5), ms: elapsed(entry) })),
			startupMarksMs: Object.fromEntries([
				...perfMarks.map(entry => [entry.name.slice(5), Math.round(entry.startTime - origin)]),
				...[...marks, ...layout].map(entry => [entry.name.slice(5), elapsed(entry)]),
			]),
		};
	}, { origin: performance.timeOrigin + start, startupMs });
	Object.assign(probeMarksMs, inputMarks);
	const duration = (start, end) => Number.isFinite(end - start) ? end - start : undefined;
	const marks = startupMarksMs;
	// Message preparation overlaps Electron startup. Report only the remaining
	// wait separately so it is never added to the main-process phase twice.
	const localization = {
		language, messageCount,
		prepareMs: duration(marks.willGenerateNls, marks.didGenerateNls),
		waitAfterReadyMs: duration(marks.willResolveNlsConfiguration, marks.didResolveNlsConfiguration),
	};
	// Keep the original automation endpoint. Renderer frame callbacks can run
	// before Playwright has even returned from keyboard.press().
	const startupPhasesMs = {
		requestToMain: marks.timeOrigin,
		mainToRenderer: duration(marks.timeOrigin, marks.didStartRenderer),
		rendererToImport: duration(marks.didStartRenderer, marks.willLoadWorkbenchMain),
		workbenchImport: duration(marks.willLoadWorkbenchMain, marks.didLoadWorkbenchMain),
		serviceSetup: duration(marks.didLoadWorkbenchMain, marks.willStartWorkbench),
		restoreEditors: duration(marks.willStartWorkbench, marks.didRestoreEditors),
		restoreToFirstCharacter: duration(marks.didRestoreEditors, startupMs),
	};
	const mainPhasesMs = {
		originToEntry: duration(marks.timeOrigin, marks.didEnterMain),
		compileCacheSetup: duration(marks.didEnterMain, marks.willImportMainImpl),
		mainImplImport: duration(marks.willImportMainImpl, marks.didLoadMainBundle),
		mainLoadedToReady: duration(marks.didLoadMainBundle, marks.mainAppReady),
		readyToWindow: duration(marks.mainAppReady, marks.willCreateCodeBrowserWindow),
		createWindow: duration(marks.willCreateCodeBrowserWindow, marks.didCreateCodeBrowserWindow),
		windowToRenderer: duration(marks.didCreateCodeBrowserWindow, marks.didStartRenderer),
	};
	const inputPhasesMs = {
		restoreToFocusedLine: duration(marks.didRestoreEditors, inputMarks.focusedLineObserved),
		focusedLineToClient: duration(inputMarks.focusedLineObserved, probeMarksMs.editorObserved),
		clientToKeyDown: duration(probeMarksMs.editorObserved, inputMarks.firstKeyDown),
		keyDownToDom: duration(inputMarks.firstKeyDown, inputMarks.firstCharacterInDom),
		domToFrame: duration(inputMarks.firstCharacterInDom, inputMarks.frameAfterCharacter),
		frameToConfirmation: duration(inputMarks.frameAfterCharacter, startupMs),
	};
	if (startupOnly) {
		// Collect after timing so the DOM queries never delay the first key.
		const surfaces = await page.evaluate(() => ({
			mode: document.querySelector('.monaco-workbench')?.dataset.shortestpathMode,
			browserGrids: document.querySelectorAll('.shortestpath-browser-space .embedded-editor-part').length,
			browserGroups: document.querySelectorAll('.shortestpath-browser-space .editor-group-container').length,
		}));
		return { startupOnly, startupMs, clangd, probeMarksMs, startupMarksMs, textModelMarks, startupPhasesMs, mainPhasesMs, inputPhasesMs, startupFrames, localization, surfaces };
	}
	const hostPid = Number(readFileSync(path.join(root, 'ready'), 'utf8'));
	const idle = memory(hostPid);
	const logs = path.join(profile, 'logs');
	const session = path.join(logs, readdirSync(logs)[0]);
	const rendererLog = readFileSync(path.join(session, 'window1/renderer.log'), 'utf8');
	const mainCacheEnabled = readFileSync(path.join(session, 'main.log'), 'utf8').includes('[node-compile-cache] main: packaged cache enabled');
	const textMate = {
		wasmRequested: rendererLog.includes('[TextMate] using the WebAssembly build'),
		errors: rendererLog.split('\n').filter(line => /\[error\].*(textmate|wasm|grammar)/i.test(line)),
		tokenClasses: await page.locator('.part.editor .view-line span').evaluateAll(spans =>
			[...new Set(spans.map(span => span.className).filter(name => /^mtk\d+/.test(name)))]),
	};
	const refocused = !await page.locator(editor).count();
	if (refocused) {
		await page.locator('.part.editor .view-line').filter({ hasText: 'benchmark' }).first().click();
		await page.keyboard.press('Home');
	}
	const editMs = [];
	for (let i = 2; i <= 31; i++) {
		editMs.push(Math.round(await press('x'.repeat(i))));
		await sleep(50);
	}
	const checkSettings = process.argv.includes('--check-settings');
	await writeFile(path.join(root, 'run'), checkSettings ? 'settings' : '');
	const result = path.join(root, 'result.json');
	await waitFor(() => existsSync(result) && readFileSync(result).length, 90000);
	const { hostMarks, ...judge } = JSON.parse(readFileSync(result));
	if (judge.error) { throw new Error(judge.error); }
	const extensionMarksMs = Object.fromEntries(hostMarks.map(entry => [
		entry.name.replace(/^code\/(extHost\/)?/, ''), Math.round(entry.startTime - (performance.timeOrigin + start))
	]));
	const sorted = [...editMs].sort((a, b) => a - b);
	const afterJudge = memory(hostPid);
	if (memoryDetails) { await identifyProcesses(browser, page, session, [idle, afterJudge]); }
	const rendererAfterJudge = readFileSync(path.join(session, 'window1/renderer.log'), 'utf8');
	const backgroundActivity = {
		agentHostConnection: rendererAfterJudge.includes('Acquiring MessagePort to agent host'),
		cloudSandboxDiscoveryFailure: rendererAfterJudge.includes('[CloudSandboxAgentHost] Discovery failed'),
	};
	let settings;
	if (checkSettings) {
		await writeFile(path.join(root, 'open-settings'), '');
		const file = path.join(root, 'settings-check.json');
		await waitFor(() => existsSync(file) && readFileSync(file).length, 30000);
		settings = JSON.parse(readFileSync(file));
		if (settings.error) {
			console.error(settings.error);
			process.exitCode = 1;
		} else {
			await page.locator('.part.editor .settings-editor').first().waitFor({ state: 'visible', timeout: 15000 });
			settings.editorVisible = true;
		}
	}
	return { startupMs, clangd, traced: Boolean(traceFile), probeMarksMs, startupMarksMs, textModelMarks, startupPhasesMs, mainPhasesMs, inputPhasesMs, startupFrames, localization, extensionMarksMs, mainCacheEnabled, textMate, idle, refocused, editMs, editP50: sorted[14], editP95: sorted[28], ...judge, afterJudge, backgroundActivity, settings };
}

try {
	if (memoryDetails) {
		if (startupOnly || process.env.OI_STARTUP_TRACE) {
			throw new Error('--memory-details requires a full run without OI_STARTUP_TRACE.');
		}
		command('/usr/bin/clang', path.join(import.meta.dirname, 'footprint.c'), '-o', footprint);
	}
	if (startupOnly && (process.argv.includes('--check-settings') || process.env.OI_STARTUP_TRACE)) {
		throw new Error('--startup-only ends before settings checks or startup trace capture can finish.');
	}
	const target = targetWindow(process.env.OI_DISPLAY ?? (hidden || process.argv.includes('--foreground') ? undefined : 'SPIDE Debug 16:9'));
	if (target && direct) { throw new Error('Use --dev for background development windows. Direct launch cannot request background activation.'); }
	if (target) {
		const main = path.join(resources, packaged ? 'out/mainImpl.js' : 'out/vs/platform/windows/electron-main/windowImpl.js');
		if (!existsSync(main) || !readFileSync(main, 'utf8').includes('SPIDE_BACKGROUND_BENCHMARK')) {
			throw new Error('This build does not support non-activating benchmark windows.');
		}
		if (hidden) {
			const windows = packaged ? main : path.join(resources, 'out/vs/platform/windows/electron-main/windows.js');
			if (!readFileSync(windows, 'utf8').includes('SPIDE_HIDDEN_BENCHMARK_PROFILE')) {
				throw new Error('This build does not support hidden benchmark windows.');
			}
		}
	}
	await prepare(target);
	const metadata = {
		launch: direct ? 'direct' : 'open', target,
		packaged, revision: packaged ? product.commit : command('git', 'rev-parse', 'HEAD'),
		version: JSON.parse(readFileSync(path.join(resources, 'package.json'))).version,
		cpu: cpus()[0].model, ramGiB: totalmem() / 2 ** 30, compiler: startupOnly ? undefined : command(compiler, '--version').split('\n')[0]
	};
	const result = await measure(target);
	const moduleCache = process.env.OI_STARTUP_TRACE ? await moduleCacheStats(process.env.OI_STARTUP_TRACE) : undefined;
	console.log(JSON.stringify({ ...metadata, ...result, reuseCache, moduleCache }, null, 2));
} catch (error) {
	console.error(error, root);
	process.exitCode = 1;
} finally {
	const main = mainProcess(processes());
	if (main) {
		process.kill(main.pid, 'SIGTERM');
		await waitFor(() => !mainProcess(processes()), 5000);
	}
	if (!process.exitCode && cacheSnapshot && !reuseCache) {
		await mkdir(cacheSnapshot);
		await cp(cacheDirectory, path.join(cacheSnapshot, 'chrome'), { recursive: true });
		await writeFile(path.join(cacheSnapshot, 'source.json'), JSON.stringify({ app, commit: product.commit }));
	}
	if (!process.exitCode) { await rm(root, { recursive: true, force: true }); }
}
