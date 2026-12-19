import React, { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { progressPercent } from '../selectors';
import { StressFailureCommand } from '../../../types';

const truncate = (text: string): string =>
    text.length <= 100000 ? text : `[Truncated]\n${text.slice(0, 100000)}`;

/**
 * Stress-test configuration and progress. Owns no state: the parent keeps the
 * run id so late messages from a previous run can still be filtered out.
 */
export default function StressDialog(props: {
    generatorPath: string;
    stdPath: string;
    iterations: number;
    running: boolean;
    message: string | null;
    progress: { iteration: number; total: number };
    failure: StressFailureCommand | null;
    onPickGenerator: () => void;
    onPickStd: () => void;
    onIterationsChange: (value: number) => void;
    onStart: () => void;
    onStop: () => void;
    onClose: () => void;
    onCopyInstructions: () => void;
    onViewGeneratorExample: () => void;
}) {
    // Keep the text locally so the field can be emptied while retyping: the
    // controlled number would turn "" into 0 at once and refuse to clear.
    const [iterationsText, setIterationsText] = useState(String(props.iterations));
    useEffect(() => {
        setIterationsText(String(props.iterations));
    }, [props.iterations]);
    const changeIterations = (text: string) => {
        setIterationsText(text);
        if (text === '') { return; }
        const value = Number(text);
        if (Number.isFinite(value)) { props.onIterationsChange(value); }
    };

    const content = (
        <div className="stress-body">
            <p className="stress-hint">{t('stressDescription')}</p>
            <details className="stress-instructions selectable">
                <summary>{t('stressInstructions')}</summary>
                <div className="stress-example-actions">
                    <button
                        type="button"
                        className="btn btn-black"
                        onClick={props.onCopyInstructions}
                    >
                        {t('copy')}
                    </button>
                    <button
                        type="button"
                        className="btn btn-black"
                        onClick={props.onViewGeneratorExample}
                    >
                        {t('viewGeneratorExample')}
                    </button>
                </div>
                <ul>
                    <li>{t('generatorInputFormat')}</li>
                    <li>{t('generatorOutputFormat')}</li>
                    <li>{t('stdInputFormat')}</li>
                    <li>{t('stdOutputFormat')}</li>
                    <li>{t('targetInputFormat')}</li>
                </ul>
                <p className="stress-example-title">{t('generatorExampleTitle')}</p>
                <pre className="stress-example selectable">{t('generatorExample')}</pre>
            </details>
            <div className="stress-file-picker">
                <input
                    type="text"
                    readOnly
                    value={props.generatorPath}
                    placeholder={t('generatorPath')}
                    disabled={props.running}
                    aria-label={t('generatorPath')}
                />
                <button
                    type="button"
                    className="btn btn-black"
                    disabled={props.running}
                    onClick={props.onPickGenerator}
                >
                    {t('choose')}
                </button>
            </div>
            <div className="stress-file-picker">
                <input
                    type="text"
                    readOnly
                    value={props.stdPath}
                    placeholder={t('stdPath')}
                    disabled={props.running}
                    aria-label={t('stdPath')}
                />
                <button
                    type="button"
                    className="btn btn-black"
                    disabled={props.running}
                    onClick={props.onPickStd}
                >
                    {t('choose')}
                </button>
            </div>
            <div className="stress-actions">
                <label>
                    {t('iterations')}{' '}
                    <input
                        type="number"
                        min={0}
                        max={100000}
                        value={iterationsText}
                        disabled={props.running}
                        onChange={(event) => changeIterations(event.target.value)}
                        onBlur={() => {
                            if (iterationsText === '') {
                                setIterationsText(String(props.iterations));
                            }
                        }}
                    />
                </label>
                {props.running ? (
                    <button
                        type="button"
                        className="btn btn-red stress-run-button"
                        onClick={props.onStop}
                    >
                        {t('stopStress')}
                    </button>
                ) : (
                    <button
                        type="button"
                        className="btn btn-green stress-run-button"
                        onClick={props.onStart}
                    >
                        {t('startStress')}
                    </button>
                )}
            </div>
            {props.running && (
                <p className="stress-hint">{t('stressBackgroundHint')}</p>
            )}
            {props.message && (
                <div className="stress-status" role="status" aria-live="polite">
                    {props.running && (
                        <span className="stress-spinner" aria-label={t('stressRunning')}>
                            <i className="codicon codicon-loading" />
                        </span>
                    )}
                    <span>{props.message}</span>
                </div>
            )}
            {props.running && props.progress.total > 0 && (
                <div
                    className="stress-progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={props.progress.total}
                    aria-valuenow={props.progress.iteration}
                >
                    <div
                        className="stress-progress-bar"
                        style={{
                            width: `${progressPercent(props.progress.iteration, props.progress.total)}%`,
                        }}
                    />
                </div>
            )}
            {props.failure && (
                <div className="stress-counterexample">
                    <p className="stress-status">
                        {t('stressFound')} ({t('iterations')} {props.failure.iteration})
                    </p>
                    <div className="stress-counterexample-field">
                        <label>{t('inputLabel')}</label>
                        <textarea
                            className="selectable"
                            readOnly
                            value={props.failure.testcase.inputPath || truncate(props.failure.testcase.input)}
                        />
                    </div>
                    <div className="stress-counterexample-field">
                        <label>{t('expectedOutputLabel')}</label>
                        <textarea
                            className="selectable"
                            readOnly
                            value={props.failure.testcase.outputPath || truncate(props.failure.testcase.output)}
                        />
                    </div>
                    <div className="stress-counterexample-field">
                        <label>{t('receivedOutputLabel')}</label>
                        <textarea
                            className="selectable"
                            readOnly
                            value={truncate(props.failure.result.stdout)}
                        />
                    </div>
                    {props.failure.result.stderr && (
                        <div className="stress-counterexample-field">
                            <label>{t('standardError')}</label>
                            <textarea
                                className="selectable"
                                readOnly
                                value={truncate(props.failure.result.stderr)}
                            />
                        </div>
                    )}
                    {props.failure.result.diff && (
                        <p className="stress-hint">
                            {t('outputDifference')} {props.failure.result.diff.summary}
                        </p>
                    )}

                </div>
            )}
        </div>
    );

    const onClose = useRef(props.onClose);
    onClose.current = props.onClose;
    const closeButton = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        closeButton.current?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose.current();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    return (
        <div className="modal-backdrop">
            <div
                className="modal stress-modal selectable"
                role="dialog"
                aria-modal="true"
                aria-labelledby="stress-modal-title"
            >
                <div className="page-header">
                    <h2 id="stress-modal-title">{t('stressTesting')}</h2>
                    <button
                        type="button"
                        className="page-close"
                        title={t('close')}
                        aria-label={t('close')}
                        onClick={props.onClose}
                        ref={closeButton}
                    >
                        <i className="codicon codicon-close" aria-hidden="true"></i>
                    </button>
                </div>
                <hr />
                <div className="modal-body">{content}</div>
            </div>
        </div>
    );
}
