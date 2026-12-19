import {
	Case,
	VSToWebViewMessage,
} from '../../types';
import { useState, createRef, useEffect } from 'react';
import TextareaAutosize, { type TextareaAutosizeProps } from 'react-textarea-autosize';
import TestCaseCard, { CaseDrag } from './TestCaseCard';
import { MenuAnchor } from './components/CaseActionsMenu';
import { t } from './i18n';
import {
	CaseState,
	truncatePreview,
	verdictOf,
} from './selectors';

import React from 'react';

// Native field sizing avoids measuring a hidden copy of every sample on each
// render. Keep the same ten-row limit on older VS Code webviews.
const SampleTextarea = CSS.supports('field-sizing', 'content') && CSS.supports('max-height', 'round(1lh, 1px)')
	? 'textarea'
	: React.forwardRef<HTMLTextAreaElement, TextareaAutosizeProps>((props, ref) => (
		<TextareaAutosize {...props} ref={ref} maxRows={10} />
	));

const fileName = (filePath: string): string =>
	filePath.split(/[\\/]/).filter(Boolean).pop() || filePath;

/** Short trailing summary; never reads the file to show size or line counts. */
const pathSummary = (filePath: string): string => {
	const parts = filePath.split(/[\\/]/).filter(Boolean);
	return parts.length <= 2 ? filePath : `…/${parts.slice(-2).join('/')}`;
};


export default function CaseView(props: {
	num: number;
	case: Case;
	rerun: (id: number, input: string, output: string) => void;
	updateCase: (id: number, input: string, output: string) => void;
	notify: (text: string) => void;
	copyText: (text: string) => void;
	doFocus?: boolean;
	forceRunning: boolean;
	forceChecking: boolean;
	customCheckerPath?: string;
	expandOnResult?: boolean;
	more?: (anchor: MenuAnchor) => void;
	drag?: CaseDrag;
	stop: () => void;
	openFile?: (path: string) => void;
	compare?: () => void;
	readonlyData?: boolean;
	title?: string;
	explanationHtml?: string;
	fixedOrder?: number;
}) {
	const { id, result } = props.case;

	const input = props.case.testcase.input;
	const output = props.case.testcase.output;
	const [running, setRunning] = useState<boolean>(false);
	const [checking, setChecking] = useState<boolean>(false);
	const [copied, setCopied] = useState<{ key: string } | null>(null);
	useEffect(() => {
		if (copied === null) { return; }
		const timer = window.setTimeout(() => setCopied(null), 1500);
		return () => window.clearTimeout(timer);
	}, [copied]);
	const [minimized, setMinimized] = useState<boolean>(
		props.case.result?.pass === true,
	);
	const inputBox = createRef<HTMLTextAreaElement>();

	useEffect(() => {
		if (props.doFocus) {
			inputBox.current?.scrollIntoView({ behavior: 'smooth' });
		}
	}, [props.doFocus]);

	useEffect(() => {
		if (props.forceRunning) {
			setRunning(true);
			setChecking(false);
		}
	}, [props.forceRunning]);

	useEffect(() => {
		if (props.forceChecking) {
			setRunning(false);
			setChecking(true);
		}
	}, [props.forceChecking]);

	const handleInputChange = (
		event: React.ChangeEvent<HTMLTextAreaElement>,
	) => {
		props.updateCase(id, event.target.value, output);
	};

	const handleOutputChange = (
		event: React.ChangeEvent<HTMLTextAreaElement>,
	) => {
		props.updateCase(id, input, event.target.value);
	};

	const rerun = () => {
		if (props.case.testcase.disabled) { return; }
		setRunning(true);
		props.rerun(id, input, output);
	};

	useEffect(() => {
		if (props.case.result !== null) {
			setRunning(false);
			setChecking(false);
			if (props.expandOnResult !== undefined) { setMinimized(!props.expandOnResult); }
		}
	}, [props.case.result, props.expandOnResult]);

	useEffect(() => {
		if (running || checking) {
			setMinimized(true);
		}
	}, [running, checking]);

	useEffect(() => {
		const receive = (event: MessageEvent<VSToWebViewMessage>) => {
			const data: VSToWebViewMessage = event.data;
			switch (data?.command) {
				case 'not-running': {
					setRunning(false);
					break;
				}
			}
		};
		window.addEventListener('message', receive);
		return () => window.removeEventListener('message', receive);
	}, []);

	let resultText = '';
	const stderror = result?.stderr;
	// Handle several cases for result text
	if (result?.stdout) {
		const rawStdout = result.stdout || ' ';
		if (rawStdout.endsWith('\r\n')) {
			resultText = rawStdout.slice(0, -2);
		} else if (rawStdout.endsWith('\n')) {
			resultText = rawStdout.slice(0, -1);
		} else {
			resultText = rawStdout;
		}
		if (resultText === '') {
			resultText = ' ';
		}
	}
	if (!result) {
		resultText = t('runToShowOutput');
	}
	if (running || checking) {
		resultText = '...';
	}

	const state: CaseState = running
		? 'running'
		: checking
			? 'checking'
			: props.case.testcase.disabled
				? 'disabled'
				: result
					? result.pass
						? 'passed'
						: 'failed'
					: 'pending';
	const cardTime = result
		? `${result.time}ms${result.memoryBytes === undefined ? '' : ` · ${(result.memoryBytes / 1048576).toFixed(1)} MiB`}`
		: undefined;
	const verdict = verdictOf(result);
	const executionFailure = result;
	const failureText = executionFailure?.signal
		? executionFailure.signal
		: executionFailure?.timeOut
			? t('timedOut')
			: executionFailure?.outputLimitExceeded
				? 'Output limit exceeded'
				: executionFailure?.code !== null &&
					executionFailure?.code !== undefined &&
					executionFailure.code !== 0
					? `Exit code ${executionFailure.code}`
					: undefined;
	const checkerVerdict =
		result?.checkerRun?.verdict && result.checkerRun.verdict !== 'AC'
			? `Checker ${result.checkerRun.verdict}`
			: undefined;

	const copyToClipboard = (text: string, key: string) => {
		props.copyText(text);
		setCopied({ key });
	};

	const fileReference = (
		label: string,
		filePath: string,
		open: () => void,
	) => (
		<div className="file-reference">
			<span className="file-reference-label">{label}</span>
			<span className="file-reference-name" title={filePath}>
				{fileName(filePath)}
			</span>
			<span className="file-reference-path" title={filePath}>
				{pathSummary(filePath)}
			</span>
			<button
				type="button"
				className="btn btn-black"
				title={t('openFile')}
				onClick={open}
			>
				<i className="codicon codicon-link-external" aria-hidden="true"></i>{' '}
				{t('openFile')}
			</button>
			<button
				type="button"
				className={`btn btn-black ${copied?.key === label ? 'copy-success' : ''}`}
				title={t(copied?.key === label ? 'copiedToClipboard' : 'copyFilePath')}
				aria-label={t(copied?.key === label ? 'copiedToClipboard' : 'copyFilePath')}
				onClick={() => copyToClipboard(filePath, label)}
			>
				<i className={`codicon codicon-${copied?.key === label ? 'check' : 'copy'}`} aria-hidden="true"></i>
			</button>
		</div>
	);

	const preview = truncatePreview(resultText);
	const stderrPreview = truncatePreview(stderror || '');

	const details = (
		<div className="case-details-inner">
			<>
				<section className="case-section" aria-label={t('dataSection')}>
					<h4 className="case-section-title">{t('dataSection')}</h4>
					{props.case.testcase.inputPath
						? fileReference(t('inputLabel'), props.case.testcase.inputPath, () => props.openFile?.(props.case.testcase.inputPath!))
						: <div className="textarea-container">
							{t('inputLabel')}
							<button type="button"
								className={`clipboard ${copied?.key === 'input' ? 'copy-success' : ''}`}
								onClick={() => copyToClipboard(input, 'input')}
								title={t(copied?.key === 'input' ? 'copiedToClipboard' : 'copy')}
							>
								{t(copied?.key === 'input' ? 'copiedToClipboard' : 'copy')}
							</button>
							<SampleTextarea
								className="selectable input-textarea"
								onChange={handleInputChange}
								readOnly={props.readonlyData}
								value={input}
								ref={inputBox}
								autoFocus={props.doFocus && !minimized}
							/>
						</div>}
					{props.case.testcase.outputPath
						? fileReference(t('expectedOutputLabel'), props.case.testcase.outputPath, () => props.openFile?.(props.case.testcase.outputPath!))
						: <div
							className={`textarea-container expected-output-container ${props.customCheckerPath?.trim().toLowerCase().endsWith('.py') ? 'hidden' : ''
								}`}
						>
							{t('expectedOutputLabel')}
							<button type="button"
								className={`clipboard ${copied?.key === 'output' ? 'copy-success' : ''}`}
								onClick={() => copyToClipboard(output, 'output')}
								title={t(copied?.key === 'output' ? 'copiedToClipboard' : 'copy')}
							>
								{t(copied?.key === 'output' ? 'copiedToClipboard' : 'copy')}
							</button>
							<SampleTextarea
								className="selectable expected-textarea"
								onChange={handleOutputChange}
								readOnly={props.readonlyData}
								value={output}
							/>
						</div>}
				</section>

				{props.case.result != null && (
					<section className="case-section" aria-label={t('resultSection')}>
						<h4 className="case-section-title">{t('resultSection')}</h4>
						{result?.stdoutPath && fileReference(t('receivedOutputLabel'), result.stdoutPath, () => props.openFile?.(result.stdoutPath!))}
						{!result?.stdoutPath && <div className="textarea-container">
							{t('receivedOutputLabel')}
							<button type="button"
								className={`clipboard ${copied?.key === 'result' ? 'copy-success' : ''}`}
								onClick={() => copyToClipboard(resultText, 'result')}
								title={t(copied?.key === 'result' ? 'copiedToClipboard' : 'copy')}
							>
								{t(copied?.key === 'result' ? 'copiedToClipboard' : 'copy')}
							</button>
							{!props.readonlyData && !props.case.testcase.outputPath && !result?.stdoutPath && <div
								className="expectedoutput"
								onClick={() => {
									props.updateCase(id, input, resultText);
									props.notify(t('setAsExpectedOutput'));
								}}
								title={t('setAsExpectedOutput')}
							>
								{t('set')}
							</div>}
							<SampleTextarea
								className="selectable received-textarea"
								value={preview.text}
								readOnly
							/>
							{preview.truncated && (
								<small className="truncation-note">{t('previewTruncated')}</small>
							)}
						</div>}
						{result?.diff?.preview && !result.diff.isMatch && <div className="output-diff-preview">
							<div className="output-diff-head">
								<h4 className="case-section-title">{t('diffPreview')}</h4>
								<button type="button" className="btn btn-black" onClick={() => props.compare?.()}>{t('viewFullDiff')}</button>
							</div>
							<div className="output-diff-lines">
								{result.diff.lines.map((line, index) => <React.Fragment key={index}>
									{line.expected !== null && <div className="output-diff-line diff-removed" aria-label={t('expectedOutputLabel')}>
										{/* allow-any-unicode-next-line */}
										<span className="output-diff-line-number">{line.lineNumber}</span><span className="output-diff-sign">−</span><pre>{line.expected}</pre>
									</div>}
									{line.received !== null && <div className="output-diff-line diff-added" aria-label={t('receivedOutputLabel')}>
										<span className="output-diff-line-number">{line.lineNumber}</span><span className="output-diff-sign">+</span><pre>{line.received}</pre>
									</div>}
								</React.Fragment>)}
							</div>
							{result.diff.timedOut && <small className="truncation-note">{t('diffTimedOut')}</small>}
						</div>}
						{result?.diff && !result.diff.preview && !result.diff.isMatch && result.diff.tokenDiff.length > 0 && <div className="textarea-container">
							{t('outputDifference')}
							<div className="selectable received-textarea diff-view">
								{result.diff.tokenDiff.map((token, index) => token.token === '\n' ? <br key={index} /> : <span key={index} className={token.status === 'match' ? undefined : `diff-token-${token.status}`}>{token.token}</span>)}
							</div>
						</div>}
					</section>
				)}

				{(result?.signal || stderror || result?.stderrPath || result?.checkerRun) &&
					!running &&
					!checking && (
						<section className="case-section case-section-diagnostics" aria-label={t('diagnosticsSection')}>
							<h4 className="case-section-title">{t('diagnosticsSection')}</h4>
							{result?.signal && (
								<div className="textarea-container">
									{t('signalLabel')} <code>{result.signal}</code>
								</div>
							)}
							{result?.stderrPath && fileReference(t('stderrFile'), result.stderrPath, () => props.openFile?.(result.stderrPath!))}
							{!result?.stderrPath && stderror && stderror.length > 0 && (
								<div className="textarea-container">
									{t('standardError')}
									<SampleTextarea
										className="selectable stderror-textarea"
										value={stderrPreview.text}
										readOnly
									/>
									{stderrPreview.truncated && (
										<small className="truncation-note">{t('previewTruncated')}</small>
									)}
								</div>
							)}
							{result?.checkerRun && (
								<details className="checker-details">
									<summary>
										{t('checkerLog')}{result.checkerRun.verdict ? ` · ${result.checkerRun.verdict}` : ''}
									</summary>
									<div className="checker-details-body">
										<small>
											{t('checkerExitCode')}{' '}
											<code>
												{result.checkerRun.code !== null
													? result.checkerRun.code
													: result.checkerRun.signal || 'Terminated'}
											</code>
										</small>
										<small>{t('checkerOutput')}</small>
										<textarea
											className="selectable"
											readOnly
											value={truncatePreview(
												`STDOUT:\n${result.checkerRun.stdout}\n\nSTDERR:\n${result.checkerRun.stderr}`,
											).text}
										/>
										<small>{t('checkerInvocation')}</small>
										<textarea
											className="selectable checker-command"
											readOnly
											value={result.checkerRun.command}
										/>
										<small>
											{t('checkerDuration')}{' '}
											{result.checkerRun.code === null
												? 'Terminated'
												: `${result.checkerRun.time}ms`}
										</small>
									</div>
								</details>
							)}
						</section>
					)}
			</>
		</div>
	);

	return (
		<TestCaseCard
			fixedOrder={props.fixedOrder}
			detailsId={`case-details-${id}`}
			more={props.more}
			drag={props.drag}
			title={props.title ?? `TC ${props.num}`}
			state={state}
			verdict={checkerVerdict ? undefined : verdict}
			time={cardTime}
			failureText={checkerVerdict || failureText}
			minimized={minimized}
			toggle={() => setMinimized((value) => !value)}
			run={rerun}
			stop={props.stop}
		>
			{details}
			{props.explanationHtml && <div className="sample-explanation" data-i18n-ignore dangerouslySetInnerHTML={{ __html: props.explanationHtml }} />}
		</TestCaseCard>
	);
}
