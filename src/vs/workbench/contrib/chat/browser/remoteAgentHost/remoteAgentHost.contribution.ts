/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isWeb } from '../../../../../base/common/platform.js';
import { PolicyCategory } from '../../../../../base/common/policy.js';
import { AgentHostOpenOnWebAndMobileSettingId } from '../../../../../platform/agentHost/common/agentService.js';
import { CloudSandboxAutoConnectOnOpenSettingId, CloudSandboxPortForwardingEnabledSettingId, CloudSandboxSessionFeedEnabledSettingId, ICloudSandboxAgentHostService, ICloudSandboxApiService, ICloudSandboxDraftPreparationService } from '../../../../../platform/agentHost/common/cloudSandboxAgentHost.js';
import { IRemoteAgentHostService, RemoteAgentHostsEnabledSettingId, WorkspaceRemoteAgentHostsSettingId } from '../../../../../platform/agentHost/common/remoteAgentHostService.js';
import { AgentHostConfigurationSyncScope, ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../../platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IProductService } from '../../../../../platform/product/common/productService.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { IWorkbenchEnvironmentService } from '../../../../services/environment/common/environmentService.js';
import { CloudSandboxAgentHostService } from './cloudSandboxAgentHostService.js';
import { CloudSandboxApiService } from './cloudSandboxApiService.js';
import { CloudSandboxDraftPreparationService } from './cloudSandboxDraftPreparationService.js';
import { CloudSandboxModelCatalogService, ICloudSandboxModelCatalogService } from './cloudSandboxModels.js';
import { CloudSandboxTelemetryService, ICloudSandboxTelemetryService } from './cloudSandboxTelemetry.js';
import type { EditorCloudSandboxSessionContribution } from './editorCloudSandboxContribution.js';
import { EditorExtensionRemoteAgentHostsContribution } from './editorExtensionRemoteAgentHosts.js';
import './remoteAgentHostActivation.js';
// Keep services and commands available before loading the per-connection handlers.
import './cloudSandboxStartupError.js';
import '../agentSessions/agentHost/agentHostHookWarnings.js';
import '../agentSessions/agentHost/agentHostManagedPluginRetry.js';
import '../chatManagement/modelRoutersEditorInput.js';
import '../agentSessions/agentHost/agentHostLocalModelSupport.js';
import '../agentSessions/agentHost/agentHostSessionWorkingDirectorySynchronizer.js';
import '../agentSessions/agentHost/agentHostShellInitSynchronizer.js';
import '../agentSessions/agentHost/agentHostChatInputState.js';
import '../agentSessions/agentHost/customizationInstallationConfigurationService.js';
import './missionControlEnvironmentActions.js';
import { AgentHostDefaultCloneDirectorySettingId, AgentHostRemoteConnectionsSettingId, GitHubEnvironmentsEnabledSettingId, IMissionControlAvailabilityService, IMissionControlEnvironmentService, IMissionControlSharingService, IRemoteGitHubEnvironmentSharingService, MissionControlUseLocalCredentialsConfigKey, MissionControlUseLocalCredentialsSettingId } from '../../../../../platform/agentHost/common/missionControlEnvironment.js';
import { MissionControlEnvironmentService } from './missionControlEnvironmentService.js';
import { MissionControlSharingService } from './missionControlSharingService.js';
import { IRemoteAgentHostConnectionCustomizationService, RemoteAgentHostConnectionCustomizationService } from './remoteAgentHostConnectionCustomization.js';
import { IAgentHostAdvertisedAuthenticationResolver } from '../../../../../platform/agentHost/common/agentHostAdvertisedAuthentication.js';
import { RemoteAgentHostAuthenticationResolver } from './remoteAgentHostAuthenticationResolver.js';
import { MissionControlAvailabilityService } from './missionControlAvailabilityService.js';
import { RemoteGitHubEnvironmentSharingService } from './remoteGitHubEnvironmentSharingService.js';

class MissionControlContribution {
	static readonly ID = 'workbench.contrib.missionControl';
	constructor(
		@IMissionControlSharingService _sharingService: IMissionControlSharingService,
	) { }
}

registerSingleton(ICloudSandboxTelemetryService, CloudSandboxTelemetryService, InstantiationType.Delayed);
registerSingleton(ICloudSandboxApiService, CloudSandboxApiService, InstantiationType.Delayed);
registerSingleton(ICloudSandboxDraftPreparationService, CloudSandboxDraftPreparationService, InstantiationType.Delayed);
registerSingleton(ICloudSandboxModelCatalogService, CloudSandboxModelCatalogService, InstantiationType.Delayed);
registerSingleton(ICloudSandboxAgentHostService, CloudSandboxAgentHostService, InstantiationType.Delayed);
registerSingleton(IMissionControlEnvironmentService, MissionControlEnvironmentService, InstantiationType.Delayed);
registerSingleton(IMissionControlSharingService, MissionControlSharingService, InstantiationType.Delayed);
registerSingleton(IRemoteGitHubEnvironmentSharingService, RemoteGitHubEnvironmentSharingService, InstantiationType.Delayed);
registerSingleton(IMissionControlAvailabilityService, MissionControlAvailabilityService, InstantiationType.Delayed);
registerSingleton(IRemoteAgentHostConnectionCustomizationService, RemoteAgentHostConnectionCustomizationService, InstantiationType.Delayed);
registerSingleton(IAgentHostAdvertisedAuthenticationResolver, RemoteAgentHostAuthenticationResolver, InstantiationType.Delayed);

class RemoteAgentHostChatLoader extends Disposable {
	static readonly ID = 'workbench.contrib.remoteAgentHostContribution';

	constructor(
		@IRemoteAgentHostService hosts: IRemoteAgentHostService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		let pending: Promise<void> | undefined;
		const load = () => pending ??= import('./remoteAgentHostChatContribution.js').then(({ RemoteAgentHostContribution }) => {
			if (!this._store.isDisposed) {
				this._register(instantiationService.createInstance(RemoteAgentHostContribution));
				listener.dispose();
			}
		}).catch(error => {
			pending = undefined;
			throw error;
		});
		const listener = this._register(hosts.onWillConnect(event => event.waitUntil(load())));
		// An earlier contribution may already have started a connection during restore.
		if (hosts.connections.length || hosts.pendingConnections.length) {
			void load().catch(onUnexpectedError);
		}
	}
}

export class EditorCloudSandboxContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.editorCloudSandbox';

	readonly sandboxSessions: Promise<EditorCloudSandboxSessionContribution | undefined> | undefined;

	constructor(
		@IWorkbenchEnvironmentService environmentService: IWorkbenchEnvironmentService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IProductService productService: IProductService,
	) {
		super();
		// Check support before importing discovery and history replay. Server-web and
		// ShortestPath do not ship the GitHub authentication provider they require.
		const isServerWeb = isWeb && productService.embedderIdentifier === 'server-distro';
		if (!environmentService.isSessionsWindow && !isServerWeb && !productService.shortestPathVersion) {
			this.sandboxSessions = import('./editorCloudSandboxContribution.js').then(({ EditorCloudSandboxSessionContribution }) =>
				this._store.isDisposed ? undefined : this._register(instantiationService.createInstance(EditorCloudSandboxSessionContribution))
			).catch(error => {
				onUnexpectedError(error);
				return undefined;
			});
		}
	}
}

registerWorkbenchContribution2(RemoteAgentHostChatLoader.ID, RemoteAgentHostChatLoader, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(EditorCloudSandboxContribution.ID, EditorCloudSandboxContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(EditorExtensionRemoteAgentHostsContribution.ID, EditorExtensionRemoteAgentHostsContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(MissionControlContribution.ID, MissionControlContribution, WorkbenchPhase.AfterRestored);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	properties: {
		[AgentHostRemoteConnectionsSettingId]: {
			type: 'string',
			enum: ['devTunnel', 'githubEnvironment'],
			enumDescriptions: [
				localize('remoteConnections.devTunnel', "Allow remote connections through a secure Dev Tunnel from VS Code or a browser."),
				localize('remoteConnections.githubEnvironment', "Register this machine as a GitHub environment for remote agent access (preview). Remote clients receive trusted-owner access to sessions, tools, and workspace resources. Session actions are mirrored to GitHub for catalog and history storage. Conversation content is not end-to-end encrypted."),
			],
			description: localize('remoteConnections', "Choose the connection method used by Allow Remote Connections. Selecting a method in the Remote Connections menu updates this setting and enables sharing. Selecting Off disables sharing without changing the preferred method. Changing this setting directly turns sharing off."),
			default: 'devTunnel',
			scope: ConfigurationScope.APPLICATION,
			restricted: true,
			tags: ['preview', 'advanced'],
		},
		[RemoteAgentHostsEnabledSettingId]: {
			type: 'boolean',
			description: localize('chat.remoteAgentHosts.enabled', "Enable connecting to remote agent hosts."),
			default: true,
			scope: ConfigurationScope.APPLICATION,
			restricted: true,
			tags: ['experimental', 'advanced'],
		},
		[WorkspaceRemoteAgentHostsSettingId]: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					address: { type: 'string', description: localize('chat.workspaceRemoteAgentHosts.address', "The WebSocket address of the remote agent host (e.g. \"localhost:3000\").") },
					name: { type: 'string', description: localize('chat.workspaceRemoteAgentHosts.name', "A display name for this remote agent host.") },
					connectionToken: { type: 'string', description: localize('chat.workspaceRemoteAgentHosts.connectionToken', "An optional connection token for authenticating with the remote agent host.") },
				},
				required: ['address', 'name'],
			},
			markdownDescription: localize('chat.workspaceRemoteAgentHosts', "WebSocket remote agent hosts that editor windows connect to while this workspace is open. Their agents become available in Chat, and their sessions are listed there. Editor windows also connect to the hosts that extensions register, but not to the hosts in `#chat.remoteAgentHosts#`; those belong to the Agents window. Only applies in trusted workspaces; connected hosts receive your GitHub credentials, so only list hosts you trust."),
			default: [],
			scope: ConfigurationScope.WINDOW,
			restricted: true,
			tags: ['experimental', 'advanced'],
		},
		[GitHubEnvironmentsEnabledSettingId]: {
			type: 'boolean',
			description: localize('githubEnvironments.enabled', "Enable sharing this machine as a GitHub environment and discovering and connecting to your other shared machines through Mission Control."),
			default: true,
			scope: ConfigurationScope.APPLICATION,
			restricted: true,
			tags: ['preview', 'advanced'],
			experiment: { mode: 'auto' },
			policy: {
				name: 'ChatAgentHostGitHubEnvironments',
				category: PolicyCategory.InteractiveSession,
				minimumVersion: '1.144',
				value: policyData => policyData.chat_preview_features_enabled === false ? false : undefined,
				localization: {
					description: {
						key: 'githubEnvironments.enabled.policy',
						value: localize('githubEnvironments.enabled.policy', "Controls whether this machine can be shared as a GitHub environment and connect to other shared machines through Mission Control."),
					},
				},
			},
		},
		[AgentHostDefaultCloneDirectorySettingId]: {
			type: 'string',
			markdownDescription: localize('agentHost.defaultCloneDirectory', "Root folder for repositories cloned by remote clients when this machine is shared as a GitHub environment. Repositories are cloned into `<root>/<owner>/<repository>`. Use an absolute path or a path starting with `~` for the local user's home folder. The folder is created if needed. When empty, falls back to `#git.defaultCloneDirectory#`, then the home folder. Changes apply to future clones and do not move existing repositories."),
			default: '',
			scope: ConfigurationScope.APPLICATION_MACHINE,
			restricted: true,
			ignoreSync: true,
		},
		[MissionControlUseLocalCredentialsSettingId]: {
			type: 'boolean',
			description: localize('missionControl.useLocalCredentials', "Use this host's GitHub and Copilot credentials for Mission Control sessions, including repository operations and restored background work, instead of the remote client's credentials. Remote clients must still authenticate as the same GitHub account. Requests use the host account's permissions and usage allowance. Changing this setting disconnects existing Mission Control clients."),
			default: true,
			scope: ConfigurationScope.APPLICATION,
			restricted: true,
			tags: ['experimental', 'advanced'],
			ignoreSync: true,
			experiment: { mode: 'auto' },
			agentHost: { key: MissionControlUseLocalCredentialsConfigKey, scope: AgentHostConfigurationSyncScope.Local },
		},
		[CloudSandboxAutoConnectOnOpenSettingId]: {
			type: 'boolean',
			description: localize('chat.agentHost.cloudSandbox.autoConnectOnOpen', "Automatically connect to or wake a cloud sandbox environment in the background when opening or restoring its chat in the Agents Window. When disabled, connecting waits until you start composing or explicitly connect."),
			default: true,
			scope: ConfigurationScope.APPLICATION,
			tags: ['experimental', 'advanced'],
			experiment: { mode: 'auto' },
		},
		[CloudSandboxSessionFeedEnabledSettingId]: {
			type: 'boolean',
			description: localize('chat.agentHost.cloudSandbox.sessionFeed.enabled', "Try Mission Control push notifications to discover and refresh cloud sandbox sessions when enabled for your GitHub account. If unavailable, use normal polling without repeated connection attempts until the window reloads, the account changes, or this setting is toggled. When disabled, do not request feed credentials or open a feed connection; use normal polling only."),
			default: true,
			scope: ConfigurationScope.APPLICATION,
			tags: ['experimental', 'advanced'],
		},
		[CloudSandboxPortForwardingEnabledSettingId]: {
			type: 'boolean',
			description: localize('chat.agentHost.cloudSandbox.portForwarding.enabled', "Show a panel for forwarding ports of a cloud sandbox session to private URLs. Requires port forwarding to be enabled for your GitHub account."),
			default: false,
			scope: ConfigurationScope.APPLICATION,
			tags: ['experimental', 'advanced'],
			experiment: { mode: 'auto' },
		},
		[AgentHostOpenOnWebAndMobileSettingId]: {
			type: 'boolean',
			description: localize('chat.agentHost.openOnWebAndMobile.enabled', "Offer to continue an agent session on the web or in GitHub Mobile, from the session's context and More Actions menus and from the toolbar of its last response. Available for cloud sessions, for sessions of computers shared as GitHub environments and, while this computer can be shared as a GitHub environment, for its local sessions. Sessions of computers shared through dev tunnels can be continued on the web only."),
			default: false,
			scope: ConfigurationScope.APPLICATION,
			tags: ['experimental'],
			experiment: { mode: 'auto' },
		},
	},
});
