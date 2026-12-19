/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import type { IssueReporterController } from './issueReporterController.js';

// Capture shortcuts need the current host even before the reporter UI has loaded.
const instances = new Set<IssueReporterController>();
const changed = new Emitter<void>();
export const onDidChangeInstances = changed.event;

export function registerIssueReporter(controller: IssueReporterController): IDisposable {
	instances.add(controller);
	return toDisposable(() => {
		instances.delete(controller);
		changed.fire();
	});
}

export function notifyIssueReporterChange(): void {
	changed.fire();
}

export function getIssueReporters(): Iterable<IssueReporterController> {
	return instances;
}

export function getLiveIssueReporter(): IssueReporterController | undefined {
	for (const controller of instances) {
		const input = controller.getInput();
		if (input && controller.getWizard()?.getPanel().contains(input.descriptionInput)) {
			return controller;
		}
	}
	return undefined;
}
