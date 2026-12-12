// Dependencies read preferences while loading, before activate() runs.
import './logger';
import { registerSourceLifecycle } from './registerSourceLifecycle';
import { registerIntegratedTestCommands } from './integratedTestCommands';
import { usesIntegratedTests } from './integratedTests';
import { Problem } from './types';
import { getProblemDirectory, migrateAllLegacyStorage } from './parser';
import { registerProblemDocuments } from './problemDocument';
import * as vscode from 'vscode';
import { migrateSettings } from './settingsMigration';
import { setupCompanionServer, handleNewProblem } from './companion';
import { registerBrowserImport } from './browserImport';
import runTestCases from './runTestCases';
import {
	editorChanged,
	editorClosed,
	editorTabsChanged,
    refreshActiveJudgeTab,
    checkLaunchWebview,
} from './webview/editorChange';
import { submitToCodeForces, submitToKattis } from './submit';
import { registerBrowserSubmission } from './browserSubmission';
import { registerProblemBrowser } from './problemBrowser';
import JudgeViewProvider from './webview/JudgeView';
import {
    getRetainWebviewContextPref,
    getDefaultOnlineJudge,
    getSaveLocationPref,
} from './preferences';
import config from './config';
import localize from './i18n';
import { setOnlineJudgeEnv } from './compiler';
import { checkUnsupported } from './utils';
import { createLatestTaskScheduler } from './webview/judgeLifecycle';
import { registerProblemNotes } from './problemNotes';
import { registerMarkdownEditor } from './markdownEditor';
import { cleanJudgerTempFiles } from './tempCleanup';
import { createSharedDirectoryReader } from './directoryReader';

let judgeViewProvider: JudgeViewProvider;
let statusBarItem: vscode.StatusBarItem;
export function updateJudgeVisibility(problem: Problem | undefined): void {
    const integrated = usesIntegratedTests(problem);
    // Dirty-state changes also refresh the active tab. Visibility updates must
    // never open a sidebar or move focus away from the source being edited.
    void vscode.commands.executeCommand('setContext', 'shortestpath.oj.integratedLocalTests', integrated);
    if (integrated) { statusBarItem?.hide(); } else { statusBarItem?.show(); }
}

export const getJudgeViewProvider = () => {
    return judgeViewProvider;
};

const registerCommands = (context: vscode.ExtensionContext) => {
    globalThis.logger.log('Registering commands');
    registerProblemNotes(context);
    registerMarkdownEditor(context);
    let dashboard: ReturnType<typeof import('./webview/DashboardView').createDashboard> | undefined;
    context.subscriptions.push(
        vscode.commands.registerCommand('judger.getHomepageHeatmap', async () => (await import('./webview/DashboardView')).getHomepageHeatmap()),
        vscode.commands.registerCommand('judger.refreshDashboard', () => dashboard?.refresh()),
        vscode.commands.registerCommand('judger.openDashboard', async () => {
            const { createDashboard } = await import('./webview/DashboardView');
            if (!dashboard) {
                dashboard = createDashboard(context);
                context.subscriptions.push(dashboard);
            }
            dashboard.open();
        }),
    );
    registerBrowserSubmission(context);
    registerProblemBrowser(context, problem => judgeViewProvider?.extensionToJudgeViewMessage({ command: 'new-problem', problem, onlyIfActive: true }));
    context.subscriptions.push(vscode.commands.registerCommand('judger.selfTestEnvironment', async options => (await import('./environmentSelfTest')).runEnvironmentSelfTest(options)));
    registerBrowserImport(context, (problem, sourceUrl) => handleNewProblem(problem, undefined, undefined, true, true, sourceUrl));
    context.subscriptions.push(vscode.commands.registerCommand('judger.getProblemDirectory', (srcPath: string) => getProblemDirectory(srcPath)));
    // Keep existing user keybindings and external callers working after the ID change.
    for (const command of ['runTestCases', 'submitToCodeForces', 'submitToKattis', 'compileWithoutRunning', 'runSubmitScript', 'getSubmitScriptAliases', 'getSubmitScriptDefaults', 'judgeView.focus']) {
        context.subscriptions.push(vscode.commands.registerCommand(`cph.${command}`, (...args: unknown[]) => vscode.commands.executeCommand(`judger.${command}`, ...args)));
    }
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('judger.general')) { void judgeViewProvider?.refreshBrowserSubmission(); }
    }));
    const disposable = vscode.commands.registerCommand(
        'judger.runTestCases',
        () => {
            runTestCases();
        },
    );

    const disposable2 = vscode.commands.registerCommand(
        'extension.runCodeforcesTestcases',
        () => {
            runTestCases();
        },
    );

    const disposable3 = vscode.commands.registerCommand(
        'judger.submitToCodeForces',
        () => {
            submitToCodeForces();
        },
    );
    const disposable4 = vscode.commands.registerCommand(
        'judger.submitToKattis',
        () => {
            submitToKattis();
        },
    );

    const disposable5 = vscode.commands.registerCommand(
        'judger.compileWithoutRunning',
        async () => {
            globalThis.logger.log('Running command "compileWithoutRunning"');
            const editor = vscode.window.activeTextEditor;
            if (editor === undefined) {
                checkUnsupported('');
                return;
            }
            const srcPath = editor.document.fileName;
            if (checkUnsupported(srcPath)) {
                return;
            }
            await getJudgeViewProvider().compileSource(srcPath);
        },
    );

    judgeViewProvider = new JudgeViewProvider(context.extensionUri);
	context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(event => {
		if (event.document.uri.scheme === 'file' && /\.(c|cc|cpp|cxx|h|hh|hpp|hxx)$/i.test(event.document.fileName)) {
			judgeViewProvider.refreshFreopenTargets();
		}
	}));
    registerIntegratedTestCommands(context, () => judgeViewProvider.isOrdinaryRunRunning);

    const webviewView = vscode.window.registerWebviewViewProvider(
        JudgeViewProvider.viewType,
        judgeViewProvider,
        {
            webviewOptions: {
                retainContextWhenHidden: getRetainWebviewContextPref(),
            },
        },
    );

    context.subscriptions.push(webviewView);
    context.subscriptions.push(disposable);
    context.subscriptions.push(disposable2);
    context.subscriptions.push(disposable3);
    context.subscriptions.push(disposable4);
    context.subscriptions.push(disposable5);
};

// This method is called when the extension is activated
export async function activate(context: vscode.ExtensionContext) {
    await migrateSettings(context);
    setOnlineJudgeEnv(getDefaultOnlineJudge());
    globalThis.logger.log('cph: activate() execution started');
    globalThis.extensionContext = context;
    if (config.telemetryKey) {
        const { default: TelemetryReporter } = await import('@vscode/extension-telemetry');
        const reporter = new TelemetryReporter(config.telemetryKey);
        globalThis.reporter = reporter;
        context.subscriptions.push(reporter);
    } else {
        globalThis.reporter = { sendTelemetryEvent() { } };
    }

    downloadRemoteMessage();

    statusBarItem = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Left,
        1000,
    );
    statusBarItem.text = localize(
        'judger.extension.statusBarText',
        ' {0}  Run Testcases',
        '$(run-all)',
    );
    statusBarItem.tooltip = localize(
        'judger.extension.statusBarTooltip',
        'ShortestPath Judger - Run all testcases or create if none exist.',
    );
    context.subscriptions.push(statusBarItem);
    statusBarItem.show();
    statusBarItem.command = 'judger.runTestCases';

    registerCommands(context);
    const readStartupDirectory = createSharedDirectoryReader();
    registerSourceLifecycle(context, async result => {
        await judgeViewProvider.refreshSourceLifecycle(result.deleted, result.renamed);
        try { await vscode.commands.executeCommand('shortestpath.oj.sourceFilesChanged', result); } catch { /* OJ may not be installed or active. */ }
        await vscode.commands.executeCommand('judger.refreshDashboard');
    }, async () => {
        if (vscode.extensions.getExtension('shortestpath.shortestpath-oj')) { await vscode.commands.executeCommand('shortestpath.oj.prepareSourceFilesChange'); }
    }, readStartupDirectory);
    registerProblemDocuments(context, problem => { void judgeViewProvider.extensionToJudgeViewMessage({ command: 'new-problem', problem, onlyIfActive: true }); });
    // Compiled artifacts and program output from an earlier run are never reused.
    const workspaceRoots = vscode.workspace.workspaceFolders?.filter(folder => folder.uri.scheme === 'file').map(folder => folder.uri.fsPath) ?? [];
    // An update migrates every record once; opening a problem must not wait on it.
    const storageLayoutVersion = 3;
    if (context.globalState.get<number>('judger.storageLayoutVersion') !== storageLayoutVersion) {
        setTimeout(async () => {
            const title = localize(
                'judger.storage.migrating',
                'Moving problem data into the new folders',
            );
            try {
                const migrated = await vscode.window.withProgress(
                    { location: vscode.ProgressLocation.Notification, title, cancellable: false },
                    progress => migrateAllLegacyStorage(
                        workspaceRoots,
                        getSaveLocationPref() || undefined,
                        (done, total, name) => progress.report({ message: `${name} (${done}/${total})`, increment: total ? 100 / total : 0 }),
                    ),
                );
                if (migrated) {
                    globalThis.logger.log(`Migrated ${migrated} Judger problem record(s)`);
                    void vscode.window.showInformationMessage(localize(
                        'judger.storage.migrated',
                        'Moved {0} problem(s) to the new folders. Old copies were removed.',
                        migrated,
                    ));
                }
                void context.globalState.update('judger.storageLayoutVersion', storageLayoutVersion);
            } catch (error) {
                globalThis.logger.log('Unable to migrate Judger problem storage', String(error));
            }
        }, 0);
    }
    void cleanJudgerTempFiles(workspaceRoots, getSaveLocationPref() || undefined, readStartupDirectory)
        .catch(error => globalThis.logger.log('Unable to clean Judger temporary files', String(error)));
    const companion = setupCompanionServer();
    if (companion) { context.subscriptions.push(new vscode.Disposable(() => companion.close())); }
    checkLaunchWebview();

	const tabChangeScheduler = createLatestTaskScheduler(
		(task) => setTimeout(task, 0),
		(handle) => clearTimeout(handle),
	);
	context.subscriptions.push(
		vscode.workspace.onDidCloseTextDocument((e) => {
			editorClosed(e);
			judgeViewProvider.refreshFreopenTargets();
			tabChangeScheduler.schedule(refreshActiveJudgeTab);
		}),
		new vscode.Disposable(tabChangeScheduler.dispose),
	);
    context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabGroups(() => tabChangeScheduler.schedule(refreshActiveJudgeTab)));
	// A document can remain retained after its final editor tab is closed, so
	// use the tab model rather than visible editors to distinguish closing a
	// source tab from merely moving focus to another editor.
	context.subscriptions.push(
		vscode.window.tabGroups.onDidChangeTabs(event => {
			editorTabsChanged(event.opened, event.closed);
			tabChangeScheduler.schedule(refreshActiveJudgeTab);
		}),
	);

	const activeEditorChangeScheduler = createLatestTaskScheduler(
        (task) => setTimeout(task, 0),
        (handle) => clearTimeout(handle),
	);
    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor(() => {
            // A custom editor (such as the integrated browser) may emit this
            // event while VS Code is still transitioning tabs. Read the settled
            // active text editor on the next turn instead of using that transient
            // event payload.
            activeEditorChangeScheduler.schedule(() => {
                editorChanged(vscode.window.activeTextEditor);
            });
        }),
        new vscode.Disposable(activeEditorChangeScheduler.dispose),
    );

    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('judger.general.defaultOnlineJudge')) {
            const newValue = getDefaultOnlineJudge();
            setOnlineJudgeEnv(newValue);
            getJudgeViewProvider().extensionToJudgeViewMessage({
                command: 'update-online-judge-env',
                value: newValue,
            });
        }
    }));

    return { createEmbeddedJudge: (webview: vscode.Webview, sourcePath: string, postMessage: (message: import('./types').VSToWebViewMessage) => void) => judgeViewProvider.createEmbeddedView(webview, sourcePath, postMessage) };
}

async function downloadRemoteMessage() {
    try {
        globalThis.logger.log('Fetching remote message');
        globalThis.remoteMessage = await (
            await fetch(config.remoteMessageUrl)
        ).text();
        getJudgeViewProvider().extensionToJudgeViewMessage({
            command: 'remote-message',
            message: globalThis.remoteMessage,
        });
        globalThis.logger.log(
            'Remote message fetched',
            globalThis.remoteMessage,
        );
    } catch (e) {
        globalThis.logger.error('Error fetching remote message', e);
    }
}
