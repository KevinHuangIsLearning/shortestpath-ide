/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { retainExecutable } from '../executableCleanup';
import { hasChangedTestcases } from '../testcasePresentation';
import { isShortestPathProblem, setProblemCompletion } from '../problemTimer';
import { webviewBootstrap } from '../webviewBootstrap';
import { isIntegratedTestRunning } from '../integratedTestCommands';
import { usesIntegratedTests } from '../integratedTests';
import { problemLanguage } from '../problemOptions';
import { stopTestcase } from '../testcaseCancellation';
import { problemActions, type RecentProblem } from '../problemActions';
import { persistTestcaseAction, persistImportedTests } from '../testcaseRepository';
import fs from 'fs';
import path from 'path';
import { stageDroppedTestcases } from '../droppedTestcases';
import { importTestcases, importTestcasesWithPicker } from '../importTestcases';
import { fillBrowserSubmission, getBrowserSubmission, logSubmission } from '../browserSubmission';
import * as vscode from 'vscode';
import localize from '../i18n';
import { storeSubmitProblem, submitKattisProblem } from '../companion';
import {
	clearKillRequested,
	killRunning,
	runningBinaries,
} from '../executions';
import { saveProblemFromWebview, saveProblem, getProblem, getProblemDirectory } from '../parser';
import { TEMP_DIRECTORY } from '../storageLayout';
import { applyProblemPatch } from '../problemDocument';
import {
	Problem,
	TestCase,
	VSToWebViewMessage,
	WebviewToVSEvent,
} from '../types';
import {
	getLanguage,
	deleteProblemFile,
	getProblemForDocument,
	localProblemDraft,
	isValidLanguage,
} from '../utils';
import { runSingleAndSave } from './processRunSingle';
import runAllAndSave from './processRunAll';
import runTestCases from '../runTestCases';
import {
	getAutoShowJudgePref,
	getRemoteServerAddressPref,
	getLiveUserCountPref,
	getRetainWebviewContextPref,
	getDefaultOnlineJudge,
	getDefaultSubmitMethod,
	getPythonCommand,
} from '../preferences';
import {
	compileFile,
	getBinSaveLocation,
	runningCompilers,
	setOnlineJudgeEnv,
	onlineJudgeEnv,
} from '../compiler';
import { getInitialJudgeProblem, shouldPersistLocalDraft } from './judgeLifecycle';
import {
	isStressTestRunning,
	runStressTest,
	StressFailure,
} from '../stressTest';
import { StressSessionTracker } from '../stressSession';
import { sourceFreopenTargets } from '../freopen';
class JudgeViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'judger.judgeView';

	private _view?: vscode.WebviewView;

	private messageBuffer: VSToWebViewMessage[] = [];

	private currentProblem: Problem | undefined;

	private static runOwner: JudgeViewProvider | undefined;
	private get ordinaryRunRunning(): boolean { return JudgeViewProvider.runOwner !== undefined; }
	private set ordinaryRunRunning(value: boolean) {
		if (value) { JudgeViewProvider.runOwner = this; }
		else if (JudgeViewProvider.runOwner === this) {
			JudgeViewProvider.runOwner = undefined;
			this.embedded?.onIdle(this);
		}
	}
	public get isOrdinaryRunRunning(): boolean { return this.ordinaryRunRunning; }
	private readonly embeddedViews = new Set<JudgeViewProvider>();
	private embeddedListeners = new Set<(message: VSToWebViewMessage) => void>();
	private pendingEmbeddedMessages = 0;
	public isViewVisible(): boolean { return this._view?.visible === true; }
	private readonly recentProblems = new Map<string, RecentProblem>();
	private readonly freopenSnapshots = new Map<string, string>();

	// The switcher only opens the source file. Don't keep old test data alive.
	private rememberProblem({ srcPath, name }: RecentProblem): void {
		this.recentProblems.set(srcPath, { srcPath, name });
	}

	public refreshFreopenTargets(): void {
		const sources = new Set([this.problemPath, ...[...this.embeddedViews].filter(view => view.embeddedListeners.size).map(view => view.embedded?.sourcePath)]);
		for (const srcPath of sources) {
			if (!srcPath) { continue; }
			const targets = sourceFreopenTargets(srcPath, vscode.workspace.textDocuments);
			const snapshot = JSON.stringify(targets);
			if (this.freopenSnapshots.get(srcPath) === snapshot) { continue; }
			this.freopenSnapshots.set(srcPath, snapshot);
			void this.extensionToJudgeViewMessage({ command: 'freopen-detected', srcPath, targets });
		}
	}

	private readonly stressSession = new StressSessionTracker();

	constructor(private readonly _extensionUri: vscode.Uri, private readonly embedded?: { sourcePath: string; postMessage(message: VSToWebViewMessage): void; onIdle(controller: JudgeViewProvider): void }) { }

	/** The same controller and frontend can be hosted by a problem page. */
	public async createEmbeddedView(webview: vscode.Webview, sourcePath: string, postMessage: (message: VSToWebViewMessage) => void) {
		const { translations } = await import('./translations');
		// The page binding is authoritative even for older imports with an obsolete URL.
		const problem = getProblem(sourcePath);
		if (problem?.srcPath === sourcePath && !problem.shortestPath) { saveProblem(sourcePath, { ...problem, shortestPath: true }); }
		let view = [...this.embeddedViews].find(value => value.embedded?.sourcePath === sourcePath);
		if (!view) {
			const listeners = new Set<(message: VSToWebViewMessage) => void>();
			const controller = new JudgeViewProvider(this._extensionUri, {
				sourcePath,
				postMessage: message => { for (const listener of listeners) { listener(message); } },
				onIdle: view => this.releaseEmbeddedView(view, sourcePath),
			});
			view = controller;
			view.embeddedListeners = listeners;
		}
		this.embeddedViews.add(view);
		const controller = view;
		const listener = (message: VSToWebViewMessage) => postMessage(message);
		controller.embeddedListeners.add(listener);
		let disposed = false;
		return {
			frontend: controller.getWebviewFrontend(webview, translations),
			handleMessage: async (message: WebviewToVSEvent) => {
				if (disposed) { return; }
				controller.pendingEmbeddedMessages++;
				try { await controller.handleMessage(message); }
				finally {
					controller.pendingEmbeddedMessages--;
					this.releaseEmbeddedView(controller, sourcePath);
				}
			},
			refresh: async () => { if (!disposed) { await controller.extensionToJudgeViewMessage({ command: 'new-problem', problem: getProblem(sourcePath) ?? undefined }); } },
			dispose: () => {
				disposed = true;
				controller.embeddedListeners.delete(listener);
				this.releaseEmbeddedView(controller, sourcePath);
			},
		};
	}

	private releaseEmbeddedView(controller: JudgeViewProvider, sourcePath: string): void {
		if (controller.embeddedListeners.size || controller.pendingEmbeddedMessages || JudgeViewProvider.runOwner === controller) { return; }
		if (!this.embeddedViews.delete(controller)) { return; }
		controller.currentProblem = undefined;
		controller.recentProblems.clear();
		if (this.problemPath !== sourcePath) { this.freopenSnapshots.delete(sourcePath); }
	}

	public async resolveWebviewView(webviewView: vscode.WebviewView) {
		this._view = webviewView;
		let listener: vscode.Disposable | undefined;
		webviewView.onDidDispose(() => {
			listener?.dispose();
			if (this._view === webviewView) {
				this._view = undefined;
			}
		});
		// A retained webview keeps its React state while the sidebar is hidden,
		// so replay anything buffered meanwhile as soon as it is visible again.
		webviewView.onDidChangeVisibility(() => {
			if (webviewView.visible) { this.flushMessageBuffer(); }
		});

		webviewView.webview.options = {
			// Allow scripts in the webview
			enableScripts: true,
			localResourceRoots: [this._extensionUri],
		};

		const { translations } = await import('./translations');
		if (this._view !== webviewView) { return; }
		listener = webviewView.webview.onDidReceiveMessage(message => this.handleMessage(message));
		webviewView.webview.html = this._getHtmlForWebview(webviewView.webview, translations);
	}

	private async handleMessage(message: WebviewToVSEvent): Promise<void> {
		if (!message || typeof message.command !== 'string') { return; }
		if (this.embedded) {
			const source = 'srcPath' in message ? message.srcPath : 'problem' in message ? message.problem?.srcPath : undefined;
			if (source !== undefined && source !== this.embedded.sourcePath) { return; }
		}
		globalThis.logger.log('Got from webview', message.command === 'drop-testcases' ? { command: message.command, srcPath: message.srcPath, fileCount: message.files?.length, paths: message.paths } : message);
		switch (message.command) {
			case 'compile-source': await this.compileSource(message.srcPath); break;
			case 'open-dashboard': {
				await vscode.commands.executeCommand('judger.openDashboard');
				break;
			}
			case 'get-oj-timer': {
				try {
					const timer = await vscode.commands.executeCommand<import('../types').OjTimer | undefined>('shortestpath.oj.getTimerForJudger', message.url, message.srcPath);
					this.extensionToJudgeViewMessage({ command: 'oj-timer', srcPath: message.srcPath, url: message.url, requestId: message.requestId, timer });
				} catch (error) { globalThis.logger.log('OJ timer unavailable', String(error)); }
				break;
			}
			case 'mark-accepted':
			case 'set-completion': {
				const current = getProblem(message.srcPath);
				if (current && !isShortestPathProblem(current.url) && (message.command === 'set-completion' || current.timeAcceptedAtUnixMs === undefined)) {
					const completion = message.command === 'mark-accepted' ? 'accepted' : message.completion;
					if (!['none', 'partial', 'accepted'].includes(completion)) { break; }
					const accepted = setProblemCompletion(current, completion);
					saveProblem(accepted.srcPath, accepted, false, true);
					this.extensionToJudgeViewMessage({ command: 'problem-options', srcPath: accepted.srcPath, completion, patch: { timeStartedAtUnixMs: accepted.timeStartedAtUnixMs, timePartialAcceptedAtUnixMs: accepted.timePartialAcceptedAtUnixMs, timeAcceptedAtUnixMs: accepted.timeAcceptedAtUnixMs, storageRevision: accepted.storageRevision } });
				}
				break;
			}
			case 'problem-actions': {
				try {
					const patch = await problemActions(getProblem(message.problem.srcPath) ?? message.problem, [...this.recentProblems.values()]);
					const current = getProblem(message.problem.srcPath);
					if (patch === 'clear') { this.extensionToJudgeViewMessage({ command: 'problem-options', srcPath: message.problem.srcPath, clear: true }); }
					else if (current) {
						const updated = patch ? applyProblemPatch(current, patch) : current;
						if (patch) { saveProblem(updated.srcPath, updated); }
						this.extensionToJudgeViewMessage({ command: 'new-problem', problem: updated, onlyIfActive: true });
					}
				} catch (error) { void vscode.window.showErrorMessage(String(error)); }
				break;
			}
			case 'problem-patch': {
				try {
					// Re-validate against the stored problem, not the webview snapshot.
					const current = getProblem(message.srcPath);
					if (!current) { break; }
					const merged = applyProblemPatch(current, message.patch);
					saveProblem(merged.srcPath, merged);
					this.extensionToJudgeViewMessage({ command: 'problem-options', srcPath: merged.srcPath, patch: { ...message.patch, url: merged.url, browserProblemUrl: merged.browserProblemUrl, storageRevision: merged.storageRevision } });
				} catch (error) { void vscode.window.showErrorMessage(String(error)); }
				break;
			}
			case 'testcase-action': {
				try {
					const saved = await persistTestcaseAction(message.problem.srcPath, message.id, message.action, message.mode, message.result);
					if (saved) {
						this.extensionToJudgeViewMessage({ command: 'testcase-changed', srcPath: saved.problem.srcPath, ...saved.change });
						this.extensionToJudgeViewMessage({ command: 'new-problem', problem: saved.problem, onlyIfActive: true });
					}
				} catch (error) { void vscode.window.showErrorMessage(String(error)); }
				break;
			}
			case 'drop-testcases': {
				let staged: string | undefined;
				let retainStaged = false;
				try {
					const tests = [];
					let sources = message.paths ?? [];
					if (message.files) {
						staged = stageDroppedTestcases(path.join(getProblemDirectory(message.srcPath), TEMP_DIRECTORY, 'imports'), message.files);
						sources = message.folder ? [staged] : message.files.map(file => path.join(staged!, file.name));
					}
					const seen = new Set<string>();
					for (const value of sources) {
						const uri = value.startsWith('file:') ? vscode.Uri.parse(value) : vscode.Uri.file(value);
						if (uri.scheme !== 'file') { throw new Error('Only local testcase files can be imported'); }
						const file = uri.fsPath;
						if (fs.statSync(file).isDirectory()) {
							tests.push(...await importTestcases(message.srcPath, file, true));
						} else {
							const config = vscode.workspace.getConfiguration('judger.problem', vscode.Uri.file(message.srcPath));
							const extensions = [...config.get<string[]>('inputFileExtensionList', ['.in']), ...config.get<string[]>('outputFileExtensionList', ['.ans', '.out'])];
							const suffix = extensions.find(ext => file.endsWith(ext));
							const key = suffix && config.get('foundMatchTestcaseBehavior', 'always') === 'always' ? file.slice(0, -suffix.length) : file;
							if (seen.has(key)) { continue; }
							seen.add(key);
							tests.push(...await importTestcases(message.srcPath, file, true));
						}
					}

					retainStaged = !!staged && tests.some(test => [test.inputPath, test.outputPath].some(file => file && !path.relative(staged!, file).startsWith('..') && !path.isAbsolute(path.relative(staged!, file))));
					if (tests.length) { this.persistImportedTests(message.srcPath, tests); }
				} catch (error) {
					void vscode.window.showErrorMessage(localize('judger.import.failed', 'Could not import testcases: {0}', String(error)));
				} finally {
					if (staged && !retainStaged) { fs.rmSync(staged, { recursive: true, force: true }); }
				}
				break;
			}
			case 'import-testcases':
			case 'import-testcase-folder':
			case 'import-testcase-files':
			case 'import-testcase-zip': {
				try {
					const tests = message.command === 'import-testcases' ? await importTestcasesWithPicker(message.srcPath) : await importTestcases(message.srcPath, message.pathOrUri, message.command === 'import-testcase-files', message.command === 'import-testcase-folder');
					if (tests === 'json') {
						this.extensionToJudgeViewMessage({ command: 'show-json-import', srcPath: message.srcPath });
					} else if (tests.length) { this.persistImportedTests(message.srcPath, tests); }
				} catch (error) {
					void vscode.window.showErrorMessage(localize('judger.import.failed', 'Could not import testcases: {0}', String(error)));
				}
				break;
			}
			case 'run-single-and-save': {
				if (
					isStressTestRunning() ||
					isIntegratedTestRunning() || this.ordinaryRunRunning || runningBinaries.length > 0 || runningCompilers.length > 0
				) {
					void vscode.window.showErrorMessage(
						'Stop the stress test before running test cases.',
					);
					break;
				}
				const problem = this.resolveRunProblem(message.problem);
				if (!problem) { break; }
				const id = message.id;
				this.ordinaryRunRunning = true;
				clearKillRequested();
				void runSingleAndSave(problem, id).catch(error => {
					void vscode.window.showErrorMessage(localize('judger.run.failed', 'Could not run testcases: {0}', String(error)));
				}).finally(() => {
					this.extensionToJudgeViewMessage({ command: 'not-running' });
					this.ordinaryRunRunning = false;
				});
				break;
			}

			case 'run-all-and-save': {
				void this.runAll(message.problem).catch(error => {
					void vscode.window.showErrorMessage(localize('judger.run.failed', 'Could not run testcases: {0}', String(error)));
				});
				break;
			}

			case 'stress-start': {
				if (
					isStressTestRunning() ||
					isIntegratedTestRunning() || this.ordinaryRunRunning ||
					runningBinaries.length > 0 ||
					runningCompilers.length > 0
				) {
					this.extensionToJudgeViewMessage({
						command: 'stress-finished',
						runId: message.runId,
						state: 'error',
						iteration: 0,
						message:
							'Stop the current run before starting a stress test.',
					});
					break;
				}
				const problem = this.resolveRunProblem(message.problem);
				if (problem) { await this.startStressTest({ ...message, problem }); }
				break;
			}

			case 'stress-stop': {
				if (this.embedded && !this.stressSession.snapshotFor(this.embedded.sourcePath)?.running) { break; }
				if (isStressTestRunning()) {
					killRunning();
				}
				break;
			}

			case 'get-stress-state': {
				this.extensionToJudgeViewMessage({
					command: 'stress-state',
					srcPath: message.srcPath,
					state: this.stressSession.snapshotFor(message.srcPath) ?? null,
				});
				break;
			}

			case 'open-stress-example': {
				try {
					const document =
						await vscode.workspace.openTextDocument({
							language: message.language,
							content: message.content,
						});
					await vscode.window.showTextDocument(document, {
						viewColumn: vscode.ViewColumn.Beside,
						preview: false,
					});
				} catch (error) {
					globalThis.logger.error(
						'Failed to open stress test example',
						error,
					);
					void vscode.window.showErrorMessage(
						'Failed to open the generator example.',
					);
				}
				break;
			}

			case 'pick-stress-file': {
				const selected = await vscode.window.showOpenDialog({
					canSelectFiles: true,
					canSelectFolders: false,
					canSelectMany: false,
					openLabel:
						message.role === 'std'
							? 'Select std'
							: 'Select generator',
				});
				const file = selected?.[0]?.fsPath;
				if (file && isValidLanguage(file)) {
					this.extensionToJudgeViewMessage({
						command: 'stress-file-selected',
						role: message.role,
						path: file,
					});
				} else if (file) {
					void vscode.window.showErrorMessage(
						'Unsupported source file extension.',
					);
				}
				break;
			}

			case 'copy-text': {
				try {
					await vscode.env.clipboard.writeText(message.text);
				} catch (error) {
					globalThis.logger.error(
						'Failed to copy text from webview',
						error,
					);
					void vscode.window.showErrorMessage(
						'Failed to copy text to the clipboard.',
					);
				}
				break;
			}

			case 'save': {
				const status = saveProblemFromWebview(message.problem);
				if (status === 'missing') { this.saveDraftIfPopulated(message.problem); }
				if (status === 'stale') {
					const current = getProblem(message.problem.srcPath);
					if (current) { this.extensionToJudgeViewMessage({ command: 'new-problem', problem: current, onlyIfActive: true }); }
				}
				break;
			}

			case 'kill-running': {
				const runSource = JudgeViewProvider.runOwner?.embedded?.sourcePath ?? JudgeViewProvider.runOwner?.problemPath;
				if (this.embedded && runSource !== this.embedded.sourcePath) { break; }
				if (message.testcaseId !== undefined) { stopTestcase(message.problem.srcPath, message.testcaseId); }
				else { killRunning(); }
				break;
			}

			case 'get-ext-logs': {
				this.sendExtLogs();
				break;
			}

			case 'delete-tcs': {
				if (this.embedded) { break; }
				this.extensionToJudgeViewMessage({
					command: 'new-problem',
					problem: undefined,
					onlineJudgeEnv: getDefaultOnlineJudge(),
				});
				await deleteProblemFile(message.problem.srcPath);
				break;
			}

			case 'submitBrowser': {
				logSubmission(`Webview submitBrowser received; currentProblem=${!!this.currentProblem}`);
				try {
					if (this.currentProblem) { await fillBrowserSubmission(this.currentProblem); }
				} finally {
					await this.extensionToJudgeViewMessage({ command: 'submit-finished' });
				}
				break;
			}

			case 'submitWithChoice': {
				logSubmission(`Webview submitWithChoice received; currentProblem=${!!this.currentProblem}`);
				try {
					let method = getDefaultSubmitMethod();
					if (method === 'ask') {
						const selection = await vscode.window.showQuickPick([
							{ label: 'VJudge', value: 'vjudge' as const },
							// allow-any-unicode-next-line
							{ label: localize('judger.submit.native', '原 OJ'), value: 'native' as const },
							{ label: localize('judger.prompt.openSettings', "Don't Ask Every Time, Go to Settings"), value: 'settings' as const },
							// allow-any-unicode-next-line
						], { placeHolder: localize('judger.submit.chooseMethod', '选择提交方式') });
						if (!selection) { break; }
						if (selection.value === 'settings') {
							await vscode.commands.executeCommand('workbench.action.openSettings', '@id:judger.general.defaultSubmitMethod');
							break;
						}
						method = selection.value;
					}
					if (method === 'vjudge') {
						if (this.currentProblem) { await fillBrowserSubmission(this.currentProblem); }
					} else {
						const hostname = new URL(message.problem.url).hostname;
						if (hostname === 'open.kattis.com') { await submitKattisProblem(message.problem); }
						else { storeSubmitProblem(message.problem); }
					}
				} finally {
					await this.extensionToJudgeViewMessage({ command: 'submit-finished' });
				}
				break;
			}

			case 'submitCf': {
				storeSubmitProblem(message.problem);
				break;
			}

			case 'submitCSES': {
				storeSubmitProblem(message.problem);
				break;
			}
			case 'submitKattis': {
				await submitKattisProblem(message.problem);
				break;
			}

			case 'submitShortestPath': {
				try {
					await vscode.commands.executeCommand(
						'shortestpath.oj.submitProblem',
						message.problem,
					);
				} catch (error) {
					void vscode.window.showErrorMessage(
						error instanceof Error
							? error.message
							: String(error),
					);
				}
				break;
			}

			case 'online-judge-env': {
				switch (message.value) {
					case 'true': {
						setOnlineJudgeEnv(true);
						break;
					}
					case 'false': {
						setOnlineJudgeEnv(false);
						break;
					}
					case 'default': {
						const val = getDefaultOnlineJudge();
						setOnlineJudgeEnv(val);
						this.extensionToJudgeViewMessage({
							command: 'update-online-judge-env',
							value: val,
						});
						break;
					}
				}
				break;
			}

			case 'get-initial-problem': {
				this.getInitialProblem();
				break;
			}


			case 'create-local-problem': {
				runTestCases();
				break;
			}

			case 'url': {
				if (typeof message.url === 'string' && /^https?:\/\//i.test(message.url) && URL.canParse(message.url)) {
					await vscode.commands.executeCommand('workbench.action.browser.open', { url: message.url, openInEditor: true });
				}
				break;
			}

			case 'open-settings': {
				vscode.commands.executeCommand(
					'workbench.action.openSettings',
					'@ext:shortestpath.judger',
				);
				break;
			}

			case 'open-file': {
				try {
					const doc = await vscode.workspace.openTextDocument(
						message.path,
					);
					await vscode.window.showTextDocument(doc, {
						viewColumn: vscode.ViewColumn.One,
						preview: false,
					});
				} catch (err: any) {
					globalThis.logger.error('Failed to open file', err);
					vscode.window.showErrorMessage(
						`Failed to open file: ${err.message}`,
					);
				}
				break;
			}

			default: {
				globalThis.logger.error(
					'Unknown event received from webview',
				);
			}
		}
	}

	private sendExtLogs() {
		this.extensionToJudgeViewMessage({
			command: 'ext-logs',
			logs: globalThis.storedLogs,
		});
	}

	private async startStressTest(
		message: Extract<WebviewToVSEvent, { command: 'stress-start' }>,
	) {
		const iterations = Math.floor(message.iterations);
		if (
			!Number.isFinite(iterations) ||
			iterations < 0 ||
			iterations > 100000
		) {
			this.extensionToJudgeViewMessage({
				command: 'stress-finished',
				runId: message.runId,
				state: 'error',
				iteration: 0,
				message: 'Iterations must be between 0 and 100000.',
			});
			return;
		}

		const generatorPath = message.generatorPath;
		const stdPath = message.stdPath;
		if (
			!generatorPath ||
			!stdPath ||
			!isValidLanguage(generatorPath) ||
			!isValidLanguage(stdPath)
		) {
			this.extensionToJudgeViewMessage({
				command: 'stress-finished',
				runId: message.runId,
				state: 'error',
				iteration: 0,
				message: 'Select a valid generator and standard program first.',
			});
			return;
		}

		try {
			this.stressSession.start(
				message.problem.srcPath,
				message.runId,
				iterations,
			);
			const result = await runStressTest(
				message.problem,
				generatorPath,
				stdPath,
				iterations,
				{
					onStatus: (phase, role, iteration, total) => {
						this.stressSession.status(phase, role, iteration, total);
						this.extensionToJudgeViewMessage({
							command: 'stress-status',
							runId: message.runId,
							phase,
							role,
							iteration,
							total,
						});
					},
					onProgress: (iteration, total) => {
						this.stressSession.progress(iteration, total);
						this.extensionToJudgeViewMessage({
							command: 'stress-progress',
							runId: message.runId,
							iteration,
							total,
						});
					},
					onFailure: (iteration, testcase, runResult) => {
						const current = getProblem(message.problem.srcPath) ?? message.problem;
						while (current.tests.some(test => test.id === testcase.id)) { testcase.id++; }
						runResult.id = testcase.id;
						const { stdout, stderr, diff } = runResult;
						const dialogResult = { stdout, stderr, diff: diff && { summary: diff.summary } };
						this.stressSession.failure(iteration, testcase, dialogResult);
						const updated = { ...current, tests: [...current.tests, testcase] };
						saveProblem(updated.srcPath, updated);
						this.extensionToJudgeViewMessage({ command: 'new-problem', problem: updated, onlyIfActive: true });
						this.extensionToJudgeViewMessage({ command: 'run-single-result', problem: updated, result: runResult });
						this.extensionToJudgeViewMessage({
							command: 'stress-failure',
							runId: message.runId,
							iteration,
							testcase,
							result: dialogResult,
						});
					},
				},
			);
			this.stressSession.finish(result.state, result.iteration);
			this.extensionToJudgeViewMessage({
				command: 'stress-finished',
				runId: message.runId,
				state: result.state,
				iteration: result.iteration,
			});
		} catch (error) {
			const failure = error instanceof StressFailure ? error : undefined;
			this.stressSession.finish(
				'error',
				failure?.iteration || 0,
				failure?.message,
			);
			this.extensionToJudgeViewMessage({
				command: 'stress-finished',
				runId: message.runId,
				state: 'error',
				iteration: failure?.iteration || 0,
				message: failure ? failure.message : 'Stress testing failed.',
			});
		}
	}

	private persistImportedTests(srcPath: string, tests: TestCase[]) {
		if (!getProblem(srcPath) && this.currentProblem?.srcPath === srcPath) {
			saveProblem(srcPath, { ...this.currentProblem, tests: [] });
		}
		const updated = persistImportedTests(srcPath, tests, vscode.workspace.getConfiguration('judger.problem').get('clearBeforeLoad', false));
		if (updated) { this.extensionToJudgeViewMessage({ command: 'new-problem', problem: updated, onlyIfActive: true }); }
	}

	private resolveRunProblem(snapshot: Problem): Problem | null {
		const status = saveProblemFromWebview(snapshot);
		if (status === 'missing' && this.currentProblem?.srcPath === snapshot.srcPath) {
			return this.saveDraftIfPopulated(snapshot) ? getProblem(snapshot.srcPath) : null;
		}
		if (status !== 'saved') {
			const current = getProblem(snapshot.srcPath);
			this.extensionToJudgeViewMessage({ command: 'new-problem', problem: current ?? undefined, onlyIfActive: !!current });
			return current;
		}
		const current = getProblem(snapshot.srcPath);
		// Storage promotes large inline data to file references. Reflect that before
		// sending results so the view neither keeps huge editors nor rejects the run.
		if (current && hasChangedTestcases(current.tests, snapshot.tests)) {
			this.extensionToJudgeViewMessage({ command: 'new-problem', problem: current, onlyIfActive: true });
		}
		return current;
	}

	/** Persist only a populated draft, and only for the source owned by this view. */
	private saveDraftIfPopulated(problem: Problem): boolean {
		if (!shouldPersistLocalDraft(problem, this.currentProblem?.srcPath)) { return false; }
		saveProblem(problem.srcPath, problem);
		this.currentProblem = problem;
		this.extensionToJudgeViewMessage({ command: 'problem-options', srcPath: problem.srcPath, patch: { storageRevision: problem.storageRevision } });
		return true;
	}

	public async compileSource(srcPath: string) {
		if (isStressTestRunning() || isIntegratedTestRunning() || this.ordinaryRunRunning || runningBinaries.length > 0 || runningCompilers.length > 0) {
			void vscode.window.showErrorMessage(localize('judger.run.busy', 'Stop the current run before running testcases.'));
			return;
		}
		this.ordinaryRunRunning = true;
		clearKillRequested();
		const problem = getProblem(srcPath);
		const executable = retainExecutable(getBinSaveLocation(srcPath, problem ? problemLanguage(getLanguage(srcPath), problem) : getLanguage(srcPath)), srcPath);
		try { await compileFile(srcPath, { instrumentation: !problem?.interactorPath, language: problem ? problemLanguage(getLanguage(srcPath), problem) : getLanguage(srcPath) }); }
		finally { executable.dispose(); this.extensionToJudgeViewMessage({ command: 'not-running' }); this.ordinaryRunRunning = false; }
	}

	public async runAll(problem: Problem) {
		if (isStressTestRunning() || isIntegratedTestRunning() || this.ordinaryRunRunning || runningBinaries.length > 0 || runningCompilers.length > 0) {
			void vscode.window.showErrorMessage(localize('judger.run.busy', 'Stop the current run before running testcases.'));
			return;
		}
		const current = this.resolveRunProblem(problem);
		if (!current) { return; }
		this.ordinaryRunRunning = true;
		clearKillRequested();
		try { await runAllAndSave(current); }
		catch (error) { void vscode.window.showErrorMessage(localize('judger.run.failed', 'Could not run testcases: {0}', String(error))); }
		finally {
			this.extensionToJudgeViewMessage({ command: 'not-running' });
			this.ordinaryRunRunning = false;
		}
	}

	private flushMessageBuffer() {
		const view = this._view;
		if (!view) { return; }
		this.messageBuffer.forEach((message) => {
			globalThis.logger.log('Restored buffer command', message.command);
			view.webview.postMessage(message);
		});
		this.messageBuffer = [];
	}

	private getInitialProblem() {
		if (this.embedded) {
			this.extensionToJudgeViewMessage({ command: 'new-problem', problem: getProblem(this.embedded.sourcePath) ?? undefined });
			return;
		}
		const doc = vscode.window.activeTextEditor?.document;
		this.extensionToJudgeViewMessage({
			command: 'new-problem',
			// A recreated view may request its initial state while focus is
			// on Output, a terminal, or the integrated browser. Reuse the
			// last source problem in that case instead of clearing the view.
			problem: getInitialJudgeProblem(
				doc,
				this.currentProblem,
				document => getProblemForDocument(document) ?? (document ? localProblemDraft(document.fileName) : undefined),
			),
			onlineJudgeEnv: onlineJudgeEnv,
		});

		// also load any messages from before that were lost.
		this.flushMessageBuffer();

		return;
	}

	public problemPath: string | undefined;

	public async focus(preserveFocus = false) {
		if (this.embedded) { return; }
		globalThis.logger.log('focusing');
		if (!this._view) {
			await vscode.commands.executeCommand('judger.judgeView.focus', { preserveFocus });
		} else {
			this._view.show?.(true);
		}
	}

	private focusIfNeeded = (message: VSToWebViewMessage) => {
		globalThis.logger.log(message.command);
		if (this.embedded || JudgeViewProvider.runOwner?.embedded) { return; }

		if (usesIntegratedTests(this.currentProblem)) {
			return;
		}

		switch (message.command) {
			case 'waiting-for-submit':
			case 'compiling-start':
			case 'run-all': {
				this.focus();
			}
		}

		if (
			message.command === 'new-problem' &&
			message.problem !== undefined &&
			getAutoShowJudgePref()
		) {
			this.focus(true);
		}
	};

	public async refreshSourceLifecycle(deleted: string[], renamed: { oldPath: string; newPath: string }[]): Promise<void> {
		for (const source of [...deleted, ...renamed.map(item => item.oldPath)]) { this.recentProblems.delete(source); }
		this.messageBuffer = this.messageBuffer.filter(message => !Object.prototype.hasOwnProperty.call(message, 'srcPath') || !deleted.includes((message as { srcPath: string }).srcPath));
		const source = this.problemPath;
		if (!source) { return; }
		if (deleted.includes(source)) {
			killRunning();
			await this.extensionToJudgeViewMessage({ command: 'new-problem', problem: undefined });
		} else {
			const moved = renamed.find(item => item.oldPath === source);
			if (moved) { await this.extensionToJudgeViewMessage({ command: 'new-problem', problem: getProblem(moved.newPath) ?? undefined }); }
		}
	}

	public async refreshBrowserSubmission(): Promise<void> {
		if (!this.currentProblem) { return; }
		let submission: ReturnType<typeof getBrowserSubmission>;
		try { submission = getBrowserSubmission(this.currentProblem.url); } catch { /* Invalid mapping. */ }
		const available = !!submission;
		this.currentProblem.browserSubmissionAvailable = available;
		this.currentProblem.browserSubmissionKind = submission?.kind;
		await this.extensionToJudgeViewMessage({ command: 'browser-submission-availability', srcPath: this.currentProblem.srcPath, available, kind: submission?.kind });
	}

	/** Posts a message to the webview. */
	public extensionToJudgeViewMessage = async (
		message: VSToWebViewMessage,
	) => {
		if (message.command === 'new-problem' && message.problem) {
			message.freopenTargets ??= sourceFreopenTargets(message.problem.srcPath, vscode.workspace.textDocuments);
		}
		if (!this.embedded) {
			for (const view of this.embeddedViews) {
				const source = 'srcPath' in message ? message.srcPath : 'problem' in message ? message.problem?.srcPath : undefined;
				const runSource = JudgeViewProvider.runOwner?.embedded?.sourcePath ?? JudgeViewProvider.runOwner?.problemPath;
				if (source === view.embedded?.sourcePath || source === undefined && message.command !== 'new-problem' && runSource === view.embedded?.sourcePath) {
					void view.extensionToJudgeViewMessage(message);
				}
			}
		}
		if (message.command === 'problem-options' && message.patch) {
			if (this.currentProblem?.srcPath === message.srcPath) { this.currentProblem = { ...this.currentProblem, ...message.patch }; }
			if (message.patch.name !== undefined && this.recentProblems.has(message.srcPath)) {
				this.rememberProblem({ srcPath: message.srcPath, name: message.patch.name });
			}
		}
		if (message.command === 'run-all-compile-failed') {
			this.rememberProblem(message);
		}
		if (message.command === 'run-single-result') {
			const { problem, result, testcase } = message;
			this.rememberProblem(problem);
			const executed = testcase ?? problem.tests.find(test => test.id === result.id);
			// The webview uses only the executed testcase to check for stale results.
			message = { command: message.command, result, problem: { ...problem, tests: executed ? [executed] : [] } };
		}
		if (message.command === 'new-problem') {
			if (message.onlyIfActive && message.problem?.srcPath !== this.currentProblem?.srcPath) { return; }
			if (message.problem) { this.rememberProblem(message.problem); }
			if (message.problem) {
				let submission: ReturnType<typeof getBrowserSubmission>;
				try { submission = getBrowserSubmission(message.problem.url); } catch { /* Invalid mapping: retain native submission. */ }
				message.problem = { ...message.problem, browserSubmissionAvailable: !!submission, browserSubmissionKind: submission?.kind };
			}
			message.onlineJudgeEnv = message.onlineJudgeEnv ?? onlineJudgeEnv;
			this.currentProblem = message.problem;
			this.problemPath = message.problem?.srcPath;
		}
		this.focusIfNeeded(message);
		if (this.embedded) { this.embedded.postMessage(message); return; }
		if (
			(this._view && this._view.visible) ||
			(this._view && getRetainWebviewContextPref())
		) {
			// Always focus on the view whenever a command is posted. Meh.
			// this._view.show?.(true); // `show` is not implemented in 1.49 but is for 1.50 insiders
			this._view.webview.postMessage(message);
			if (message.command !== 'submit-finished') {
				globalThis.logger.log('View got message', message);
			}
		} else {
			if (message.command !== 'new-problem') {
				globalThis.logger.log('Pushing to buffer', message.command);
				this.messageBuffer.push(message);
			} else {
				this.messageBuffer = [];
			}
		}
	};

	private getWebviewFrontend(webview: vscode.Webview, translations: typeof import('./translations').translations) {
		// Cache-bust webview assets: the vscode-webview service worker keeps serving
		// previously cached scripts after rebuilds unless the URL changes.
		const bust = (relative: string) => {
			const uri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, relative));
			let version = 0;
			try { version = Math.floor(fs.statSync(path.join(this._extensionUri.fsPath, relative)).mtimeMs); } catch { /* Fall back to an unversioned URL. */ }
			return uri.with({ query: `v=${version}` });
		};

		const styleUri = bust(path.join('dist', 'app.css'));

		const remoteServerAddress = getRemoteServerAddressPref();

		const showLiveUserCount = getLiveUserCountPref();

		const codiconsUri = webview.asWebviewUri(
			vscode.Uri.joinPath(this._extensionUri, 'dist', 'codicon.css'),
		);

		const generatedJsonUri = webview.asWebviewUri(
			vscode.Uri.joinPath(
				this._extensionUri,
				'dist',
				'static',
				'generated.json',
			),
		);

		const scriptUri = bust(path.join('dist', 'frontend.module.js'));

		const meowAudioUri = webview.asWebviewUri(
			vscode.Uri.joinPath(this._extensionUri, 'dist', 'meow.mp3'),
		);

		const remoteMessage = globalThis.remoteMessage
			? globalThis.remoteMessage.trim()
			: ' ';

		const locale = vscode.env.language;
		const translation = translations[locale] || translations.en;

		let pythonCommand = getPythonCommand();
		if (process.platform === 'win32' && pythonCommand === 'python3') {
			pythonCommand = 'python';
		}

		const problemConfiguration = vscode.workspace.getConfiguration('judger.problem', this.embedded ? vscode.Uri.file(this.embedded.sourcePath) : vscode.window.activeTextEditor?.document.uri ?? null);
		const values = {
			meowAudioUri: meowAudioUri.toString(), remoteMessage, generatedJsonUri: generatedJsonUri.toString(),
			remoteServerAddress, showLiveUserCount, translations: translation,
			judgePreferences: { expandBehavior: problemConfiguration.get('expandBehavior', 'failed'), hiddenStatuses: problemConfiguration.get('hiddenStatuses', []), clearBeforeLoad: problemConfiguration.get('clearBeforeLoad', false) },
			locale, pythonCommand, embeddedSourcePath: this.embedded?.sourcePath,
		};
		return { style: styleUri.toString(), codicons: codiconsUri.toString(), script: scriptUri.toString(), config: values };
	}

	private _getHtmlForWebview(webview: vscode.Webview, translations: typeof import('./translations').translations) {
		const { style, codicons, script, config } = this.getWebviewFrontend(webview, translations);
		const bootstrap = webviewBootstrap(config);
		const html = `
            <!DOCTYPE html>
            <html>
                <head>
                    <link rel="stylesheet" href="${style}" />
                    <link rel="stylesheet" href="${codicons}" />
                    <meta charset="UTF-8" />
                </head>
                <body>
                    <div id="app">
                        An error occurred! Restarting VS Code may solve the
                        issue. If not, please
                        <a href="https://github.com/KevinHuangIsLearning/competitive-programming-helper-plus/issues"
                            >report the bug on GitHub</a
                        >.
                    </div>
                    <script>${bootstrap}</script>
                    <script src="${script}"></script>
                </body>
            </html>
        `;

		return html;
	}
}

export default JudgeViewProvider;
