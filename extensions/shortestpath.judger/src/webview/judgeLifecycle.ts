import config from '../config';
import path from 'path';
import type { Problem } from '../types';

/** A draft is created only for its active source once a testcase has data. */
export const shouldPersistLocalDraft = (problem: Problem, activeSource: string | undefined, exists: boolean): boolean =>
	problem.srcPath === activeSource && !exists && problem.tests.some(test => !!(test.input || test.output || test.inputPath || test.outputPath));

export interface JudgeDocument {
	fileName: string;
	uri: { scheme: string };
}

const isSupportedLocalSource = (
	document: JudgeDocument | undefined,
): document is JudgeDocument => {
	if (document?.uri.scheme !== 'file') {
		return false;
	}
	const extension = path.extname(document.fileName).slice(1).toLowerCase();
	return config.supportedExtensions.includes(extension);
};

/**
 * Retained for compatibility with existing lifecycle consumers. Judge state
 * is no longer cleared solely because a non-source document has focus.
 */
export const shouldClearJudgeForActiveDocument = (
	document: JudgeDocument | undefined,
): boolean => !isSupportedLocalSource(document);

/**
 * Returns the source path that should refresh the Judge view, if any.
 * Non-source tabs and repeated activation of the current source are ignored.
 */
export const getRefreshSourcePath = (
	document: JudgeDocument | undefined,
	currentProblemPath: string | undefined,
	lastActiveSourcePath: string | undefined,
): string | undefined => {
	if (!isSupportedLocalSource(document)) {
		return undefined;
	}
	if (
		document.fileName === currentProblemPath ||
		document.fileName === lastActiveSourcePath
	) {
		return undefined;
	}
	return document.fileName;
};

/**
 * A recreated view retains the last source problem while a non-source tab
 * (terminal, Output, integrated browser) is active.
 */
export const getInitialJudgeProblem = <
	TDocument extends JudgeDocument,
	TProblem,
>(
	document: TDocument | undefined,
	currentProblem: TProblem | undefined,
	getProblemForDocument: (
		document: TDocument | undefined,
	) => TProblem | undefined,
): TProblem | undefined =>
	isSupportedLocalSource(document)
		? getProblemForDocument(document)
		: currentProblem;

export interface LatestTaskScheduler {
	schedule: (task: () => void) => void;
	dispose: () => void;
}

/** Keeps only the last pending task, which avoids acting on transient tabs. */
export const createLatestTaskScheduler = <THandle>(
	scheduleTask: (task: () => void) => THandle,
	cancelTask: (handle: THandle) => void,
): LatestTaskScheduler => {
	let pendingTask: THandle | undefined;

	return {
		schedule: (task) => {
			if (pendingTask !== undefined) {
				cancelTask(pendingTask);
			}
			pendingTask = scheduleTask(() => {
				pendingTask = undefined;
				task();
			});
		},
		dispose: () => {
			if (pendingTask !== undefined) {
				cancelTask(pendingTask);
				pendingTask = undefined;
			}
		},
	};
};
