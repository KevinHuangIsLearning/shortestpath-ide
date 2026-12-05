import { CompanionRequestError, readCompanionRequest, renderProblemTemplate, validateCompanionProblem } from './companionProtocol';
import { normalizeBrowserImportFileName, validateBrowserImportFileName } from './browserImportFileName';
import { expandLocalHeaders } from './localHeaders';
import http from 'http';
import config from './config';
import { Problem, CphSubmitResponse, CphEmptyResponse } from './types';
import { getProblem, saveProblem } from './parser';
import { preserveIntegratedTests, usesIntegratedTests } from './integratedTests';
import { appendShortestPathTestCase } from './shortestpathOj';
import * as vscode from 'vscode';
import path from 'path';
import { readFileSync, existsSync } from 'fs';
import { isCodeforcesUrl, isLuoguUrl, isAtCoderUrl, randomId } from './utils';
import {
    getDefaultLangPref,
    getPythonCommand,
    getLanguageId,
    useShortCodeForcesName,
    useShortLuoguName,
    useShortAtCoderName,
    getMenuChoices,
    getDefaultLanguageTemplateFileLocation,
    getCppTemplate,
    includeProblemIndex,
    wordRegex,
    doTemplateFileVariableReplacement,
    getFileNameTemplate,
    getFileNameTemplateOverrides,
    getShortestPathImportPrefix,
    getShortestPathImportCategoryEnabled,
    getOjMapping,
    getDefaultProblemSource,
    getVjudgeOjNames,
    getVjudgeOpenInBrowser,
    getVjudgeUrlSuffix,
} from './preferences';
import {
    appendVjudgeUrlSuffix,
    getProblemDisplayTarget,
    getProblemSourceForUrl,
    restoreOriginalProblemUrl,
    type ProblemSource,
} from './problemDisplay';
import { getProblemName } from './submit';
import { runTool } from './toolProcess';
import { getJudgeViewProvider } from './extension';
import { initializeProblemSourceFile } from './problemSourceFile';
import { openProblemBrowser } from './problemBrowser';
import { getShortestPathProblemPath } from './shortestpathProblemPath';
import {
    decodeShortestPathSourcePath,
    words_in_text,
    toPascalCase,
    replaceFileNamePlaceholders,
    sanitizeFileName,
    findTemplateCursorPlaceholder,
} from './utilsPure';
import telmetry from './telmetry';
import os from 'os';
import localize from './i18n';

const emptyResponse: CphEmptyResponse = { empty: true };
let savedResponse: CphEmptyResponse | CphSubmitResponse = emptyResponse;
const COMPANION_LOGGING = false;

export const submitKattisProblem = async (problem: Problem) => {
    globalThis.reporter.sendTelemetryEvent(telmetry.SUBMIT_TO_KATTIS);
    const srcPath = problem.srcPath;
    const homedir = os.homedir();
    const directoryChar = process.platform === 'win32' ? '\\' : '/';
    const submitPath = `${homedir}${directoryChar}.kattis${directoryChar}submit.py`;

    if (
        !existsSync(
            `${homedir}${directoryChar}.kattis${directoryChar}.kattisrc`,
        ) ||
        !existsSync(
            `${homedir}${directoryChar}.kattis${directoryChar}submit.py`,
        )
    ) {
        vscode.window.showErrorMessage(
            localize(
                'judger.companion.kattisError',
                'Please ensure .kattisrc and submit.py are present in {0}',
                `${homedir}${directoryChar}.kattis${directoryChar}`,
            ),
        );
        return;
    }

    getJudgeViewProvider().extensionToJudgeViewMessage({ command: 'waiting-for-submit' });
    try {
        const python = getPythonCommand();
        const result = await runTool(process.platform === 'win32' && python === 'python3' ? 'python' : python, [submitPath, '-f', srcPath], [], 60000, 'Y\n');
        globalThis.logger.log('Kattis submission', result);
        if (result.code !== 0 || result.signal || result.timeOut || result.outputLimitExceeded) {
            void vscode.window.showErrorMessage(localize('judger.submit.failed', 'Submission failed: {0}', result.stderr || result.stdout));
        }
    } catch (error) {
        void vscode.window.showErrorMessage(localize('judger.submit.failed', 'Submission failed: {0}', String(error)));
    } finally { getJudgeViewProvider().extensionToJudgeViewMessage({ command: 'submit-finished' }); }

};

/** Stores a response to be submitted to CF page soon. */
export const storeSubmitProblem = (problem: Problem) => {
    const srcPath = problem.srcPath;
    const problemName = getProblemName(problem.url);
    const sourceCode = vscode.workspace.getConfiguration('judger.submission', vscode.Uri.file(srcPath)).get('expandLocalHeaders', false) && /\.(cpp|cc|cxx)$/i.test(srcPath) ? expandLocalHeaders(srcPath) : readFileSync(srcPath).toString();
    const languageId = getLanguageId(problem.srcPath);
    savedResponse = {
        empty: false,
        url: problem.url,
        problemName,
        sourceCode,
        languageId,
    };
    globalThis.reporter.sendTelemetryEvent(telmetry.SUBMIT_TO_CODEFORCES);
    globalThis.logger.log('Stored savedResponse', savedResponse);
};

type ProblemCreationResult = { created: boolean; sourcePath?: string };

export const setupCompanionServer = () => {
    try {
        const server = http.createServer(async (req, res) => {
            const { headers } = req;
            // Browsers and page-based companion clients send a CORS preflight
            // before the JSON POST. Answer it without trying to parse a body.
            const requestedHeaders = headers['access-control-request-headers'];
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', typeof requestedHeaders === 'string' && requestedHeaders
                ? requestedHeaders
                : 'Content-Type, X-ShortestPath-OJ, X-ShortestPath-OJ-Add-Test, X-ShortestPath-Source-Path, X-ShortestPath-Source-Path-Encoded, X-ShortestPath-Context, CPH-Submit');
            if (req.method === 'OPTIONS') {
                res.statusCode = 204;
                res.end();
                return;
            }
            if (req.method !== 'POST') {
                res.statusCode = 405;
                res.setHeader('Allow', 'POST, OPTIONS');
                res.end();
                return;
            }
            const waitForProblemCreation = headers['x-shortestpath-oj'] === 'true';
            const addShortestPathTest = headers['x-shortestpath-oj-add-test'] === 'true';
            const preferredSourcePath = decodeShortestPathSourcePath(headers['x-shortestpath-source-path-encoded'], headers['x-shortestpath-source-path']);

            if (headers['cph-submit'] === 'true') {
                res.write(JSON.stringify(savedResponse));
                if (COMPANION_LOGGING) {
                    globalThis.logger.log(
                        'Request was from the cph-submit extension; sending savedResponse and clearing it',
                        savedResponse,
                    );
                }

                if (savedResponse.empty !== true) {
                    getJudgeViewProvider().extensionToJudgeViewMessage({
                        command: 'submit-finished',
                    });
                }
                savedResponse = emptyResponse;
                res.end();
                return;
            }

            try {
                    const payload = await readCompanionRequest(req);
                    if (addShortestPathTest) {
                        const result = appendShortestPathTest(preferredSourcePath, payload);
                        res.statusCode = result.added === undefined ? 422 : 200;
                        res.setHeader('Content-Type', 'application/json; charset=utf-8');
                        res.end(JSON.stringify(result));
                        return;
                    }
                    const problem = validateCompanionProblem(payload);
                    if (waitForProblemCreation) { problem.shortestPath = true; }
                    if (!waitForProblemCreation) {
                        await handleNewProblem(problem);
                        res.write(JSON.stringify(savedResponse));
                        res.end();
                        return;
                    }
                    const contextHash = typeof headers['x-shortestpath-context'] === 'string' && /^[a-f0-9]{64}$/.test(headers['x-shortestpath-context']) ? headers['x-shortestpath-context'] : undefined;
                    const result = await handleNewProblem(problem, preferredSourcePath, contextHash);
                    res.statusCode = result.created ? 200 : 422;
                    res.setHeader('Content-Type', 'application/json; charset=utf-8');
                    res.end(JSON.stringify(result));
                    if (COMPANION_LOGGING) {
                        globalThis.logger.log(
                            'Companion server processed a problem request.',
                        );
                    }
                } catch (e) {
                    const raw = e instanceof CompanionRequestError ? e.rawBody ?? '' : '';
                    const contentType = typeof headers['content-type'] === 'string' ? headers['content-type'] : 'unknown';
                    vscode.window.showErrorMessage(
                        localize(
                            'judger.companion.parseError',
                            'Error parsing problem from companion {0}. Raw problem: {1}',
                            `${String(e)} (${req.method ?? 'unknown'}, ${contentType}, ${raw.length} bytes)`,
                            raw ? raw.slice(0, 1000) : '<empty body>',
                        ),
                    );
                    res.statusCode = e instanceof CompanionRequestError ? e.status : 500;
                    res.end();
                }
        });
        server.listen(config.port, '127.0.0.1');
        server.on('error', (err) => {
            vscode.window.showErrorMessage(
                localize(
                    'judger.companion.serverError',
                    'Are multiple VSCode windows open? Judger will work on the first opened window. Judger server encountered an error: {0}, companion may not work.',
                    err.message,
                ),
            );
        });
        globalThis.logger.log(
            'Companion server listening on port',
            config.port,
        );
        return server;
    } catch (e) {
        globalThis.logger.error('Companion server error :', e);
    }
};

function appendShortestPathTest(preferredSourcePath: string | undefined, value: unknown): { added?: boolean; message?: string } {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const sourcePath = folder ? getPreferredSourcePath(folder, preferredSourcePath) : undefined;
    if (!sourcePath) {
        return { message: '请先打开包含 Judger 题目的工作区。' };
    }
    if (typeof value !== 'object' || value === null) {
        return { message: '反例格式无效。' };
    }
    const { input, output } = value as { input?: unknown; output?: unknown };
    if (typeof input !== 'string' || typeof output !== 'string') {
        return { message: '反例输入或输出无效。' };
    }
    const problem = getProblem(sourcePath);
    if (!problem) {
        return { message: '未找到该文件对应的 Judger 题目。' };
    }
    const added = appendShortestPathTestCase(problem, input, output, randomId(problem.tests.length));
    if (added) {
        saveProblem(sourcePath, problem);
        getJudgeViewProvider().extensionToJudgeViewMessage({ command: 'new-problem', problem });
    }
    return { added };
}

interface OjInfo {
    mapped: boolean;
    oj: string;
    ojName: string;
    contestId: string;
    problemId: string;
    problemSource?: ProblemSource;
}

/** Detect OJ metadata from a problem URL. All detection is driven by judger.general.ojMapping configuration. */
const detectOj = (urlStr: string): OjInfo => {
    const result: OjInfo = { mapped: false, oj: '', ojName: '', contestId: '', problemId: '' };
    try {
        const url = new URL(urlStr);
        const hostname = url.hostname;

        const mapping = getOjMapping();
        if (!mapping) { return result; }

        for (const [pattern, entry] of Object.entries(mapping)) {
            if (!entry) { continue; }
            if (!hostname.includes(pattern) && !pattern.includes(hostname)) {
                continue;
            }
            result.mapped = true;
            result.oj = entry.oj || '';
            result.ojName = entry.ojName || '';
            result.problemSource =
                entry.problemSource === 'original' ||
                entry.problemSource === 'vjudge' ||
                entry.problemSource === 'none'
                    ? entry.problemSource
                    : undefined;
            if (result.oj === 'ShortestPath') {
                result.problemSource = 'none';
            }
            if (entry.contestIdRegex) {
                const m = urlStr.match(entry.contestIdRegex);
                if (m) { result.contestId = m[1]; }
            }
            if (entry.problemIdRegex) {
                const m = urlStr.match(entry.problemIdRegex);
                if (m) { result.problemId = m[1]; }
            }
            return result;
        }
    } catch (err) {
        globalThis.logger.error('Failed to detect OJ metadata:', err);
    }
    return result;
};

function configuredFileNameTemplate(problem: Problem): string | null {
    const override = getFileNameTemplateOverrides()?.[detectOj(problem.url).oj]?.trim();
    return override || getFileNameTemplate()?.trim() || null;
}

export const getProblemFileName = (problem: Problem, ext: string) => {
    const originalName = problem.name;
    const originalSections = originalName.split(' - ');
    const problemIndex =
        originalSections.length > 1 ? originalSections[0].trim() : '';

    if (!includeProblemIndex()) {
        const sections = problem.name.split(' - ');
        if (sections.length > 1) {
            problem.name = sections.splice(1).join();
        }
    }

    const fileNameTemplate = configuredFileNameTemplate(problem);
    const ojInfo = detectOj(problem.url);
    if (fileNameTemplate) {
        const words = words_in_text(problem.name, wordRegex());
        let slug: string;
        if (words === null) {
            slug = problem.name.replace(/\W+/g, '_');
        } else {
            slug = words.join('_');
        }

        if (ext === 'java') {
            slug = toPascalCase(slug);
        }

        const { oj, ojName, contestId, problemId } = ojInfo;

        let lang = ext;
        for (const [languageName, languageExt] of Object.entries(
            config.extensions,
        )) {
            if (languageExt === ext) {
                lang = languageName;
                break;
            }
        }

        const filename = replaceFileNamePlaceholders(fileNameTemplate, {
            name: problem.name,
            index: problemIndex,
            slug,
            group: problem.group,
            url: problem.url,
            ext,
            lang,
            contestId,
            problemId,
            oj,
            ojName,
        });
        return sanitizeFileName(filename);
    }

    if (isCodeforcesUrl(new URL(problem.url)) && useShortCodeForcesName()) {
        return `${getProblemName(problem.url)}.${ext}`;
    } else if (isLuoguUrl(new URL(problem.url)) && useShortLuoguName()) {
        // Url is like https://www.luogu.com.cn/problem/P1000
        const pattern = /problem\/(\w+)/;
        const match = problem.url.match(pattern);
        return `${match?.[1] ?? ''}.${ext}`;
    } else if (isAtCoderUrl(new URL(problem.url)) && useShortAtCoderName()) {
        // Url is like https://atcoder.jp/contests/abc311/tasks/abc311_a
        const pattern = /tasks\/(\w+)_(\w+)/;
        const match = problem.url.match(pattern);
        return `${match?.[1] ?? ''}${match?.[2] ?? ''}.${ext}`;
    } else {
        globalThis.logger.log(
            isCodeforcesUrl(new URL(problem.url)),
            useShortCodeForcesName(),
        );

        const words = words_in_text(problem.name, wordRegex());
        let baseName: string;
        if (words === null) {
            baseName = problem.name.replace(/\W+/g, '_');
        } else {
            baseName = words.join('_');
        }

        // For Java, use PascalCase without underscores
        if (ext === 'java') {
            baseName = toPascalCase(baseName);
        }

        return `${baseName}.${ext}`;
    }
};

/** Handle the `problem` sent by Competitive Companion, such as showing the webview, opening an editor, managing layout etc. */
export const handleNewProblem = async (problem: Problem, preferredSourcePath?: string, contextHash?: string, silent = false, promptForFileName = false, browserSourceUrl?: string): Promise<ProblemCreationResult> => {
    globalThis.reporter.sendTelemetryEvent(telmetry.GET_PROBLEM_FROM_COMPANION);
    // If webview may be focused, close it, to prevent layout bug.
    if (vscode.window.activeTextEditor === undefined) {
        getJudgeViewProvider().extensionToJudgeViewMessage({
            command: 'new-problem',
            problem: undefined,
        });
    }
    const folder = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
    if (folder === undefined) {
        if (silent) { throw new Error(localize('judger.companion.openFolder', 'Please open a folder first.')); }
        vscode.window.showInformationMessage(
            localize('judger.companion.openFolder', 'Please open a folder first.'),
        );
        return { created: false };
    }
    const fixedProblemPath = getShortestPathProblemPath(problem.url, problem.name, getShortestPathImportPrefix(), getShortestPathImportCategoryEnabled(), process.env.SHORTESTPATH_OJ_DEV_ORIGIN, problem.shortestPathImportContext);
    const defaultLanguage = fixedProblemPath ? 'cpp' : getDefaultLangPref();
    let extn: string;

    if (defaultLanguage === null) {
        const allChoices = new Set(Object.keys(config.extensions));
        const userChoices = getMenuChoices();
        const choices = userChoices.filter((x) => allChoices.has(x));
        const selected = await vscode.window.showQuickPick(choices);
        if (!selected) {
            if (silent) { return { created: false }; }
            vscode.window.showInformationMessage(
                localize(
                    'judger.companion.aborted',
                    'Aborted creation of new file',
                ),
            );
            return { created: false };
        }
        // @ts-ignore
        extn = config.extensions[selected];
    } else {
        //@ts-ignore
        extn = config.extensions[defaultLanguage];
    }
    let url: URL;
    try {
        url = new URL(problem.url);
    } catch (err) {
        globalThis.logger.error(err);
        return { created: false };
    }
    if (url.hostname === 'open.kattis.com') {
        const splitUrl = problem.url.split('/');
        problem.name = splitUrl[splitUrl.length - 1];
    }
    const receivedProblemUrl = problem.url;
    // Capture provenance before restoring a VJudge URL to the original OJ.
    problem.importedUrl = browserSourceUrl ?? receivedProblemUrl;
    try { problem.importedFrom = new URL(problem.importedUrl).hostname; } catch { problem.importedFrom = undefined; }

    problem.url = restoreOriginalProblemUrl(problem.url, getVjudgeOjNames());

    // Determine the VJudge URL to open. For a VJudge import retain the exact
    // received URL; otherwise derive it from the restored original OJ URL.
    let vjudgeUrlToOpen: string | undefined;
    const originalOj = detectOj(problem.url);
    const vjudgeMapping = getVjudgeOjNames();
    if (getVjudgeOpenInBrowser()) {
        try {
            const urlObj = new URL(receivedProblemUrl);
            if (urlObj.hostname.endsWith('vjudge.net')) {
                vjudgeUrlToOpen = receivedProblemUrl;
            } else {
                const ojInfo = detectOj(problem.url);
                if (ojInfo.oj && ojInfo.problemId) {
                    if (vjudgeMapping) {
                        const [matchKey, matchEntry] =
                            Object.entries(vjudgeMapping).find(
                                ([k]) =>
                                    k.toLowerCase() ===
                                        ojInfo.oj.toLowerCase() ||
                                    k.toLowerCase() ===
                                        ojInfo.ojName.toLowerCase(),
                            ) || [];
                        if (matchKey && matchEntry) {
                            const vjKey = matchEntry.vjudgeUrlKey || matchKey;
                            const fmt =
                                matchEntry.compositeFormat ||
                                '{contestId}{problemId}';
                            const compositeId = replaceFileNamePlaceholders(
                                fmt,
                                {
                                    contestId: ojInfo.contestId || '',
                                    problemId: ojInfo.problemId,
                                },
                            );
                            vjudgeUrlToOpen = `https://vjudge.net/problem/${vjKey}-${compositeId}`;
                        }
                    }
                }
            }
        } catch (err) {
            globalThis.logger.error('Failed to create VJudge URL:', err);
        }
    }

    const previousSourcePath = getPreferredSourcePath(folder, preferredSourcePath);
    let srcPath: string;
    let replaceSource = false;
    if (promptForFileName && !fixedProblemPath && !previousSourcePath && !detectOj(browserSourceUrl ?? receivedProblemUrl).mapped) {
        const suggested = path.basename(getProblemFileName({ ...problem }, extn));
        const selected = await vscode.window.showSaveDialog({
            title: localize('judger.browserImport.fileNameTitle', 'Import Problem'),
            defaultUri: vscode.Uri.file(path.join(folder, suggested)),
            filters: { [extn.toUpperCase()]: [extn] },
        });
        if (!selected) { return { created: false }; }
        const invalid = validateBrowserImportFileName(path.basename(selected.fsPath), extn);
        if (invalid) {
            vscode.window.showErrorMessage(invalid);
            return { created: false };
        }
        srcPath = path.join(path.dirname(selected.fsPath), normalizeBrowserImportFileName(path.basename(selected.fsPath), extn));
        // Only the exact dialog target has received the native overwrite confirmation.
        replaceSource = existsSync(srcPath) && srcPath === selected.fsPath;
        if (existsSync(srcPath) && !replaceSource) {
            vscode.window.showErrorMessage(localize('judger.browserImport.fileExists', 'A file with this name already exists.'));
            return { created: false };
        }
    } else if (fixedProblemPath) {
        srcPath = previousSourcePath ?? path.join(folder, fixedProblemPath);
    } else {
        let titleFileName: string;
        if (promptForFileName && !previousSourcePath && !configuredFileNameTemplate(problem)) {
            const suggested = getProblemFileName({ ...problem }, extn);
            const entered = await vscode.window.showInputBox({
                title: localize('judger.browserImport.fileNameTitle', 'Import Problem'),
                prompt: localize('judger.browserImport.fileNamePrompt', 'No filename template is configured. Enter a filename for {0}.', problem.name),
                value: suggested,
                ignoreFocusOut: true,
                validateInput: value => {
                    const invalid = validateBrowserImportFileName(value, extn);
                    if (invalid) { return invalid; }
                    return existsSync(path.join(folder, normalizeBrowserImportFileName(value, extn)))
                        ? localize('judger.browserImport.fileExists', 'A file with this name already exists.') : undefined;
                },
            });
            if (entered === undefined) { return { created: false }; }
            if (validateBrowserImportFileName(entered, extn)) { return { created: false }; }
            titleFileName = normalizeBrowserImportFileName(entered, extn);
            if (existsSync(path.join(folder, titleFileName))) { return { created: false }; }
        } else {
            titleFileName = getProblemFileName(problem, extn);
        }
        const parsedFileName = path.parse(titleFileName);
        const problemFileName = contextHash && !problem.shortestPath && !fixedProblemPath ? path.join(parsedFileName.dir, `${parsedFileName.name}_${contextHash.slice(0, 24)}.${extn}`) : titleFileName;
        srcPath = previousSourcePath ?? path.join(folder, problemFileName);
    }
    const cppTemplate = extn === 'cpp' ? getCppTemplate() : null;
    // Validate before creating files or changing the browser layout, so retry remains safe.
    if (silent && defaultLanguage && cppTemplate === null && (replaceSource || !existsSync(srcPath))) {
        const templateLocation = getDefaultLanguageTemplateFileLocation();
        if (templateLocation !== null && !existsSync(templateLocation)) {
            throw new Error(localize('judger.companion.templateMissing', 'Template file does not exist: {0}', templateLocation));
        }
    }

    const displayTarget = getProblemDisplayTarget(
        getVjudgeOpenInBrowser() && !usesIntegratedTests(problem),
        getProblemSourceForUrl(
            problem.url,
            getOjMapping(),
            originalOj.problemSource ?? getDefaultProblemSource(),
        ),
        problem.url,
        vjudgeUrlToOpen,
    );
    problem.browserProblemUrl = displayTarget ? (displayTarget.source === 'vjudge' ? appendVjudgeUrlSuffix(displayTarget.url, getVjudgeUrlSuffix()) : displayTarget.url) : undefined;
    // Add fields absent in competitive companion.
    problem.srcPath = srcPath;
    const protectSamples = usesIntegratedTests(problem);
    problem.tests = problem.tests.map((testcase, index) => ({
        ...testcase,
        // Pass in index to avoid generating duplicate id
        id: randomId(index),
        ...(protectSamples ? { origin: 'sample' as const, sampleIndex: index } : {}),
    }));
    problem = preserveIntegratedTests(problem, getProblem(srcPath) ?? (previousSourcePath ? getProblem(previousSourcePath) : null));

    const initializeSource = replaceSource || !existsSync(srcPath);
    if (initializeSource) {
        let sourceContents = cppTemplate ?? '';

        if (defaultLanguage) {
            const templateLocation = getDefaultLanguageTemplateFileLocation();
            if (cppTemplate === null && templateLocation !== null) {
                const templateExists = existsSync(templateLocation);
                if (!templateExists) {
                    if (silent) { throw new Error(localize('judger.companion.templateMissing', 'Template file does not exist: {0}', templateLocation)); }
                    vscode.window.showErrorMessage(
                        localize(
                            'judger.companion.templateMissing',
                            'Template file does not exist: {0}',
                            templateLocation,
                        ),
                    );
                } else {
                    let templateContents =
                        readFileSync(templateLocation).toString();

                    if (extn === 'java') {
                        const className = path.basename(
                            srcPath,
                            '.java',
                        );
                        templateContents = templateContents.replace(
                            'CLASS_NAME',
                            className,
                        );
                    }
                    if (doTemplateFileVariableReplacement()) {
                        const now = new Date();
                        const pad2 = (value: number) =>
                            value.toString().padStart(2, '0');
                        const date = `${now.getFullYear()}-${pad2(
                            now.getMonth() + 1,
                        )}-${pad2(now.getDate())}`;
                        const time = `${pad2(now.getHours())}:${pad2(
                            now.getMinutes(),
                        )}:${pad2(now.getSeconds())}`;
                        const templateVariables: Record<string, unknown> = {
                            ...problem,
                            date,
                            time,
                        };

                        templateContents = renderProblemTemplate(templateContents, templateVariables);
                    }
                    sourceContents = templateContents;
                }
            }
        }
        initializeProblemSourceFile(srcPath, sourceContents, replaceSource);
    }

    saveProblem(srcPath, problem);
    const doc = await vscode.workspace.openTextDocument(srcPath);

    const editor = await vscode.window.showTextDocument(doc, {
        viewColumn: vscode.ViewColumn.One,
        preview: false,
    });

    // Move the cursor to the template placeholder and remove it. Both the legacy
    // $CURSOR_PLACEHOLDER token and the standard snippet final tabstop ($0/${0})
    // are supported. Only interpret $0 when the source was initialized from the
    // template; an existing solution may legitimately contain "$0".
    const text = doc.getText();
    const cursor = findTemplateCursorPlaceholder(text, initializeSource);
    if (cursor) {
        const start = doc.positionAt(cursor.index);
        await editor.edit((editBuilder) => {
            for (const range of cursor.ranges) {
                editBuilder.delete(new vscode.Range(doc.positionAt(range.index), doc.positionAt(range.index + range.length)));
            }
        });
        // Set selection and reveal AFTER the edit so it isn't reset
        editor.selection = new vscode.Selection(start, start);
        editor.revealRange(
            new vscode.Range(start, start),
            vscode.TextEditorRevealType.InCenter,
        );
    }

    if (displayTarget) {
        await openProblemBrowser(problem, displayTarget);
    }

    getJudgeViewProvider().extensionToJudgeViewMessage({
        command: 'new-problem',
        problem,
    });
    void vscode.commands.executeCommand(
        'shortestpath.oj.showProblemForCph',
        problem.url,
    );
    return { created: true, sourcePath: srcPath };
};

function getPreferredSourcePath(
    workspaceFolder: string,
    preferredSourcePath: string | undefined,
): string | undefined {
    if (!preferredSourcePath) {
        return undefined;
    }
    const sourcePath = path.resolve(preferredSourcePath);
    const relativePath = path.relative(workspaceFolder, sourcePath);
    if (
        !relativePath ||
        relativePath.startsWith('..') ||
        path.isAbsolute(relativePath)
    ) {
        return undefined;
    }

    // The OJ integration sends the previous source path so an existing CPH
    // problem can be updated in place. If that file was moved, the path is stale
    // and must not be reused; otherwise a re-import recreates/updates the old
    // problem instead of following the file to its new location.
    return existsSync(sourcePath) ? sourcePath : undefined;
}
