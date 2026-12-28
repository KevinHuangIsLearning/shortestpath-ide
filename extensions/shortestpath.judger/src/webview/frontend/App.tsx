import { dismissProblemDropHint, dropHintProblemKey } from './dropHint';
import { connectJudgeMessages } from '../../webviewBootstrap';
import type { FreopenTarget } from '../../freopen';
import { createOjTimerRequests, elapsedOjTime, elapsedProblemTime, isShortestPathProblem } from '../../problemTimer';
import { expansionById, sameTestcase } from '../../testcasePresentation';
import { withoutClearedProblemFields } from '../../problemValidation';
import { droppedPaths, droppedContents, claimTestcaseDrag } from './testcaseDrop';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
	Problem,
	WebviewToVSEvent,
	TestCase,
	Case,
	VSToWebViewMessage,
	ResultCommand,
	RunResult,
	RunningCommand,
	CheckingCommand,
	StressFailureCommand,
	StressFinishedCommand,
	StressProgressCommand,
	StressSessionState,
	StressStateCommand,
	StressStatusCommand,
	StressFileSelectedCommand,
	WebViewpersistenceState,
} from '../../types';
import CaseView from './CaseView';
import { CaseDrag } from './TestCaseCard';
import { ImportCases } from './ImportCases';
import { CatCompanion } from './CatCompanion';
import ProblemHeader from './components/ProblemHeader';
import TestcaseToolbar from './components/TestcaseToolbar';
import SampleJudgeToolbar from './components/SampleJudgeToolbar';
import TaskStatusBar from './components/TaskStatusBar';
import JudgeActionBar from './components/JudgeActionBar';
import AuxMenu from './components/AuxMenu';
import CaseActionsMenu, { MenuAnchor } from './components/CaseActionsMenu';
import StressDialog from './components/StressDialog';
import ProblemSettings from './components/ProblemSettings';
import JudgeInfoPage from './components/JudgeInfoPage';
import {
	activeTask,
	filterCounts,
	initialFilter,
	matchesFilter,
	StatusFilter,
	summarize,
	TaskKind,
} from './selectors';

let storedLogs = '';
let notificationTimeout: NodeJS.Timeout | undefined = undefined;

const originalConsole = { ...window.console };
function customLogger(
	originalMethod: (...args: any[]) => void,
	...args: any[]
) {
	originalMethod(...args);

	storedLogs += new Date().toISOString() + ' ';
	storedLogs +=
		args
			.map((arg) => (typeof arg === 'object' ? JSON.stringify(arg) : arg))
			.join(' ') + '\n';
}

type JudgeApi = {
	postMessage: (message: WebviewToVSEvent) => void;
	getState: () => WebViewpersistenceState | undefined;
	setState: (state: WebViewpersistenceState) => void;
};

type JudgeConfig = {
	embeddedSourcePath?: string;
	sampleExplanations?: string[];
	judgePreferences: { expandBehavior: string; hiddenStatuses: string[]; clearBeforeLoad: boolean };
	generatedJsonUri: string;
	remoteMessage: string | null;
	remoteServerAddress: string;
	showLiveUserCount: boolean;
	translations: Record<string, string>;
	locale: string;
	pythonCommand: string;
};
interface CustomWindow extends Window, JudgeConfig {
	console: Console;
	vscodeApi: JudgeApi;
	mountEmbeddedJudger?: (container: HTMLElement, config: JudgeConfig, explanations: string[], postMessage: JudgeApi['postMessage']) => {
		dispose(): void;
		receive(message: object): void;
		setExplanations(explanations: string[]): void;
	};
}
declare const vscodeApi: JudgeApi;
declare const window: CustomWindow;

const t = (key: string): string => {
	return window.translations[key] || key;
};


const projectUrl =
	'https://github.com/KevinHuangIsLearning/shortestpath-ide';
const getUserGuidePath = () => (window.locale || 'en').toLowerCase().startsWith('zh')
	? 'docs/user-guide_cn.md'
	: 'docs/user-guide.md';

function getLiveUserCount(): Promise<number> {
	console.log('Fetching live user count');
	return fetch(window.remoteServerAddress)
		.then((res) => res.text())
		.then((text) => {
			const userCount = Number(text);
			if (isNaN(userCount)) {
				console.error('Invalid live user count', text);
				return 0;
			} else {
				return userCount;
			}
		})
		.catch((err) => {
			console.error('Failed to fetch live users', err);
			return 0;
		});
}

function stressRoleName(role?: StressStatusCommand['role']): string {
	return role === 'generator'
		? t('stressGenerator')
		: role === 'std'
			? t('stressStd')
			: t('stressTarget');
}

function stressStatusMessage(
	phase: StressStatusCommand['phase'],
	role?: StressStatusCommand['role'],
	iteration?: number,
	total?: number,
): string {
	return phase === 'compiling'
		? `${t('stressCompiling')} ${stressRoleName(role)}...`
		: `${t('stressRunning')} ${stressRoleName(role)} ${iteration || 0}${total ? ` / ${total}` : ''}`;
}

/** Text shown after a recreated webview asks for the latest run snapshot. */
function restoredStressMessage(state: StressSessionState): string {
	if (state.finished) {
		return (
			state.finished.message ||
			(state.finished.state === 'passed'
				? `${t('stressPassed')} ${state.finished.iteration}`
				: state.finished.state === 'found'
					? t('stressFound')
					: state.finished.state === 'stopped'
						? t('stressStopped')
						: t('stressFailed'))
		);
	}
	if (state.status) {
		return stressStatusMessage(
			state.status.phase,
			state.status.role,
			state.status.iteration,
			state.status.total,
		);
	}
	return t('stressStarting');
}

function renderFreopenTemplate(template: string, render: (placeholder: string) => JSX.Element): JSX.Element {
	return <>{template.split(/\{(in|out)\}/).map((part, index) => index % 2 === 0
		? <React.Fragment key={index}>{part}</React.Fragment>
		: render(part))}</>;
}

function renderFreopenNotice(targets: FreopenTarget[]): JSX.Element {
	const read = targets.find(target => target.stream === 'stdin');
	const write = targets.find(target => target.stream === 'stdout');
	const others = targets.filter(target => target !== read && target !== write);
	const code = (target: FreopenTarget | undefined) => <code>{target?.fileName ?? t('freopenDynamicFilename')}</code>;
	const sentence = read && write
		? renderFreopenTemplate(t('freopenReadWrite'), placeholder => code(placeholder === 'in' ? read : write))
		: read
			? renderFreopenTemplate(t('freopenReadFrom'), () => code(read))
			: write
				? renderFreopenTemplate(t('freopenReadResult'), () => code(write))
				: null;
	return <>
		{t('freopenDetected')}
		{sentence}
		{others.map((target, index) => <div key={index}>
			{t(target.stream === 'stdin' ? 'freopenInputFile' : target.stream === 'stdout' ? 'freopenOutputFile' : 'freopenUnknownStream')}: <code>{target.fileName ?? t('freopenDynamicFilename')}</code>
		</div>)}
	</>;
}

// Clock ticks belong to the header. Embedded sample views have no header.
function TimedProblemHeader({ problem, ...props }: { problem: Problem } & Omit<React.ComponentProps<typeof ProblemHeader>, 'timeSpentMs' | 'accepted' | 'canMarkAccepted'>) {
	const [timerNow, setTimerNow] = useState(Date.now());
	const [ojTimer, setOjTimer] = useState<import('../../types').OjTimer>();
	const usesOjTimer = isShortestPathProblem(problem.url);
	useEffect(() => {
		setOjTimer(undefined);
		if (!usesOjTimer) { return; }
		let disposed = false;
		const requests = createOjTimerRequests(problem.srcPath, problem.url, setOjTimer);
		const receive = (event: MessageEvent<VSToWebViewMessage>) => {
			if (!disposed && event.data.command === 'oj-timer') { requests.apply(event.data); }
		};
		window.addEventListener('message', receive);
		const request = () => vscodeApi.postMessage({ command: 'get-oj-timer', srcPath: problem.srcPath, url: problem.url, requestId: requests.next() });
		request();
		const interval = setInterval(request, 2000);
		return () => { disposed = true; clearInterval(interval); window.removeEventListener('message', receive); };
	}, [problem.srcPath, problem.url, usesOjTimer]);
	useEffect(() => {
		setTimerNow(Date.now());
		if (usesOjTimer ? ojTimer?.accepted || ojTimer && !ojTimer.running : problem.timeAcceptedAtUnixMs !== undefined || problem.timePartialAcceptedAtUnixMs !== undefined) { return; }
		const timer = setInterval(() => {
			setTimerNow(Date.now());
		}, 1000);
		return () => clearInterval(timer);
	}, [problem.srcPath, problem.timeAcceptedAtUnixMs, problem.timePartialAcceptedAtUnixMs, usesOjTimer, ojTimer?.accepted, ojTimer?.running]);
	return <ProblemHeader {...props}
		timeSpentMs={usesOjTimer ? elapsedOjTime(ojTimer, timerNow) : elapsedProblemTime(problem, timerNow)}
		accepted={usesOjTimer ? ojTimer?.accepted === true : problem.timeAcceptedAtUnixMs !== undefined}
		canMarkAccepted={!usesOjTimer}
	/>;
}

type CaseProps = React.ComponentProps<typeof CaseView>;
type CaseActions = Pick<CaseProps, 'notify' | 'copyText' | 'rerun' | 'updateCase' | 'more' | 'openFile' | 'compare' | 'drag' | 'stop'>;

// Bind row-specific callbacks inside the memoized row. Otherwise each result
// recreates every callback and redraws the entire list.
const CaseRow = React.memo(function CaseRow({ bindActions, position, ...props }: Omit<CaseProps, keyof CaseActions> & {
	position: number;
	bindActions: (value: Case, position: number) => CaseActions;
}) {
	return <CaseView {...props} {...bindActions(props.case, position)} />;
});

function Judge(props: {
	freopenTargets: FreopenTarget[];
	problem: Problem;
	updateProblem: React.Dispatch<React.SetStateAction<Problem | undefined>>;
	cases: Case[];
	updateCases: React.Dispatch<React.SetStateAction<Case[]>>;
	onlineJudgeEnv: boolean;
	setOnlineJudgeEnv: (value: boolean) => void;
}) {
	const problem = props.problem;
	const cases = props.cases;
	const [sampleExplanations, setSampleExplanations] = useState(window.sampleExplanations ?? []);
	useEffect(() => {
		const receive = (event: Event) => setSampleExplanations((event as CustomEvent<string[]>).detail);
		window.addEventListener('judger-explanations', receive);
		return () => window.removeEventListener('judger-explanations', receive);
	}, []);
	const updateProblem = props.updateProblem;
	const updateCases = props.updateCases;
	const onlineJudgeEnv = props.onlineJudgeEnv;
	const setOnlineJudgeEnv = props.setOnlineJudgeEnv;

	// Row commands read the latest committed problem when invoked. Editing a
	// different row should not replace every command in the list.
	const problemRef = useRef(problem);
	useLayoutEffect(() => {
		problemRef.current = problem;
	}, [problem]);

	const [focusLast, setFocusLast] = useState<boolean>(false);
	const [forceRunning, setForceRunning] = useState<number | false>(false);
	const [forceChecking, setForceChecking] = useState<number | false>(false);
	// Running cases stop counting when their result arrives. Checking lasts
	// until the host finishes the batch.
	const [runningIds, setRunningIds] = useState<Set<number>>(() => new Set());
	const [checking, setChecking] = useState(false);
	const [compiling, setCompiling] = useState<boolean>(false);
	const [notification, setNotification] = useState<string | null>(null);
	const [waitingForSubmit, setWaitingForSubmit] = useState<boolean>(false);
	const [showCfBrowserHint, setShowCfBrowserHint] = useState<boolean>(false);
	const submitBrowserHintTimeout = React.useRef<ReturnType<
		typeof setTimeout
	> | null>(null);
	const [infoPageVisible, setInfoPageVisible] = useState<boolean>(false);
	const [settingsPageVisible, setSettingsPageVisible] =
		useState<boolean>(false);
	const [auxOpen, setAuxOpen] = useState<boolean>(false);
	// Which card's "⋯" menu is open, and where its button sits. The menu is drawn
	// at the panel root, in viewport coordinates, so the scrolling testcase list
	// cannot clip it.
	const [caseMenu, setCaseMenu] = useState<{
		id: number;
		anchor: MenuAnchor;
	} | null>(null);
	// Reordering. `dragId` is the row under the pointer, `dropSlot` the gap it
	// would land in, and `dragGeometry` the slots the pointer is measured
	// against — captured once, at dragstart, because the rows move under it.
	const [dragId, setDragId] = useState<number | null>(null);
	const [dropSlot, setDropSlot] = useState<number | null>(null);
	const resultsRef = useRef<HTMLDivElement>(null);
	const dragGeometry = useRef<
		{ id: number; top: number; bottom: number }[] | null
	>(null);
	// Where each row was on screen just before the last reorder step. Captured
	// then rather than measured afterwards, because afterwards the rows have
	// already moved and the old animation has already been replaced.
	const dragVisualTops = useRef<Map<number, number>>(new Map());

	/*
	 * Reordering slides rather than snaps. Flex `order` is an integer, so the
	 * browser cannot tween the rows itself and they would jump between slots;
	 * this is the usual FLIP — note where each row was, note where it landed,
	 * push it back and let it travel.
	 *
	 * Runs on the steps that can move a row and nothing else, so typing in a
	 * textarea never pays for it.
	 */
	useLayoutEffect(() => {
		const container = resultsRef.current;
		if (!container || dragId === null) {
			return;
		}
		const style = getComputedStyle(container);
		const motion = parseFloat(style.getPropertyValue('--judger-motion'));
		// 0ms is meaningful — that is how the panel honours reduced motion — so
		// it is a missing token, not a zero, that falls back.
		const duration = Number.isNaN(motion) ? 120 : motion;
		const easing = style.getPropertyValue('--judger-ease').trim() || 'ease';
		const rows = Array.from(
			container.querySelectorAll<HTMLElement>('[data-case-id]'),
		);
		for (const row of rows) {
			// The previous step may still be in flight; its transform would be
			// read as part of the new position.
			for (const animation of row.getAnimations()) {
				animation.cancel();
			}
			const before = dragVisualTops.current.get(Number(row.dataset.caseId));
			const top = row.getBoundingClientRect().top;
			if (before === undefined || before === top) {
				continue;
			}
			row.animate(
				[
					{ transform: `translateY(${before - top}px)` },
					{ transform: 'none' },
				],
				{ duration, easing },
			);
		}
	}, [dragId, dropSlot]);

	// Session-only view filter. It starts from the global `hiddenStatuses`
	// preference but never writes back to it.
	const [filter, setFilter] = useState<StatusFilter>(() =>
		initialFilter(window.judgePreferences?.hiddenStatuses),
	);
	const [generatedJson, setGeneratedJson] = useState<any | null>(null);
	const [liveUserCount, setLiveUserCount] = useState<number>(0);
	const [extLogs, setExtLogs] = useState<string>('');
	const [stressGeneratorPath, setStressGeneratorPath] = useState(
		problem.stressGeneratorPath ?? '',
	);
	const [stressStdPath, setStressStdPath] = useState(
		problem.stressStdPath ?? '',
	);
	const [stressIterations, setStressIterations] = useState(1000);
	const [stressRunning, setStressRunning] = useState(false);
	const [stressProgress, setStressProgress] = useState({
		iteration: 0,
		total: 1000,
	});
	const [stressMessage, setStressMessage] = useState<string | null>(null);
	// The antivirus hint appears on its own once anything times out. It has to
	// be dismissable, or a single TLE leaves it on screen for the rest of the
	// session; it comes back for the next problem.
	const [avHintDismissed, setAvHintDismissed] = useState(false);
	const [pendingStressFailure, setPendingStressFailure] =
		useState<StressFailureCommand | null>(null);
	const [stressDialogVisible, setStressDialogVisible] = useState(false);
	const stressRunIdRef = React.useRef<number | null>(null);
	const [deleteProblemArmed, setDeleteProblemArmed] =
		useState<boolean>(false);
	const deleteProblemArmedTimer = React.useRef<ReturnType<
		typeof setTimeout
	> | null>(null);
	const [submitShortestPathArmed, setSubmitShortestPathArmed] =
		useState<boolean>(false);
	const submitShortestPathArmedTimer = React.useRef<ReturnType<
		typeof setTimeout
	> | null>(null);
	const checkerInputRef = React.useRef<HTMLInputElement>(null);

	const ordinaryPassed = cases.filter(
		(testCase) => !testCase.testcase.disabled && testCase.result?.pass === true,
	).length;

	useEffect(() => {
		if (stressRunIdRef.current !== null) {
			sendMessageToVSCode({
				command: 'stress-stop',
				runId: stressRunIdRef.current,
			});
			stressRunIdRef.current = null;
		}
		setDeleteProblemArmed(false);
		if (deleteProblemArmedTimer.current) {
			clearTimeout(deleteProblemArmedTimer.current);
			deleteProblemArmedTimer.current = null;
		}
		setSubmitShortestPathArmed(false);
		setStressRunning(false);
		setStressMessage(null);
		setPendingStressFailure(null);
		setStressDialogVisible(false);
		// Auxiliary surfaces must not survive a problem switch: the settings
		// draft would otherwise apply to the wrong problem.
		setSettingsPageVisible(false);
		setAuxOpen(false);
		setCaseMenu(null);
		setDragId(null);
		setDropSlot(null);
		dragGeometry.current = null;
		setAvHintDismissed(false);
		setRunningIds(new Set());
		setChecking(false);
		if (submitShortestPathArmedTimer.current) {
			clearTimeout(submitShortestPathArmedTimer.current);
			submitShortestPathArmedTimer.current = null;
		}
	}, [problem.srcPath]);

	// The cached paths can also change outside this panel (another window, or a
	// problem move that rebases them); keep the dialog in sync.
	useEffect(() => {
		setStressGeneratorPath(problem.stressGeneratorPath ?? '');
		setStressStdPath(problem.stressStdPath ?? '');
	}, [problem.stressGeneratorPath, problem.stressStdPath]);

	useEffect(() => {
		return () => {
			if (submitBrowserHintTimeout.current) {
				clearTimeout(submitBrowserHintTimeout.current);
			}
			if (submitShortestPathArmedTimer.current) {
				clearTimeout(submitShortestPathArmedTimer.current);
			}
			if (deleteProblemArmedTimer.current) {
				clearTimeout(deleteProblemArmedTimer.current);
			}
		};
	}, []);

	useEffect(() => {
		if (!showCfBrowserHint) {
			return;
		}

		const timeout = window.setTimeout(
			() => setShowCfBrowserHint(false),
			10000,
		);
		return () => window.clearTimeout(timeout);
	}, [showCfBrowserHint]);

	useEffect(() => {
		if (window.embeddedSourcePath || !window.showLiveUserCount) { return; }
		const updateLiveUserCount = (): void => {
			getLiveUserCount().then((count) => setLiveUserCount(count));
		};
		updateLiveUserCount();
		const interval = setInterval(updateLiveUserCount, 30000);
		return () => clearInterval(interval);
	}, []);

	useEffect(() => {
		// The embedded toolbar has no About page. Standalone views keep the
		// metadata after the first visit so reopening About is immediate.
		if (!infoPageVisible || generatedJson !== null) { return; }
		fetch(window.generatedJsonUri)
			.then((res) => res.json())
			.then((data) => setGeneratedJson(data))
			.catch((err) =>
				console.error('Failed to fetch generated JSON', err),
			);
	}, [infoPageVisible, generatedJson]);

	const [webviewState, setWebviewState] = useState<WebViewpersistenceState>(
		() => {
			const vscodeState = vscodeApi.getState();
			const currentLoads = (vscodeState?.totalLoads || 0) + 1;
			const ret = {
				dialogCloseDate: vscodeState?.dialogCloseDate || Date.now(),
				feedbackDialogCloseDate:
					vscodeState?.feedbackDialogCloseDate || Date.now(),
				hasSeenFeedbackTooltip:
					vscodeState?.hasSeenFeedbackTooltip || false,
				catCompanionEnabled: vscodeState?.catCompanionEnabled || false,
				totalLoads: currentLoads,
				testcaseDropHintDismissedFor: vscodeState?.testcaseDropHintDismissedFor ?? [],
				hasSeenCompanionTooltip:
					vscodeState?.hasSeenCompanionTooltip || false,
				rateDialogCloseDate:
					vscodeState?.rateDialogCloseDate || Date.now(),
			};
			vscodeApi.setState(ret);
			console.log('Restored to state:', ret);
			return ret;
		},
	);

	const [importPageVisible, setImportPageVisible] = useState(false);
	useEffect(() => {
		const onImportMessage = (event: MessageEvent<VSToWebViewMessage>) => {
			const data = event.data;
			if (data.command === 'show-json-import' && data.srcPath === problem.srcPath) {
				setImportPageVisible(true);
			}
		};
		window.addEventListener('message', onImportMessage);
		return () => window.removeEventListener('message', onImportMessage);
	}, [problem.srcPath]);
	useEffect(() => {
		if (window.embeddedSourcePath) { return; }
		document.body.classList.toggle(
			'no-scroll',
			infoPageVisible ||
			settingsPageVisible ||
			stressDialogVisible ||
			importPageVisible,
		);
	}, [
		infoPageVisible,
		settingsPageVisible,
		stressDialogVisible,
		importPageVisible,
	]);
	const [editableStateText, setEditableStateText] = useState(
		() => JSON.stringify(webviewState, null, 2),
	);
	const [showCompanionTooltip, setShowCompanionTooltip] = useState(
		(webviewState.totalLoads || 0) >= 10 &&
		!webviewState.hasSeenCompanionTooltip &&
		!webviewState.catCompanionEnabled,
	);

	const updateWebviewState = (newState: WebViewpersistenceState) => {
		setWebviewState(newState);
		vscodeApi.setState(newState);
	};

	// Update problem if cases change. The only place where `updateProblem` is
	// allowed to ensure sync.
	useEffect(() => {
		updateProblem(current => {
			// Results alone don't change the saved input, output or case order.
			if (!current || current.srcPath !== problem.srcPath ||
				(current.tests.length === cases.length && cases.every((value, i) => value.testcase === current.tests[i]))) {
				return current;
			}
			return { ...current, tests: cases.map(value => value.testcase) };
		});
	}, [cases]);

	const sendMessageToVSCode = (message: WebviewToVSEvent) => {
		vscodeApi.postMessage(message);
	};

	useEffect(() => {
		const handleContextMenu = (e: MouseEvent) => {
			const target = e.target as HTMLElement;
			if (target) {
				const tagName = target.tagName;
				if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
					return;
				}
				if (
					typeof target.closest === 'function' &&
					target.closest('.chevron-btn')
				) {
					return;
				}
			}
			e.preventDefault();
		};

		const target = window.embeddedSourcePath ? document.getElementById('oj-judger-app') : document;
		target?.addEventListener('contextmenu', handleContextMenu as EventListener);
		return () => {
			target?.removeEventListener('contextmenu', handleContextMenu as EventListener);
		};
	}, []);

	useEffect(() => {
		const fn = (event: any) => {
			const data: VSToWebViewMessage = event.data;
			switch (data.command) {
				case 'remote-message': {
					window.remoteMessage = data.message;
					break;
				}

				case 'running': {
					handleRunning(data);
					setRunningIds((previous) =>
						previous.has(data.id) ? previous : new Set(previous).add(data.id),
					);
					break;
				}
				case 'checking': {
					handleChecking(data);
					setChecking(true);
					break;
				}
				case 'not-running': {
					setRunningIds(new Set());
					setChecking(false);
					break;
				}
				case 'stress-file-selected': {
					const selected = data as StressFileSelectedCommand;
					const field =
						selected.role === 'std'
							? 'stressStdPath'
							: 'stressGeneratorPath';
					if (selected.role === 'std') {
						setStressStdPath(selected.path);
					} else {
						setStressGeneratorPath(selected.path);
					}
					// Cache the choice in the problem record so switching
					// problems or restarting keeps the same generator/std.
					updateProblem((previous) =>
						previous === undefined
							? previous
							: { ...previous, [field]: selected.path },
					);
					break;
				}
				case 'stress-status': {
					const status = data as StressStatusCommand;
					if (status.runId !== stressRunIdRef.current) {
						break;
					}
					setStressMessage(
						stressStatusMessage(
							status.phase,
							status.role,
							status.iteration,
							status.total,
						),
					);
					break;
				}
				case 'stress-progress': {
					const progress = data as StressProgressCommand;
					if (progress.runId !== stressRunIdRef.current) {
						break;
					}
					setStressProgress({
						iteration: progress.iteration,
						total: progress.total,
					});
					break;
				}
				case 'stress-state': {
					const restored = data as StressStateCommand;
					if (restored.srcPath !== problem.srcPath || !restored.state) {
						break;
					}
					const state = restored.state;
					stressRunIdRef.current = state.runId;
					setStressIterations(state.iterations);
					setStressRunning(state.running);
					setStressProgress(state.progress);
					setPendingStressFailure(
						state.failure
							? {
								...state.failure,
								command: 'stress-failure',
								runId: state.runId,
							}
							: null,
					);
					setStressMessage(restoredStressMessage(state));
					break;
				}
				case 'stress-failure': {
					const failure = data as StressFailureCommand;
					if (failure.runId !== stressRunIdRef.current) {
						break;
					}
					setStressRunning(false);
					setPendingStressFailure(failure);
					setStressMessage(t('stressFound'));
					break;
				}
				case 'stress-finished': {
					const finished = data as StressFinishedCommand;
					if (finished.runId !== stressRunIdRef.current) {
						break;
					}
					setStressRunning(false);
					stressRunIdRef.current = null;
					setStressMessage(
						finished.message ||
						(finished.state === 'passed'
							? `${t('stressPassed')} ${finished.iteration}`
							: finished.state === 'found'
								? t('stressFound')
								: finished.state === 'stopped'
									? t('stressStopped')
									: t('stressFailed')),
					);
					break;
				}
				case 'compiling-start': {
					setCompiling(true);
					break;
				}
				case 'compiling-stop': {
					setCompiling(false);
					break;
				}
				case 'submit-finished': {
					setWaitingForSubmit(false);
					if (problemRef.current.url.includes('codeforces.com')) {
						if (submitBrowserHintTimeout.current) {
							clearTimeout(submitBrowserHintTimeout.current);
						}
						setShowCfBrowserHint(true);
						submitBrowserHintTimeout.current = setTimeout(() => {
							setShowCfBrowserHint(false);
							submitBrowserHintTimeout.current = null;
						}, 10000);
					}
					break;
				}
				case 'waiting-for-submit': {
					setWaitingForSubmit(true);
					if (submitBrowserHintTimeout.current) {
						clearTimeout(submitBrowserHintTimeout.current);
						submitBrowserHintTimeout.current = null;
					}
					setShowCfBrowserHint(false);
					break;
				}
				case 'ext-logs': {
					setExtLogs(data.logs);
					break;
				}
			}
		};
		window.addEventListener('message', fn);
		// A recreated webview starts with empty React state; the extension host
		// still owns the running stress test, so ask for the latest snapshot.
		sendMessageToVSCode({ command: 'get-stress-state', srcPath: problem.srcPath });
		return () => {
			window.removeEventListener('message', fn);
		};
	}, []);

	const handleRunning = (data: RunningCommand) => {
		setForceRunning(data.id);
		updateCases((prevCases) => {
			const idx = prevCases.findIndex((c) => c.id === data.id);
			if (idx === -1 || prevCases[idx].result === null) return prevCases;
			const newCases = prevCases.slice();
			newCases[idx] = {
				...newCases[idx],
				result: null,
			};
			return newCases;
		});
	};

	const handleChecking = (data: CheckingCommand) => {
		setForceChecking(data.id);
		updateCases((prevCases) => {
			const idx = prevCases.findIndex((c) => c.id === data.id);
			if (idx === -1 || prevCases[idx].result === null) return prevCases;
			const newCases = prevCases.slice();
			newCases[idx] = {
				...newCases[idx],
				result: null,
			};
			return newCases;
		});
	};

	const refreshOnlineJudge = () => {
		let sendEnv = 'false';
		if (onlineJudgeEnv) sendEnv = 'true';
		sendMessageToVSCode({
			command: 'online-judge-env',
			value: sendEnv,
		});
	};

	const rerun = (id: number, input: string, output: string) => {
		refreshOnlineJudge();
		const problem = problemRef.current;
		const idx = problem.tests.findIndex((testCase) => testCase.id === id);

		if (idx === -1) {
			console.log('No id in problem tests', problem, id);
			return;
		}

		problem.tests[idx].input = input;
		problem.tests[idx].output = output;

		sendMessageToVSCode({
			command: 'run-single-and-save',
			problem,
			id,
		});
	};

	// Create a new Case
	const newCase = () => {
		const id = Date.now();
		const testCase: TestCase = {
			id,
			input: '',
			output: '',
		};
		updateCases([
			...cases,
			{
				id,
				result: null,
				testcase: testCase,
			},
		]);
		// A filter must never make the new testcase invisible.
		setFilter('all');
		setFocusLast(true);
	};

	// Stop running executions.
	const stop = () => {
		notify(t('stoppedProcesses'));
		sendMessageToVSCode({
			command: 'kill-running',
			problem,
		});
	};

	// Deletes the .prob file and closes webview
	const deleteTcs = () => {
		if (!deleteProblemArmed) {
			setDeleteProblemArmed(true);
			if (deleteProblemArmedTimer.current) {
				clearTimeout(deleteProblemArmedTimer.current);
			}
			deleteProblemArmedTimer.current = setTimeout(() => {
				setDeleteProblemArmed(false);
				deleteProblemArmedTimer.current = null;
			}, 3000);
			return;
		}
		if (deleteProblemArmedTimer.current) {
			clearTimeout(deleteProblemArmedTimer.current);
			deleteProblemArmedTimer.current = null;
		}
		sendMessageToVSCode({
			command: 'delete-tcs',
			problem,
		});
	};

	const runAll = () => {
		refreshOnlineJudge();
		sendMessageToVSCode({ command: 'run-all-and-save', problem });
	};

	const pickStressFile = (role: 'generator' | 'std') => {
		sendMessageToVSCode({
			command: 'pick-stress-file',
			role,
		});
	};

	const handleTestcaseDrop = async (event: React.DragEvent<HTMLDivElement>) => {
		// Leave text dragged into editors alone; imports must contain files or resource paths.
		const paths = droppedPaths(event.dataTransfer);
		if (!paths.length && !event.dataTransfer.files.length) { return; }
		event.preventDefault();
		event.stopPropagation();
		const srcPath = problem.srcPath;
		try {
			if (paths.length) { sendMessageToVSCode({ command: 'drop-testcases', srcPath, paths }); }
			else {
				const payload = await droppedContents(event.dataTransfer);
				if (payload.files.length) { sendMessageToVSCode({ command: 'drop-testcases', srcPath, ...payload }); }
				else { notify(t('dropReadFailed')); }
			}
		} catch (error) { notify(t(error instanceof Error && error.message === 'dropTooLarge' ? 'dropTooLarge' : 'dropReadFailed')); }
	};

	const copyStressInstructions = () => {
		const instructions = [
			t('generatorInputFormat'),
			t('generatorOutputFormat'),
			t('stdInputFormat'),
			t('stdOutputFormat'),
			t('targetInputFormat'),
			t('generatorExampleTitle'),
			t('generatorExample'),
		].join('\n');
		sendMessageToVSCode({ command: 'copy-text', text: instructions });
		notify(t('copiedToClipboard'));
	};

	const viewGeneratorExample = () => {
		sendMessageToVSCode({
			command: 'open-stress-example',
			language: 'cpp',
			content: t('generatorExample'),
		});
	};

	const startStress = () => {
		refreshOnlineJudge();
		const runId = Date.now();
		stressRunIdRef.current = runId;
		setStressRunning(true);
		setPendingStressFailure(null);
		setStressMessage(t('stressStarting'));
		setStressProgress({ iteration: 0, total: stressIterations });
		sendMessageToVSCode({
			command: 'stress-start',
			runId,
			problem,
			generatorPath: stressGeneratorPath,
			stdPath: stressStdPath,
			iterations: stressIterations,
		});
	};

	const stopStress = () => {
		sendMessageToVSCode({
			command: 'stress-stop',
			runId: stressRunIdRef.current || undefined,
		});
		setStressMessage(t('stoppedProcesses'));
	};

	const closeStressDialog = () => {
		// Closing only hides the dialog. The run lives in the extension host and
		// keeps going; reopening reads its progress snapshot back.
		setStressDialogVisible(false);
	};

	/** The bottom bar has one stop button, so it routes to the active task. */
	const stopActiveTask = () => {
		if (stressRunning) {
			stopStress();
			return;
		}
		stop();
	};

	const renderStressDialog = () => {
		if (!stressDialogVisible) {
			return null;
		}

		return (
			<StressDialog
				generatorPath={stressGeneratorPath}
				stdPath={stressStdPath}
				iterations={stressIterations}
				running={stressRunning}
				message={stressMessage}
				progress={stressProgress}
				failure={pendingStressFailure}
				onPickGenerator={() => pickStressFile('generator')}
				onPickStd={() => pickStressFile('std')}
				onIterationsChange={setStressIterations}
				onStart={startStress}
				onStop={stopStress}
				onClose={closeStressDialog}
				onCopyInstructions={copyStressInstructions}
				onViewGeneratorExample={viewGeneratorExample}
			/>
		);
	};

	const submitKattis = () => {
		sendMessageToVSCode({
			command: 'submitKattis',
			problem,
		});

		setWaitingForSubmit(true);
	};

	const submitCf = () => {
		if (submitBrowserHintTimeout.current) {
			clearTimeout(submitBrowserHintTimeout.current);
			submitBrowserHintTimeout.current = null;
		}
		setShowCfBrowserHint(false);
		sendMessageToVSCode({
			command: 'submitCf',
			problem,
		});

		setWaitingForSubmit(true);
	};
	const submitCSES = () => {
		sendMessageToVSCode({
			command: 'submitCSES',
			problem,
		});

		setWaitingForSubmit(true);
	};

	const submitShortestPath = () => {
		if (!submitShortestPathArmed) {
			setSubmitShortestPathArmed(true);
			if (submitShortestPathArmedTimer.current) {
				clearTimeout(submitShortestPathArmedTimer.current);
			}
			submitShortestPathArmedTimer.current = setTimeout(() => {
				setSubmitShortestPathArmed(false);
				submitShortestPathArmedTimer.current = null;
			}, 3000);
			return;
		}
		if (submitShortestPathArmedTimer.current) {
			clearTimeout(submitShortestPathArmedTimer.current);
			submitShortestPathArmedTimer.current = null;
		}
		setSubmitShortestPathArmed(false);
		sendMessageToVSCode({
			command: 'submitShortestPath',
			problem,
		});
	};
	const debounceFocusLast = () => {
		setTimeout(() => {
			setFocusLast(false);
		}, 100);
	};

	const debounceForceRunning = () => {
		setTimeout(() => {
			setForceRunning(false);
		}, 100);
	};

	const getRunningProp = (value: Case) => {
		if (forceRunning === value.id) {
			debounceForceRunning();
			return forceRunning === value.id;
		}
		return false;
	};

	const getCheckingProp = (value: Case) => {
		if (forceChecking === value.id) {
			setTimeout(() => {
				setForceChecking(false);
			}, 100);
			return true;
		}
		return false;
	};

	const toggleOnlineJudgeEnv = () => {
		const newEnv = !onlineJudgeEnv;
		setOnlineJudgeEnv(newEnv);
		let sendEnv = 'false';
		if (newEnv) sendEnv = 'true';
		sendMessageToVSCode({
			command: 'online-judge-env',
			value: sendEnv,
		});
	};

	const updateCase = (id: number, input: string, output: string) => {
		updateCases(previous => {
			if (previous.find(value => value.id === id)?.testcase.origin === 'sample') { return previous; }
			return previous.map(value => value.id === id
				? { ...value, testcase: { ...value.testcase, id, input, output } }
				: value);
		});
	};

	const updateCheckerPath = (path: string) => {
		updateProblem({
			...problem,
			customCheckerPath: path,
		});
	};

	const notify = (text: string, duration = 1000) => {
		clearTimeout(notificationTimeout!);
		setNotification(text);
		notificationTimeout = setTimeout(() => {
			setNotification(null);
			notificationTimeout = undefined;
		}, duration);
	};

	const openCheckerFile = () => {
		const checkerPath = problem.customCheckerPath?.trim();
		if (checkerPath) {
			sendMessageToVSCode({
				command: 'open-file',
				path: checkerPath,
			});
		}
	};

	/** Settings drafts are merged by the host so they cannot clobber testcases. */
	const applySettings = (patch: Partial<Problem>) => {
		setSettingsPageVisible(false);
		sendMessageToVSCode({
			command: 'problem-patch',
			srcPath: problem.srcPath,
			patch,
		});
	};

	// Low-frequency configuration moved off the main panel into the settings page.
	const advancedSettings = (
		<>
			<div className="settings-subgroup">
				<h4>{t('customChecker')}</h4>
				<label className="settings-field">
					<span>{t('interactorPath')}</span>
					<input
						type="text"
						className="selectable"
						value={problem.interactorPath || ''}
						onChange={(event) =>
							updateProblem({
								...problem,
								interactorPath: event.target.value,
							})
						}
					/>
				</label>
				<div className="settings-inline">
					<input
						type="text"
						className="selectable"
						placeholder={t('customCheckerPathPlaceholder')}
						value={problem.customCheckerPath || ''}
						onChange={(event) =>
							updateCheckerPath(event.target.value)
						}
						ref={checkerInputRef}
					/>
					<button
						type="button"
						className="btn btn-black"
						title={t('openFile')}
						aria-label={t('openFile')}
						onClick={openCheckerFile}
						disabled={!problem.customCheckerPath?.trim()}
					>
						<i
							className="codicon codicon-link-external"
							aria-hidden="true"
						></i>
					</button>
				</div>
				<details className="usage-instructions">
					<summary>{t('usageInstructions')}</summary>
					<small>
						{t('customCheckerDescription')}
						<br />
						<br />
						{t('exitCodes')}
						<br />
						<br />
						{t('invocationFormat')}:
						<br />
						<code>
							{window.pythonCommand} &lt;script-path&gt;
							&lt;input-file&gt; &lt;output-file&gt;
						</code>
						<ul>
							<li>
								<b>&lt;script-path&gt;</b>: {t('argScriptPath')}
							</li>
							<li>
								<b>&lt;input-file&gt;</b>: {t('argInputFile')}
							</li>
							<li>
								<b>&lt;output-file&gt;</b>: {t('argOutputFile')}
							</li>
						</ul>
						{t('expectedBehavior')}
						<br />
						<textarea
							className="selectable usage-example"
							readOnly
							value={`with open(sys.argv[1], "r") as f:
    test_input = f.read()
with open(sys.argv[2], "r") as f:
    code_output = f.read()`}
						/>
						<br />
						<a
							href={`${projectUrl}/blob/main/docs/user-guide.md#custom-checker`}
							target="_blank"
							rel="noopener noreferrer"
							className="btn btn-black"
						>
							<i className="codicon codicon-book" aria-hidden="true"></i>{' '}
							{t('documentation')}
						</a>
					</small>
				</details>
			</div>
		</>
	);

	/*
	 * Reordering is local. `cases` is the order — the effect above mirrors it
	 * into `problem.tests`, which the debounced save then writes out — so a
	 * drop only has to splice the array. Nothing crosses the host boundary.
	 */
	const moveCase = (fromId: number, toId: number, after: boolean) => {
		updateCases((previous) => {
			const from = previous.findIndex((value) => value.id === fromId);
			if (from < 0 || fromId === toId) {
				return previous;
			}
			if (previous[from].testcase.origin === 'sample' || previous.find(value => value.id === toId)?.testcase.origin === 'sample') { return previous; }
			const next = [...previous];
			const [moved] = next.splice(from, 1);
			const target = next.findIndex((value) => value.id === toId);
			if (target < 0) {
				return previous;
			}
			const at = after ? target + 1 : target;
			if (at === from) {
				return previous;
			}
			next.splice(at, 0, moved);
			return next;
		});
	};

	/*
	 * Where the dragged row would land, as the row it goes next to and which
	 * side of it. Measured against the slots captured at dragstart rather than
	 * against the live layout: the rows are already moving under the pointer,
	 * so re-measuring them would chase its own tail.
	 */
	const dragLanding = (): { toId: number; after: boolean } | null => {
		const geometry = dragGeometry.current;
		if (dragId === null || dropSlot === null || !geometry) {
			return null;
		}
		const ids = geometry.map((slot) => slot.id);
		const from = ids.indexOf(dragId);
		if (from < 0) {
			return null;
		}
		const rest = ids.filter((id) => id !== dragId);
		if (!rest.length) {
			return null;
		}
		// Past its own slot the dragged row is no longer one of the rows it is
		// being inserted between, hence the shift.
		const insert = dropSlot - (dropSlot > from ? 1 : 0);
		// Back where it started is not a landing at all: committing it would
		// shuffle whichever rows the filter is hiding, for no visible gain.
		if (insert === from) {
			return null;
		}
		return insert >= rest.length
			? { toId: rest[rest.length - 1], after: true }
			: { toId: rest[insert], after: false };
	};

	/*
	 * Live preview. Flexbox `order` moves the rows without moving a single DOM
	 * node, and that is the point: detaching the row under the pointer would end
	 * the drag before the user ever let go.
	 */
	const previewOrder = (() => {
		const landing = dragLanding();
		const geometry = dragGeometry.current;
		if (!landing || !geometry || dragId === null) {
			return null;
		}
		const rest = geometry
			.map((slot) => slot.id)
			.filter((id) => id !== dragId);
		const at = rest.indexOf(landing.toId) + (landing.after ? 1 : 0);
		const ordered = [...rest.slice(0, at), dragId, ...rest.slice(at)];
		return new Map(ordered.map((id, index) => [id, index]));
	})();

	/*
	 * The drop side is positional, not per-row, so one pair of handlers serves
	 * every row and the gaps between them alike — and the list container itself
	 * carries them, so letting go in a gap still lands instead of falling
	 * through to the panel's own file-drop target. Both stand down for a drag
	 * that is not a reorder, leaving those to the import path.
	 */
	const onCaseDragOver = (event: React.DragEvent<HTMLDivElement>) => {
		const container = resultsRef.current;
		const geometry = dragGeometry.current;
		if (dragId === null || !container || !geometry) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		event.dataTransfer.dropEffect = 'move';
		const y =
			event.clientY -
			container.getBoundingClientRect().top +
			container.scrollTop;
		// Past a row's midpoint the gap opens after it; past the last row it
		// opens at the end.
		let slot = geometry.length;
		for (let i = 0; i < geometry.length; i++) {
			if (y < (geometry[i].top + geometry[i].bottom) / 2) {
				slot = i;
				break;
			}
		}
		if (slot === dropSlot) {
			return;
		}
		// Note where the rows are on screen right now, mid-slide included, so
		// the step about to happen travels from what the user is looking at
		// rather than snapping back to the last slot it finished on.
		const tops = new Map<number, number>();
		for (const row of Array.from(
			container.querySelectorAll<HTMLElement>('[data-case-id]'),
		)) {
			tops.set(Number(row.dataset.caseId), row.getBoundingClientRect().top);
		}
		dragVisualTops.current = tops;
		setDropSlot(slot);
	};

	const onCaseDrop = (event: React.DragEvent<HTMLDivElement>) => {
		if (dragId === null) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const landing = dragLanding();
		if (landing) {
			moveCase(dragId, landing.toId, landing.after);
		}
		setDragId(null);
		setDropSlot(null);
		dragGeometry.current = null;
	};

	const caseCount = cases.length;
	const caseDrag = (id: number, position: number): CaseDrag => ({
		id,
		dragging: dragId === id,
		// Negative, so the list's non-reorderable siblings — the filter notice
		// stay after every reorderable row.
		order: previewOrder?.get(id) ?? position - caseCount,
		onStart: (event) => {
			// Claim the gesture before the panel's own drop target sees it: this
			// is a reorder, not an import of files dragged in from the
			// workbench.
			event.stopPropagation();
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', String(id));
			setCaseMenu(null);
			setAuxOpen(false);
			// Anything the previous drag left behind would be read as this
			// drag's starting position.
			dragVisualTops.current = new Map();
			const container = resultsRef.current;
			// Only draggable cards have data-case-id. Sample cards have no drag prop.
			const rows = container ? Array.from(container.querySelectorAll<HTMLElement>('[data-case-id]')) : [];
			// Measured in the list's own coordinates, so scrolling mid-drag
			// does not invalidate the slots.
			const base = container
				? container.getBoundingClientRect().top - container.scrollTop
				: 0;
			dragGeometry.current = rows.map((row) => {
				const rect = row.getBoundingClientRect();
				return {
					id: Number(row.dataset.caseId),
					top: rect.top - base,
					bottom: rect.bottom - base,
				};
			});
			setDragId(id);
			setDropSlot(dragGeometry.current.findIndex((slot) => slot.id === id));
		},
		onEnd: () => {
			setDragId(null);
			setDropSlot(null);
			dragGeometry.current = null;
		},
	});

	const bindCaseActions = React.useCallback((value: Case, position: number): CaseActions => ({
		notify,
		copyText: text => sendMessageToVSCode({ command: 'copy-text', text }),
		rerun,
		updateCase,
		more: anchor => {
			setAuxOpen(false);
			setCaseMenu(current => current?.id === value.id ? null : { id: value.id, anchor });
		},
		openFile: filePath => sendMessageToVSCode({ command: 'open-file', path: filePath }),
		compare: () => sendMessageToVSCode({ command: 'testcase-action', problem: problemRef.current, id: value.id, action: 'compare', result: value.result }),
		drag: value.testcase.origin === 'sample' ? undefined : caseDrag(value.id, position),
		stop: () => sendMessageToVSCode({ command: 'kill-running', problem: problemRef.current, testcaseId: value.id }),
	}), [onlineJudgeEnv, updateCases, dragId, previewOrder, caseCount]);

	// One render path for every ordinary testcase. The filter only hides rows; it
	// never changes which testcases a run covers.
	const counts = filterCounts(cases);
	const visibleCases = cases
		.map((value, index) => ({ value, num: index + 1 }))
		.filter(({ value }) => !!window.embeddedSourcePath || matchesFilter(value, filter));

	const expansion = expansionById(window.judgePreferences?.expandBehavior ?? 'failed', cases);
	const views: JSX.Element[] = visibleCases.map(({ value, num }, position) => (
		<CaseRow
			bindActions={bindCaseActions}
			position={position}
			fixedOrder={value.testcase.origin === 'sample' ? -2 * cases.length + (value.testcase.sampleIndex ?? position) : undefined}
			title={window.embeddedSourcePath && value.testcase.origin === 'sample' ? `${t('samples')} ${(value.testcase.sampleIndex ?? 0) + 1}` : undefined}
			explanationHtml={window.embeddedSourcePath && value.testcase.origin === 'sample' ? sampleExplanations[value.testcase.sampleIndex ?? 0] : undefined}
			readonlyData={value.testcase.origin === 'sample'}
			num={num}
			case={value}
			key={value.id.toString()}
			doFocus={focusLast && num === cases.length}
			forceRunning={getRunningProp(value)}
			forceChecking={getCheckingProp(value)}
			expandOnResult={expansion.get(value.id)}
			customCheckerPath={problem.customCheckerPath}
		/>
	));
	if (focusLast) { debounceFocusLast(); }

	const renderSubmitButton = (className = '') => {
		if (problem.browserSubmissionAvailable) {
			let nativeSubmissionAvailable = false;
			try {
				const hostname = new URL(problem.url).hostname;
				nativeSubmissionAvailable =
					hostname.endsWith('codeforces.com') ||
					hostname === 'open.kattis.com' ||
					hostname.endsWith('cses.fi');
			} catch {
				// The browser submission resolver already validated the URL.
			}
			return (
				<button
					className={`btn ${className} ${waitingForSubmit ? 'is-waiting' : ''
						}`}
					disabled={waitingForSubmit}
					aria-live="polite"
					onClick={() => {
						setWaitingForSubmit(true);
						sendMessageToVSCode({
							command:
								problem.browserSubmissionKind === 'custom' ||
									!nativeSubmissionAvailable
									? 'submitBrowser'
									: 'submitWithChoice',
							problem,
						});
					}}
				>
					{waitingForSubmit ? (
						<span className="submit-waiting-copy">
							<span>{t('preparingSubmissionForm')}</span>
						</span>
					) : (
						<>
							<span className="icon">
								<i className="codicon codicon-cloud-upload"></i>
							</span>{' '}
							<span className="action-text">{t('submit')}</span>
						</>
					)}
				</button>
			);
		}
		if (!problem.url.startsWith('http')) {
			return null;
		}

		let url: URL;
		try {
			url = new URL(problem.url);
		} catch (err) {
			console.error(err, problem);
			return null;
		}
		const isShortestPathHost =
			url.hostname === 'shortestpath.cn' ||
			url.hostname.endsWith('.shortestpath.cn');
		if (
			!url.hostname.endsWith('codeforces.com') &&
			url.hostname !== 'open.kattis.com' &&
			!url.hostname.endsWith('cses.fi') &&
			!isShortestPathHost
		) {
			return null;
		}

		if (isShortestPathHost) {
			return (
				<button
					className={`btn ${className} ${submitShortestPathArmed ? 'btn-yellow' : ''
						}`}
					onClick={submitShortestPath}
					title={
						submitShortestPathArmed
							? t('confirmSubmit')
							: t('submit')
					}
				>
					{submitShortestPathArmed ? (
						<span className="action-text">{t('confirm')}</span>
					) : (
						<>
							<span className="icon">
								<i className="codicon codicon-cloud-upload"></i>
							</span>{' '}
							<span className="action-text">{t('submit')}</span>
						</>
					)}
				</button>
			);
		}

		if (url.hostname.endsWith('codeforces.com')) {
			return (
				<>
					<button
						className={`btn ${className} ${waitingForSubmit ? 'is-waiting' : ''
							}`}
						onClick={submitCf}
						disabled={waitingForSubmit}
						aria-live="polite"
					>
						{waitingForSubmit ? (
							<span className="submit-waiting-copy">
								<span>{t('waitingForExtension')}</span>
								<small>{t('checkBrowserForSubmit')}</small>
							</span>
						) : (
							<>
								{showCfBrowserHint ? (
									t('checkBrowser')
								) : (
									<>
										<span className="icon">
											<i className="codicon codicon-cloud-upload"></i>
										</span>{' '}
										<span className="action-text">{t('submit')}</span>
									</>
								)}
							</>
						)}
						{waitingForSubmit && (
							<span
								className="submit-progress"
								aria-hidden="true"
							/>
						)}
					</button>
				</>
			);
		} else if (url.hostname == 'open.kattis.com') {
			return (
				<button
					className={`btn ${className} ${waitingForSubmit ? 'is-waiting' : ''
						}`}
					onClick={submitKattis}
					disabled={waitingForSubmit}
					aria-live="polite"
				>
					<span className="icon">
						<i className="codicon codicon-cloud-upload"></i>
					</span>{' '}
					{waitingForSubmit ? t('submitting') : t('submitOnKattis')}
					{waitingForSubmit && (
						<span className="submit-progress" aria-hidden="true" />
					)}
				</button>
			);
		} else if (
			url.hostname == 'cses.fi' ||
			url.hostname.endsWith('cses.fi')
		) {
			return (
				<button
					className={`btn ${className} ${waitingForSubmit ? 'is-waiting' : ''
						}`}
					onClick={submitCSES}
					disabled={waitingForSubmit}
					aria-live="polite"
				>
					<span className="icon">
						<i className="codicon codicon-cloud-upload"></i>
					</span>{' '}
					{waitingForSubmit ? t('submitting') : t('submit')}
					{waitingForSubmit && (
						<span className="submit-progress" aria-hidden="true" />
					)}
				</button>
			);
		}
	};

	const getHref = () => {
		if (problem.local === undefined || problem.local === false) {
			return problem.url;
		} else {
			return undefined;
		}
	};

	const showInfoPage = () => {
		sendMessageToVSCode({
			command: 'get-ext-logs',
		});
		setEditableStateText(JSON.stringify(webviewState, null, 2));
		setInfoPageVisible(true);
	};

	const saveDebugState = () => {
		try {
			const newState = JSON.parse(editableStateText);
			updateWebviewState(newState);
			setNotification('State saved');
		} catch (e) {
			setNotification('Invalid JSON');
		}
	};

	const clearState = () => {
		const defaultState = {
			dialogCloseDate: Date.now(),
			feedbackDialogCloseDate: Date.now(),
			hasSeenFeedbackTooltip: false,
			catCompanionEnabled: false,
			totalLoads: 0,
			hasSeenCompanionTooltip: false,
			rateDialogCloseDate: Date.now(),
		};
		updateWebviewState(defaultState);
		setEditableStateText(JSON.stringify(defaultState, null, 2));
		setNotification('State cleared');
	};

	const renderInfoPage = () => {
		if (infoPageVisible === false) {
			return null;
		}

		return (
			<JudgeInfoPage
				generatedJson={generatedJson}
				logs={storedLogs}
				extLogs={extLogs}
				liveUserCount={liveUserCount}
				projectUrl={projectUrl}
				userGuideHref={`${projectUrl}/blob/main/extensions/shortestpath.judger/${getUserGuidePath()}`}
				editableStateText={editableStateText}
				onEditableStateTextChange={setEditableStateText}
				onSaveState={saveDebugState}
				onClearState={clearState}
				onClose={() => setInfoPageVisible(false)}
			/>
		);
	};

	const renderTimeoutAVSuggestion = () => {
		const hinted =
			!avHintDismissed &&
			cases.some((testCase) => {
				return (
					testCase.result?.timeOut ||
					testCase.result?.signal == 'SIGTERM'
				);
			});
		if (!hinted) {
			return undefined;
		}
		return (
			<div className="timeout-av-suggestion">
				<div className="timeout-av-head">
					<h5>
						<i className="codicon codicon-bug"></i>{' '}
						{t('antivirusTitle')}
					</h5>
					<button
						type="button"
						className="icon-btn"
						title={t('close')}
						aria-label={t('close')}
						onClick={() => setAvHintDismissed(true)}
					>
						<i className="codicon codicon-close" aria-hidden="true" />
					</button>
				</div>
				<p>{t('antivirusDescription')}</p>
			</div>
		);
	};

	const importCases = (newTestcases: { input: string; output: string }[]) => {
		const generatedCases = newTestcases.map((tc, index) => {
			const id = Date.now() + index;
			const testCase: TestCase = {
				id,
				input: tc.input,
				output: tc.output,
			};
			return {
				id,
				result: null,
				testcase: testCase,
			};
		});

		updateCases((prevCases) => [...(window.judgePreferences?.clearBeforeLoad ? prevCases.filter(value => value.testcase.origin === 'sample') : prevCases), ...generatedCases]);
		setFilter('all');
		setFocusLast(true);
	};

	const ordinarySummary = summarize(cases);
	const runningNow = cases.some(
		(value) => value.result === null && runningIds.has(value.id),
	);
	const checkingNow = !runningNow && checking;
	const task: TaskKind = activeTask({
		compiling,
		running: runningNow,
		checking: checkingNow,
		stress: stressRunning,
	});
	const taskLabel =
		task === 'compiling'
			? t('compiling')
			: task === 'stress'
				? stressMessage || t('stressTesting')
				: task === 'running'
					? t('running')
					: task === 'checking'
						? t('checking')
						: t('taskIdle');
	// Only report a percentage when a real total exists; zero means
	// "run until stopped", so the bar stays hidden.
	const taskProgress =
		task === 'stress' && stressProgress.total > 0
			? { value: stressProgress.iteration, total: stressProgress.total }
			: null;

	const userGuideHref = `${projectUrl}/blob/main/extensions/shortestpath.judger/${getUserGuidePath()}`;

	// The menu holds an id rather than a snapshot, so it always shows the row as
	// it stands now — and disappears with it if the testcase is deleted.
	const menuCase = caseMenu
		? cases.find((value) => value.id === caseMenu.id)
		: undefined;

	return (
		<div
			// Reordering claims its own dragenter/dragover/drop on the row, so
			// the panel only ever sees the file drags it is meant to import.
			onDragEnter={claimTestcaseDrag}
			onDragOver={claimTestcaseDrag}
			onDrop={handleTestcaseDrop}
			className={`ui ${webviewState.catCompanionEnabled ? 'cat-companion-active' : ''
				}`}
		>
			{notification && (
				<div className="notification" role="status">
					{notification}
				</div>
			)}
			<div className="judger-shell">
				{!window.embeddedSourcePath && <TimedProblemHeader
					problem={problem}
					name={problem.name}
					href={getHref()}
					onOpenUrl={url => sendMessageToVSCode({ command: 'url', url })}
					partialAccepted={problem.timePartialAcceptedAtUnixMs !== undefined}
					onMarkAccepted={() => sendMessageToVSCode({ command: 'mark-accepted', srcPath: problem.srcPath })}
					onSetCompletion={completion => sendMessageToVSCode({ command: 'set-completion', srcPath: problem.srcPath, completion })}
					auxOpen={auxOpen}
					onToggleAux={() => {
						setCaseMenu(null);
						setAuxOpen((value) => !value);
					}}
				>
					{auxOpen && (
						<AuxMenu
							onOpenDashboard={() => { setAuxOpen(false); sendMessageToVSCode({ command: 'open-dashboard' }); }}
							onOpenSettings={() => {
								setAuxOpen(false);
								setCaseMenu(null);
								setSettingsPageVisible(true);
							}}
							projectUrl={projectUrl}
							userGuideHref={userGuideHref}
							catCompanionEnabled={!!webviewState.catCompanionEnabled}
							deleteArmed={deleteProblemArmed}
							onClose={() => setAuxOpen(false)}
							tooltip={
								showCompanionTooltip &&
									!webviewState.catCompanionEnabled ? (
									<div className="feedback-tooltip">
										<span>{t('companionTooltip')}</span>
										<button
											type="button"
											className="feedback-tooltip-close"
											title={t('close')}
											aria-label={t('close')}
											onClick={() => {
												setShowCompanionTooltip(false);
												updateWebviewState({
													...webviewState,
													hasSeenCompanionTooltip: true,
												});
											}}
										>
											<i
												className="codicon codicon-close"
												aria-hidden="true"
											></i>
										</button>
									</div>
								) : undefined
							}
							onToggleCat={() =>
								updateWebviewState({
									...webviewState,
									catCompanionEnabled:
										!webviewState.catCompanionEnabled,
									hasSeenCompanionTooltip: true,
								})
							}
							onOpenInfo={showInfoPage}
							onDeleteProblem={deleteTcs}
							onOpenGlobalSettings={() =>
								sendMessageToVSCode({ command: 'open-settings' })
							}
						/>
					)}
				</TimedProblemHeader>}
				{!window.embeddedSourcePath && window.remoteMessage && window.remoteMessage.trim() !== '' && (
					<div className="remote-message-banner">
						<p
							dangerouslySetInnerHTML={{
								__html: window.remoteMessage,
							}}
						/>
					</div>
				)}
				<div className="judger-body">
					{window.embeddedSourcePath ? <SampleJudgeToolbar
						busy={task !== 'idle'}
						label={taskLabel}
						progress={taskProgress}
						onRun={runAll}
						onStop={stopActiveTask}
						onAdd={newCase}
						onImport={source => {
							if (source === 'json') { setImportPageVisible(true); return; }
							sendMessageToVSCode({ command: ({ zip: 'import-testcase-zip', files: 'import-testcase-files', folder: 'import-testcase-folder' } as const)[source], srcPath: problem.srcPath });
						}}
						onStress={() => { setSettingsPageVisible(false); setImportPageVisible(false); setStressDialogVisible(true); }}
						onCompile={() => sendMessageToVSCode({ command: 'compile-source', srcPath: problem.srcPath })}
					/> : <TestcaseToolbar
						onSettings={window.embeddedSourcePath ? () => { setCaseMenu(null); setSettingsPageVisible(true); } : undefined}
						filter={filter}
						counts={counts}
						total={cases.length}
						onFilterChange={setFilter}
						onImport={(source) => {
							if (source === 'json') { setImportPageVisible(true); return; }
							sendMessageToVSCode({ command: ({ zip: 'import-testcase-zip', files: 'import-testcase-files', folder: 'import-testcase-folder' } as const)[source], srcPath: problem.srcPath });
						}}
						onAdd={newCase}
						dropHintDismissed={webviewState.testcaseDropHintDismissedFor?.includes(dropHintProblemKey(problem))}
						onDismissDropHint={() => updateWebviewState({ ...webviewState, testcaseDropHintDismissedFor: dismissProblemDropHint(webviewState.testcaseDropHintDismissedFor, problem) })}
					/>}
					<div
						className="results"
						ref={resultsRef}
						onDragOver={onCaseDragOver}
						onDrop={onCaseDrop}
					>
						{!!props.freopenTargets.length && <div
							className="stdio-notice"
							role="status"
							// Sample cards claim negative flex orders (-2 * cases.length + index) to sit on top,
							// so DOM order alone cannot put this notice above them.
							style={{ order: -2 * cases.length - 1 }}
						>
							<i className="codicon codicon-info" aria-hidden="true" />
							<div>{renderFreopenNotice(props.freopenTargets)}</div>
						</div>}
						{views.length === 0 && cases.length > 0 && (
							<div className="results-empty">
								<span>{t('noCasesMatchFilter')}</span>
								<button
									type="button"
									className="btn btn-black"
									onClick={() => setFilter('all')}
								>
									{t('resetFilter')}
								</button>
							</div>
						)}
						{views}
					</div>
				</div>
				{infoPageVisible && renderInfoPage()}
				{settingsPageVisible && (
					<ProblemSettings
						problem={problem}
						running={runningNow}
						onApply={applySettings}
						onClose={() => setSettingsPageVisible(false)}
						onOpenAdvancedActions={() =>
							sendMessageToVSCode({ command: 'problem-actions', problem })
						}
						onOpenGlobalSettings={() =>
							sendMessageToVSCode({ command: 'open-settings' })
						}
						advanced={advancedSettings}
					/>
				)}
				{stressDialogVisible && renderStressDialog()}
				<ImportCases
					t={t}
					notify={notify}
					importPageVisible={importPageVisible}
					setImportPageVisible={setImportPageVisible}
					importCases={importCases}
				/>
				{!window.embeddedSourcePath && (
					<TaskStatusBar
						task={task}
						label={taskLabel}
						progress={taskProgress}
						warning={renderTimeoutAVSuggestion()}
					/>
				)}
			</div>
			{window.embeddedSourcePath && (
				<TaskStatusBar
					embedded
					task={task}
					label={taskLabel}
					progress={taskProgress}
					warning={renderTimeoutAVSuggestion()}
				/>
			)}
			{!window.embeddedSourcePath && !settingsPageVisible && !importPageVisible && !infoPageVisible && <JudgeActionBar
				running={task === 'running' || task === 'checking' || task === 'stress'}
				submitButton={window.embeddedSourcePath ? undefined : renderSubmitButton('submit-action')}
				onlineJudgeEnv={onlineJudgeEnv}
				onToggleOnlineJudge={toggleOnlineJudgeEnv}
				onRunAll={runAll}
				onCompile={() => sendMessageToVSCode({ command: 'compile-source', srcPath: problem.srcPath })}
				onStop={stopActiveTask}
				onStress={() => {
					// The action bar is hidden while a page is open; making sure
					// nothing else is stacked still keeps the modal unambiguous.
					setAuxOpen(false);
					setInfoPageVisible(false);
					setSettingsPageVisible(false);
					setImportPageVisible(false);
					setStressDialogVisible(true);
				}}
			/>}
			{webviewState.catCompanionEnabled && (
				<div className="judger-companion">
					<CatCompanion
						enabled={webviewState.catCompanionEnabled}
						total={ordinarySummary.total}
						numPassed={ordinaryPassed}
					/>
				</div>
			)}
			{caseMenu && menuCase && (
				<CaseActionsMenu
					key={caseMenu.id}
					anchor={caseMenu.anchor}
					state={{
						readonlyData: menuCase.testcase.origin === 'sample',
						disabled: menuCase.testcase.disabled === true,
						hasResult: menuCase.result !== null,
						inputIsFile: !!menuCase.testcase.inputPath,
						outputIsFile: !!menuCase.testcase.outputPath,
					}}
					onAction={(action, mode) =>
						sendMessageToVSCode({
							command: 'testcase-action',
							problem,
							id: menuCase.id,
							action,
							mode,
							result: menuCase.result,
						})
					}
					onClose={() => setCaseMenu(null)}
				/>
			)}
		</div>
	);
}

const getCasesFromProblem = (problem: Problem | undefined): Case[] => {
	if (problem === undefined) {
		return [];
	}

	return problem.tests.map((testCase) => ({
		id: testCase.id,
		result: null,
		testcase: testCase,
	}));
};

/**
 * A wrapper over the main component Judge.
 * Shows the Judge view for the active source, or a fallback without a source.
 */
function App() {
	const [freopenDetected, setFreopenDetected] = useState<Record<string, FreopenTarget[]>>({});
	const [problem, setProblem] = useState<Problem | undefined>(undefined);
	const [cases, setCases] = useState<Case[]>([]);
	const sourceRef = useRef(problem?.srcPath);
	const resultsBySource = useRef(new Map<string, Map<number, { testcase: TestCase; result: RunResult }>>());
	sourceRef.current = problem?.srcPath;
	const [showFallback, setShowFallback] = useState<boolean>(false);
	const [onlineJudgeEnv, setOnlineJudgeEnv] = useState<boolean>(false);

	const handleRunSingleResult = (data: ResultCommand, executed: TestCase | undefined) => {
		setCases((previousCases) => {
			const idx = previousCases.findIndex(
				(testCase) => testCase.id === data.result.id,
			);
			if (idx === -1) {
				console.error(
					'Invalid single result',
					previousCases,
					previousCases.length,
					data,
				);
				return previousCases;
			}
			if (!sameTestcase(executed, previousCases[idx].testcase)) { return previousCases; }
			const newCases = previousCases.slice();
			newCases[idx] = {
				...newCases[idx],
				result: data.result,
			};
			return newCases;
		});
	};

	// Keep the pending save outside React state so the timer doesn't redraw every row.
	const deferSaveTimer = useRef<number | undefined>(undefined);
	useEffect(() => {
		window.clearTimeout(deferSaveTimer.current);
		if (!problem) { return; }
		deferSaveTimer.current = window.setTimeout(() => {
			vscodeApi.postMessage({ command: 'save', problem });
		}, 500);
	}, [problem]);

	useEffect(() => {
		const fn = (event: any) => {
			const data: VSToWebViewMessage = event.data;
			switch (data.command) {
				case 'problem-options': {
					if (sourceRef.current !== data.srcPath) { break; }
					if (data.clear) { resultsBySource.current.delete(data.srcPath); setCases(previous => previous.map(value => ({ ...value, result: null }))); }
					else {
						setProblem(previous => {
							if (!previous) { return previous; }
							// Cleared overrides arrive as empty values; drop them so
							// the reopened settings page shows the defaults again.
							const next = withoutClearedProblemFields({ ...previous, ...data.patch });
							if (data.completion && data.completion !== 'accepted') { delete next.timeAcceptedAtUnixMs; }
							if (data.completion && data.completion !== 'partial') { delete next.timePartialAcceptedAtUnixMs; }
							return next;
						});
					}
					break;
				}
				case 'testcase-changed': {
					resultsBySource.current.get(data.srcPath)?.delete(data.testcase.id);
					if (sourceRef.current !== data.srcPath) { break; }
					setCases(previous => {
						// The host already confirmed the deletion; drop by id only,
						// never by rewriting a stale problem snapshot.
						if (data.action === 'delete') {
							return previous.filter(value => value.id !== data.testcase.id);
						}
						const index = previous.findIndex(value => value.id === data.testcase.id);
						if (index < 0) { return previous; }
						const next = [...previous];
						if (data.action === 'up' || data.action === 'down') {
							const destination = index + (data.action === 'up' ? -1 : 1);
							if (destination >= 0 && destination < next.length) { [next[index], next[destination]] = [next[destination], next[index]]; }
						} else {
							const testcase = { ...next[index].testcase };
							if (data.action === 'disable') { testcase.disabled = data.testcase.disabled; }
							else if (data.action === 'input') { testcase.input = data.testcase.input; testcase.inputPath = data.testcase.inputPath; }
							else if (data.action === 'output' || data.action === 'answer') { testcase.output = data.testcase.output; testcase.outputPath = data.testcase.outputPath; }
							next[index] = { ...next[index], testcase, result: null };
						}
						return next;
					});
					break;
				}
				case 'testcases-imported': {
					if (data.replace) { resultsBySource.current.delete(data.srcPath); }
					if (sourceRef.current !== data.srcPath) { break; }
					setCases(previous => {
						let id = previous.reduce((max, value) => Math.max(max, value.id), 0);
						return [...(data.replace ? [] : previous), ...data.tests.filter(test => data.replace || !previous.some(value => (test.inputPath || test.outputPath) && value.testcase.inputPath === test.inputPath && value.testcase.outputPath === test.outputPath)).map(test => { const testcase = { ...test, id: previous.some(value => value.id === test.id) || test.id <= id ? ++id : (id = test.id) }; return { id: testcase.id, testcase, result: null }; })];
					});
					break;
				}
				case 'browser-submission-availability': {
					setProblem(current => current?.srcPath === data.srcPath ? { ...current, browserSubmissionAvailable: data.available, browserSubmissionKind: data.kind } : current);
					break;
				}
				case 'new-problem': {
					if (data.onlyIfActive && data.problem?.srcPath !== sourceRef.current) { break; }
					if (data.problem) { setFreopenDetected(previous => ({ ...previous, [data.problem!.srcPath]: data.freopenTargets ?? [] })); }
					if (data.problem === undefined) {
						setShowFallback(true);
					}

					setProblem(data.problem);
					setCases(getCasesFromProblem(data.problem).map(value => {
						const cached = data.problem && resultsBySource.current.get(data.problem.srcPath)?.get(value.id);
						return cached && sameTestcase(cached.testcase, value.testcase) ? { ...value, result: cached.result } : value;
					}));
					setOnlineJudgeEnv(data.onlineJudgeEnv ?? false);
					break;
				}
				case 'freopen-detected': {
					setFreopenDetected(previous => ({ ...previous, [data.srcPath]: data.targets }));
					break;
				}
				case 'run-all-compile-failed': {
					const cache = resultsBySource.current.get(data.srcPath) ?? new Map();
					const batch = new Map<number, { testcase: TestCase; result: RunResult }>();
					for (const testcase of data.tests) {
						const entry = { testcase, result: { ...data.result, id: testcase.id } };
						cache.set(testcase.id, entry);
						batch.set(testcase.id, entry);
					}
					resultsBySource.current.set(data.srcPath, cache);
					if (data.srcPath !== sourceRef.current) { break; }
					setCases(previous => {
						// As with a single result, only the first row with a given ID can match.
						const seen = new Set<number>();
						return previous.map(row => {
							const entry = batch.get(row.id);
							if (!entry || seen.has(row.id)) { return row; }
							seen.add(row.id);
							return sameTestcase(entry.testcase, row.testcase) ? { ...row, result: entry.result } : row;
						});
					});
					break;
				}
				case 'run-single-result': {
					const cache = resultsBySource.current.get(data.problem.srcPath) ?? new Map();
					const testcase = data.problem.tests.find(test => test.id === data.result.id);
					if (testcase) { cache.set(data.result.id, { testcase, result: data.result }); resultsBySource.current.set(data.problem.srcPath, cache); }
					if (data.problem.srcPath !== sourceRef.current) { break; }
					handleRunSingleResult(data, testcase);
					break;
				}
				case 'update-online-judge-env': {
					setOnlineJudgeEnv(data.value);
					break;
				}
			}
		};
		return connectJudgeMessages(window, fn, vscodeApi);
	}, []);

	if (problem === undefined && showFallback) {
		return (
			<>
				<div className={`ui p10 fallback`}>
					<div className="text-center">
						<p>{t('noProblemAssociated')}</p>
						<br />
						<a
							className="btn btn-block btn-green"
							href={`${projectUrl}/blob/main/docs/user-guide.md`}
						>
							<span className="icon">
								<i className="codicon codicon-question"></i>
							</span>{' '}
							{t('howToUse')}
						</a>
					</div>
				</div>
			</>
		);
	} else if (problem !== undefined) {
		return (
			<Judge
				freopenTargets={freopenDetected[problem.srcPath] ?? []}
				key={problem.srcPath}
				problem={problem}
				updateProblem={setProblem}
				cases={cases}
				updateCases={setCases}
				onlineJudgeEnv={onlineJudgeEnv}
				setOnlineJudgeEnv={setOnlineJudgeEnv}
			/>
		);
	} else {
		return (
			<>
				<div className="text-center">{t('loading')}</div>
			</>
		);
	}
}

const standalone = document.getElementById('oj-judger-app') ? null : document.getElementById('app');
if (standalone) {
	window.console.log = customLogger.bind(window.console, originalConsole.log);
	window.console.error = customLogger.bind(window.console, originalConsole.error);
	window.console.warn = customLogger.bind(window.console, originalConsole.warn);
	window.console.info = customLogger.bind(window.console, originalConsole.info);
	window.console.debug = customLogger.bind(window.console, originalConsole.debug);
	createRoot(standalone).render(<App />);
} else {
	window.mountEmbeddedJudger = (container, config, explanations, postMessage) => {
		let state: WebViewpersistenceState | undefined;
		Object.assign(window, config, { sampleExplanations: explanations });
		window.vscodeApi = {
			postMessage,
			getState: () => state,
			setState: value => { state = value; },
		};
		const root = createRoot(container);
		root.render(<App />);
		return {
			dispose: () => root.unmount(),
			receive: message => window.dispatchEvent(new MessageEvent('message', { data: message })),
			setExplanations: value => {
				window.sampleExplanations = value;
				window.dispatchEvent(new CustomEvent('judger-explanations', { detail: value }));
			},
		};
	};
}
