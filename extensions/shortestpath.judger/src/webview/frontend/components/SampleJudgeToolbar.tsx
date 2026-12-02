import React, { useState } from 'react';
import { t } from '../i18n';
import { useMenuDismiss } from '../useMenuDismiss';

/** Problem-page controls share the sample heading rather than sidebar chrome. */
export default function SampleJudgeToolbar(props: {
	busy: boolean;
	onRun(): void;
	onStop(): void;
	onAdd(): void;
	onImport(source: 'zip' | 'files' | 'folder' | 'json'): void;
	onStress(): void;
	onCompile(): void;
}) {
	const [open, setOpen] = useState(false);
	useMenuDismiss(() => setOpen(false), '[data-sample-judge-menu]');
	const action = (run: () => void) => { setOpen(false); run(); };
	return <div className="sample-judge-toolbar">
		<h2>{t('samples')}</h2>
		<div className="sample-judge-actions">
			<button type="button" className={`btn ${props.busy ? 'btn-orange' : 'btn-green'} sample-run-all`} title={t(props.busy ? 'stop' : 'runAll')} onClick={props.busy ? props.onStop : props.onRun}>
				<i className={`codicon codicon-${props.busy ? 'debug-stop' : 'play'}`} aria-hidden="true" />
				<span>{t(props.busy ? 'stop' : 'runAll')}</span>
			</button>
			<button type="button" className="btn btn-black icon-btn" title={t('newTestcase')} aria-label={t('newTestcase')} onClick={props.onAdd} disabled={props.busy}>
				<i className="codicon codicon-add" aria-hidden="true" />
			</button>
			<button type="button" className="btn btn-black icon-btn" title={t('moreActions')} aria-label={t('moreActions')} aria-expanded={open} data-sample-judge-menu onClick={() => setOpen(value => !value)}>
				<i className="codicon codicon-ellipsis" aria-hidden="true" />
			</button>
			{open && <div className="menu sample-judge-menu" role="menu" data-sample-judge-menu>
				{(['zip', 'files', 'folder', 'json'] as const).map(source => <button key={source} type="button" className="btn btn-black btn-block" disabled={props.busy} onClick={() => action(() => props.onImport(source))}>{t(({ zip: 'fromZip', files: 'fromFiles', folder: 'fromFolder', json: 'importJsonTestcases' })[source])}</button>)}
				<button type="button" className="btn btn-black btn-block" onClick={() => action(props.onStress)}>{t('stressTesting')}</button>
				<button type="button" className="btn btn-black btn-block" disabled={props.busy} onClick={() => action(props.onCompile)}>{t('compileOnly')}</button>
			</div>}
		</div>
	</div>;
}
