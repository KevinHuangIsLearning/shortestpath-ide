/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
jest.mock('vscode', () => ({
	commands: { registerCommand: jest.fn() },
	window: { showQuickPick: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn(), withProgress: jest.fn((_options, task) => task()) },
	workspace: { workspaceFolders: [] },
	ProgressLocation: { Notification: 15 },
}), { virtual: true });
jest.mock('../i18n', () => ({ __esModule: true, default: (_key: string, text: string) => text }));
import fs from 'fs';
import vm from 'vm';
import * as vscode from 'vscode';
import { BrowserImportResult, parseBrowserProblems, registerBrowserImport } from '../browserImport';

function browser(value: unknown, scriptError = false, closeDuringParse = false, evaluate?: (expression: string) => Promise<unknown>) {
	const listeners = new Set<(message: object) => void>();
	const closeListeners = new Set<() => void>();
	const sent: { method: string; params: Record<string, unknown> }[] = [];
	const session = {
		onDidReceiveMessage: (listener: (message: object) => void) => { listeners.add(listener); return { dispose: () => listeners.delete(listener) }; },
		onDidClose: (listener: () => void) => { closeListeners.add(listener); return { dispose: () => closeListeners.delete(listener) }; },
		sendMessage: async (raw: unknown) => {
			const message = raw as { id: number; method: string; params: Record<string, unknown>; sessionId?: string };
			sent.push(message);
			if (closeDuringParse && message.method === 'Runtime.evaluate') { for (const close of [...closeListeners]) { close(); } return; }
			let evaluated: { result?: { value: unknown }; exceptionDetails?: { text: string } } | undefined;
			if (evaluate && message.method === 'Runtime.evaluate') {
				try { evaluated = { result: { value: await evaluate(String(message.params.expression)) } }; }
				catch (error) { evaluated = { exceptionDetails: { text: String(error) } }; }
			}
			const result = message.method === 'Target.getTargets' ? { targetInfos: [{ type: 'page', targetId: 'page' }] }
				: message.method === 'Target.attachToTarget' ? { sessionId: 'attached' }
					: message.method === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'main' } } }
						: message.method === 'Page.createIsolatedWorld' ? { executionContextId: 42 }
							: evaluated ? evaluated : scriptError ? { exceptionDetails: { text: 'parser failed' } } : { result: { value } };
			for (const listener of [...listeners]) { listener({ id: message.id, sessionId: message.sessionId, result }); }
		},
		close: jest.fn(async () => { }),
	};
	const tab = { id: 'browser', url: 'https://example.com/A', startCDPSession: async () => session } as vscode.BrowserTab;
	return { tab, session, sent, listeners, closeListeners };
}

beforeEach(() => {
	// The virtual vscode module exposes mutable window state for command dispatch tests.
	Object.defineProperty(vscode.window, 'activeBrowserTab', { value: undefined, writable: true, configurable: true });
	jest.clearAllMocks();
});

afterEach(() => jest.restoreAllMocks());

afterEach(() => jest.restoreAllMocks());

test.each(['before', 'during'])('navigation %s parsing rejects stale results', async mode => {
	const location = { href: mode === 'before' ? 'https://example.com/B' : 'https://example.com/A' };
	const context = vm.createContext({ location, parse: async () => { location.href = 'https://example.com/B'; return [{ name: 'A', url: 'https://example.com/A', tests: [] }]; } });
	const f = browser(undefined, false, false, expression => vm.runInContext(expression, context));
	await expect(parseBrowserProblems(f.tab, 'parse()', 'https://example.com/A')).rejects.toThrow('page changed');
	expect(f.session.close).toHaveBeenCalledTimes(1);
});

function register(importer: (problem: any) => Promise<{ created: boolean }>) {
	const subscriptions: vscode.Disposable[] = [];
	registerBrowserImport({ subscriptions, extensionPath: '/extension' } as vscode.ExtensionContext, importer);
	const mock = vscode.commands.registerCommand as jest.Mock;
	return mock.mock.calls[mock.mock.calls.length - 1][1] as (tabId?: string, parserId?: string, url?: string) => Promise<BrowserImportResult>;
}


test('cancellation and navigation release the per-tab import lock', async () => {
	const f = browser([{ name: 'A', url: 'https://example.com/A', tests: [] }]);
	Object.assign(vscode.window, { activeBrowserTab: f.tab, browserTabs: [f.tab] });
	Object.assign(vscode.workspace, { workspaceFolders: [{}] });
	jest.spyOn(fs.promises, 'readFile').mockResolvedValue('Promise.resolve([])');
	const importer = jest.fn().mockResolvedValue({ created: false });
	const command = register(importer);
	expect(await command(f.tab.id, 'ExampleParser', 'https://example.com/B')).toEqual({ count: 0, error: 'Could not import this page: {0}' });
	expect(importer).not.toHaveBeenCalled();
	expect(await command(f.tab.id, 'ExampleParser')).toEqual({ count: 0, cancelled: true });
	expect(await command(f.tab.id, 'ExampleParser')).toEqual({ count: 0, cancelled: true });
});
