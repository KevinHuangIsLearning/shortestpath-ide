/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '../../../../../../base/common/errors.js';
import { IDisposable } from '../../../../../../base/common/lifecycle.js';
import { autorun, observableValue } from '../../../../../../base/common/observable.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';

type RegisterControls = typeof import('../../../browser/editorWindow/editorWindowSessionControls.js').registerAgentsViewComposerControls;
const registerControls = observableValue<RegisterControls | undefined>('agentsViewComposerControls', undefined);

/** Both the provider and the first editor can request the controls. Only the provider owns their lifetime. */
export async function loadComposerControls(): Promise<void> {
	if (!registerControls.get()) {
		const controls = await import('../../../browser/editorWindow/editorWindowSessionControls.js');
		registerControls.set(controls.registerAgentsViewComposerControls, undefined);
	}
}

export function registerAgentsViewComposerControls(accessor: ServicesAccessor): IDisposable {
	const instantiationService = accessor.get(IInstantiationService);
	void loadComposerControls().catch(onUnexpectedError);
	// Releasing the provider during import cancels registration. Later acquisitions
	// can register synchronously once the module is available.
	return autorun(reader => {
		const register = registerControls.read(reader);
		if (register) {
			reader.store.add(instantiationService.invokeFunction(register));
		}
	});
}
