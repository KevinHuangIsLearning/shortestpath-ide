import React, { useCallback, useState } from 'react';
import { useMenuDismiss } from '../useMenuDismiss';
import { t } from '../i18n';

/**
 * Bottom action bar. Two rows: the occasional, deliberate actions (submit when
 * the problem has one, and stress testing) share the top row as equal secondary
 * buttons; run-all owns the bottom row at full width — it is the core action
 * and never shares a line or loses its label. The chevron opens compile and the
 * ONLINE_JUDGE switch upwards. The bar is a normal flex item at the end of the
 * shell, so the capsule status and the last testcase never hide behind it.
 */
export default function JudgeActionBar(props: {
	running: boolean;
	submitButton?: React.ReactNode;
	onlineJudgeEnv: boolean;
	onRunAll: () => void;
	onCompile: () => void;
	onStop: () => void;
	onStress: () => void;
	onToggleOnlineJudge: () => void;
}) {
	const [menuOpen, setMenuOpen] = useState(false);
	const closeMenu = useCallback(() => setMenuOpen(false), []);
	useMenuDismiss(closeMenu, '[data-run-menu-anchor]');
	const pick = (run: () => void) => {
		setMenuOpen(false);
		run();
	};

	return (
		<div className="actions" data-page-focus>
			<div className="actions-row actions-secondary-row">
				{props.submitButton}
				<button
					type="button"
					className="btn btn-black stress-open-button"
					onClick={props.onStress}
					title={t('stressTesting')}
				>
					<i className="codicon codicon-git-compare" aria-hidden="true" />{' '}
					<span className="action-text">{t('stressTesting')}</span>
				</button>
			</div>
			<div className="actions-row">
				{props.running ? (
					<button
						type="button"
						className="btn btn-orange stop-all-btn"
						onClick={props.onStop}
						title={t('stop')}
					>
						<span className="icon">
							<i className="codicon codicon-circle-slash" aria-hidden="true"></i>
						</span>{' '}
						<span className="action-text">{t('stop')}</span>
					</button>
				) : (
					<div className="split-btn">
						<button
							type="button"
							className="btn main-btn"
							onClick={props.onRunAll}
							title={t('runAll')}
						>
							<span className="icon">
								<i className="codicon codicon-run-above" aria-hidden="true"></i>
							</span>{' '}
							<span className="action-text">{t('runAll')}</span>
						</button>
						<button
							type="button"
							className="btn chevron-btn"
							title={t('moreActions')}
							aria-label={t('moreActions')}
							aria-haspopup="menu"
							aria-expanded={menuOpen}
							data-run-menu-anchor="true"
							onClick={() => setMenuOpen(open => !open)}
						>
							<span className="icon">
								<i className="codicon codicon-chevron-down" aria-hidden="true"></i>
							</span>
						</button>
					</div>
				)}
			</div>
			{menuOpen && (
				<div className="menu run-options-menu" role="menu" aria-label={t('moreActions')}>
					<button
						type="button"
						role="menuitem"
						className="btn btn-block"
						onClick={() => pick(props.onCompile)}
					>
						<i className="codicon codicon-tools" aria-hidden="true"></i>{' '}
						{t('compileOnly')}
					</button>
					<button
						type="button"
						role="menuitemcheckbox"
						aria-checked={props.onlineJudgeEnv}
						className="btn btn-block"
						onClick={() => props.onToggleOnlineJudge()}
					>
						<span className="menu-check" aria-hidden="true">
							{props.onlineJudgeEnv && <i className="codicon codicon-check"></i>}
						</span>
						<span className="oj-code">{t('setOnlineJudge')}</span>
					</button>
				</div>
			)}
		</div>
	);
}
