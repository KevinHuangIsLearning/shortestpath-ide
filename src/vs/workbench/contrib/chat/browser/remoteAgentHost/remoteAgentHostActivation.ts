/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../../base/common/event.js';
import { agentHostAuthority } from '../../../../../platform/agentHost/common/agentHostUri.js';
import { IRemoteAgentHostService, RemoteAgentHostConnectionStatus, getEntryAddress } from '../../../../../platform/agentHost/common/remoteAgentHostService.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { ChatSessionsExtensions, IAsyncChatSessionActivationRegistry } from '../../common/chatSessionsService.js';
import { findRemoteAgentHostSessionTypeAuthority, isRemoteAgentHostSessionType, remoteAgentHostSessionTypeId } from '../../../../../platform/agentHost/common/agentHostSessionType.js';

Registry.as<IAsyncChatSessionActivationRegistry>(ChatSessionsExtensions.AsyncActivation).register({
	matchSessionType: sessionType => isRemoteAgentHostSessionType(sessionType),
	waitForActivation: waitForRemoteAgentHostActivation,
});

async function waitForRemoteAgentHostActivation(accessor: ServicesAccessor, sessionType: string): Promise<boolean> {
	const remoteAgentHostService = accessor.get(IRemoteAgentHostService);
	const address = getAddressForSessionType(sessionType, remoteAgentHostService);
	if (!address) {
		return false;
	}

	while (true) {
		const connection = remoteAgentHostService.getConnection(address);
		if (connection) {
			const rootState = connection.rootState.value;
			if (rootState instanceof Error) {
				return false;
			}
			if (rootState) {
				const authority = agentHostAuthority(address);
				return rootState.agents.some(agent => remoteAgentHostSessionTypeId(authority, agent.provider) === sessionType);
			}

			await Promise.race([
				Event.toPromise(connection.rootState.onDidChange),
				Event.toPromise(remoteAgentHostService.onDidChangeConnections),
			]);
			continue;
		}

		const connectionInfo = remoteAgentHostService.connections.find(connection => connection.address === address);
		if (connectionInfo
			&& !RemoteAgentHostConnectionStatus.isConnecting(connectionInfo.status)
			&& !RemoteAgentHostConnectionStatus.isReconnecting(connectionInfo.status)) {
			return false;
		}

		if (!connectionInfo && !remoteAgentHostService.configuredEntries.some(entry => getEntryAddress(entry) === address)) {
			return false;
		}

		await Event.toPromise(remoteAgentHostService.onDidChangeConnections);
	}
}

function getAddressForSessionType(sessionType: string, remoteAgentHostService: IRemoteAgentHostService): string | undefined {
	const authorities = new Map<string, string>();
	for (const connection of remoteAgentHostService.connections) {
		authorities.set(agentHostAuthority(connection.address), connection.address);
	}
	for (const entry of remoteAgentHostService.configuredEntries) {
		const address = getEntryAddress(entry);
		authorities.set(agentHostAuthority(address), address);
	}

	const authority = findRemoteAgentHostSessionTypeAuthority(sessionType, authorities.keys());
	return authority ? authorities.get(authority) : undefined;
}
