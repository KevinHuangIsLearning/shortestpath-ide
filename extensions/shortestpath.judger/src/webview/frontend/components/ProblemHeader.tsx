import React, { useCallback, useRef, useState } from 'react';
import { t } from '../i18n';
import { useMenuDismiss } from '../useMenuDismiss';
import { formatDuration } from '../selectors';
import { menuLayout } from '../caseMenuLayout';

/**
 * Problem title bar. Stays outside the scrolling region: the title may wrap, the
 * action cluster never gets pushed off screen. The AC completion control sits in
 * the title row so marking a problem costs no extra row.
 */
export default function ProblemHeader(props: {
    name: string;
    href?: string;
    onOpenUrl?: (url: string) => void;
    timeSpentMs?: number;
    canMarkAccepted?: boolean;
    accepted: boolean;
    partialAccepted?: boolean;
    onMarkAccepted?: () => void;
    onSetCompletion?: (completion: 'none' | 'partial' | 'accepted') => void;
    auxOpen: boolean;
    onToggleAux: () => void;
    children?: React.ReactNode;
}) {
    const [completionOpen, setCompletionOpen] = useState(false);
    const completionButton = useRef<HTMLButtonElement>(null);
    const [completionPos, setCompletionPos] = useState<React.CSSProperties | null>(null);
    const closeCompletion = useCallback(() => setCompletionOpen(false), []);
    useMenuDismiss(closeCompletion, '[data-completion-anchor]');
    const toggleCompletion = () => {
        if (completionOpen) { setCompletionOpen(false); return; }
        const rect = completionButton.current?.getBoundingClientRect();
        if (rect) {
            setCompletionPos(menuLayout(
                { right: rect.right, top: rect.top, bottom: rect.bottom },
                window.innerWidth,
                window.innerHeight,
                190,
            ));
        }
        setCompletionOpen(true);
    };
    const pick = (completion: 'none' | 'partial' | 'accepted') => {
        setCompletionOpen(false);
        if (completion === 'accepted') { props.onMarkAccepted?.(); }
        else { props.onSetCompletion?.(completion); }
    };

    return (
        <header className="judge-header">
            <div className="problem-title-row">
                <span className="problem-name">
                    <span className="problem-name-text">
                        {props.href ? (
                            <a href={props.href} onClick={event => {
                                event.preventDefault();
                                props.onOpenUrl?.(event.currentTarget.href);
                            }} onAuxClick={event => {
                                if (event.button === 1) {
                                    event.preventDefault();
                                    props.onOpenUrl?.(event.currentTarget.href);
                                }
                            }}>{props.name}</a>
                        ) : (
                            props.name
                        )}
                    </span>
                    {props.canMarkAccepted === false && props.accepted && <span className="problem-accepted-indicator">AC</span>}
                    <span className="problem-name-popup" role="tooltip">{props.name}</span>
                </span>
            </div>
            <div className="problem-meta-row">
                <small className="problem-timer" title={t('timeSpent')}>
                    {props.timeSpentMs === undefined ? '--:--' : formatDuration(props.timeSpentMs)}
                </small>
                <span className="problem-header-controls">
                    {props.canMarkAccepted !== false && props.onMarkAccepted && (
                        <span className="problem-completion">
                            <button
                                type="button"
                                className={`btn btn-black completion-btn${props.accepted ? ' is-accepted' : props.partialAccepted ? ' is-partial' : ''}`}
                                title={t('completionStatus')}
                                aria-expanded={completionOpen}
                                aria-controls="problem-completion-menu"
                                data-completion-anchor="true"
                                ref={completionButton}
                                onClick={toggleCompletion}
                            >
                                {props.accepted && <i className="codicon codicon-check" aria-hidden="true" />}
                                <span>{props.accepted ? 'AC' : props.partialAccepted ? t('partialAccepted') : t('markAccepted')}</span>
                                <i className="codicon codicon-chevron-down" aria-hidden="true" />
                            </button>
                            {completionOpen && (
                                <span
                                    id="problem-completion-menu"
                                    className="menu problem-completion-menu"
                                    role="group"
                                    aria-label={t('completionStatus')}
                                    style={completionPos ?? undefined}
                                >
                                    <button type="button" className="btn btn-block" aria-pressed={props.accepted}
                                        title={t('markAccepted')} onClick={() => pick('accepted')}>AC</button>
                                    {props.onSetCompletion && (
                                        <button type="button" className="btn btn-block" aria-pressed={props.partialAccepted === true && !props.accepted}
                                            title={t('markPartialAccepted')} onClick={() => pick('partial')}>{t('partialAccepted')}</button>
                                    )}
                                    {props.onSetCompletion && (props.accepted || props.partialAccepted) && (
                                        <button type="button" className="btn btn-block" onClick={() => pick('none')}>
                                            {props.accepted ? t('cancelAccepted') : t('cancelPartialAccepted')}
                                        </button>
                                    )}
                                </span>
                            )}
                        </span>
                    )}
                    <button
                        type="button"
                        className={`btn btn-black icon-btn${props.auxOpen ? ' is-active' : ''}`}
                        title={t('auxMenu')}
                        aria-label={t('auxMenu')}
                        aria-expanded={props.auxOpen}
                        data-aux-menu-anchor="true"
                        onClick={props.onToggleAux}
                    >
                        <i className="codicon codicon-ellipsis" aria-hidden="true" />
                    </button>
                </span>
            </div>
            {props.children}
        </header>
    );
}
