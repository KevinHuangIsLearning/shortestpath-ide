/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorCloudSandboxContribution } from '../../../../chat/browser/remoteAgentHost/remoteAgentHost.contribution.js';
import { onUnexpectedError } from '../../../../../../base/common/errors.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { CLOUD_SANDBOX_ON_DEMAND_ENVIRONMENT_ID } from '../../../../../../platform/agentHost/common/cloudSandboxAgentHost.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { getWorkbenchContribution, IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../../common/contributions.js';
import { ISessionPortsService } from '../../../common/sessionPorts.js';
import { CloudSandboxPortsProvider } from './cloudSandboxPorts.js';

/** Provides the forwarded ports of the cloud sandbox a chat of an editor window runs in. */
class EditorCloudSandboxPortsContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.editorCloudSandboxPorts';

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@ISessionPortsService portsService: ISessionPortsService,
	) {
		super();
		const sandbox = getWorkbenchContribution<EditorCloudSandboxContribution>(EditorCloudSandboxContribution.ID);
		void sandbox.sandboxSessions?.then(sessions => {
			if (!sessions || this._store.isDisposed) {
				return;
			}
			const provider = this._register(instantiationService.createInstance(CloudSandboxPortsProvider, (sessionResource, reader) => {
				const environmentId = sessions.getChatEnvironmentId(sessionResource, reader);
				return environmentId !== CLOUD_SANDBOX_ON_DEMAND_ENVIRONMENT_ID ? environmentId : undefined;
			}));
			this._register(portsService.registerProvider(provider));
		}).catch(onUnexpectedError);
	}
}

registerWorkbenchContribution2(EditorCloudSandboxPortsContribution.ID, EditorCloudSandboxPortsContribution, WorkbenchPhase.AfterRestored);
