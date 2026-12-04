/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from "assert";
import { readFileSync } from "fs";
import { createRequire } from "module";
import { runInNewContext } from "vm";

// Load a fresh compiled module with narrow API substitutes so these regressions
// exercise orchestration without launching terminals or modifying global VS Code APIs.
function loadModule<T>(name: string, substitutes: Record<string, object>): T {
	const filename = require.resolve(name);
	const nativeRequire = createRequire(filename);
	const exports = {};
	runInNewContext(readFileSync(filename, "utf8"), {
		exports, process, console, setTimeout, clearTimeout,
		require: (id: string) => substitutes[id] ?? nativeRequire(id)
	}, { filename });
	return exports as T;
}

function emitter<T>() {
	const listeners = new Set<(event: T) => void>();
	return {
		event: (listener: (event: T) => void) => {
			listeners.add(listener);
			return { dispose: () => { listeners.delete(listener); } };
		},
		fire: (event: T) => { for (const listener of listeners) { listener(event); } },
		get size() { return listeners.size; }
	};
}

suite("Compile/run Windows regressions", () => {

	test("changing runtime PATH creates a new terminal and closing an old terminal leaves the new one usable", async () => {
		const closed = emitter<object>();
		const shellEnded = emitter<object>();
		const created: Array<{ options: { name: string; env: Record<string, string> }; executions: string[]; show(): void; dispose(): void; shellIntegration: { executeCommand(command: string): object } }> = [];
		const { terminal } = loadModule<typeof import("../terminal")>("../terminal", {
			vscode: { window: {
				onDidCloseTerminal: closed.event,
				onDidEndTerminalShellExecution: shellEnded.event,
				createTerminal: (options: { name: string; env: Record<string, string> }) => {
					const executions: string[] = [];
					const term = { options, executions, show() {}, dispose() { closed.fire(term); }, shellIntegration: {
						executeCommand: (command: string) => { executions.push(command); return {}; }
					} };
					created.push(term);
					return term;
				}
			} },
			"./utils/shell-utils": { currentShell: () => 0, getCommand: (cmd: string) => cmd }
		});
		try {
			const options = { name: "C/C++ Compile Run", env: { PATH: "toolchain-A" } };
			const first = await terminal.runInTerminal("first.exe", options);
			await terminal.runInTerminal("second.exe", options);
			const next = await terminal.runInTerminal("third.exe", { ...options, env: { PATH: "toolchain-B" } });
			assert.strictEqual(created.length, 2);
			assert.notStrictEqual(first.terminal, next.terminal);
			created[0].dispose();
			const reused = await terminal.runInTerminal("fourth.exe", { ...options, env: { PATH: "toolchain-B" } });
			assert.strictEqual(reused.terminal, next.terminal);
			assert.strictEqual(created.length, 2);
			created[1].dispose();
			await terminal.runInTerminal("fifth.exe", options);
			assert.strictEqual(created.length, 3);
		} finally {
			terminal.dispose();
		}
		assert.strictEqual(closed.size, 0);
		assert.strictEqual(shellEnded.size, 0);
	});
});
