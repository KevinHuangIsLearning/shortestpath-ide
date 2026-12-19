import React from 'react';
import { progressPercent, TaskKind } from '../selectors';

/**
 * Current task, shown as a floating capsule at the bottom-left of the panel.
 * There is no permanent status bar: idle renders nothing, and the ONLINE_JUDGE
 * switch lives in the run-all menu next to the other run options.
 *
 * Embedded problem pages keep the in-flow notice for the antivirus hint that
 * outlives a run.
 */
export default function TaskStatusBar(props: {
	task: TaskKind;
	label: string;
	progress?: { value: number; total: number } | null;
	warning?: React.ReactNode;
	embedded?: boolean;
}) {
	const busy = props.task !== 'idle';
	if (props.embedded) {
		return props.warning
			? <div className="judge-status" data-page-focus>{props.warning}</div>
			: null;
	}
	if (!busy && !props.warning) { return null; }

	return (
		<div className="judge-status judge-status-capsule" data-page-focus>
			{busy && (
				<div className="task-line" role="status" aria-live="polite">
					<span className="task-spinner" aria-hidden="true">
						<i className="codicon codicon-loading" />
					</span>
					<span className="task-label">{props.label}</span>
				</div>
			)}
			{props.progress && (
				<div
					className="stress-progress-track"
					role="progressbar"
					aria-valuemin={0}
					aria-valuemax={props.progress.total}
					aria-valuenow={props.progress.value}
				>
					<div
						className="stress-progress-bar"
						style={{
							width: `${progressPercent(props.progress.value, props.progress.total)}%`,
						}}
					/>
				</div>
			)}
			{props.warning}
		</div>
	);
}
