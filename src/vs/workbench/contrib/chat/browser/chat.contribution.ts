/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './chatDefaultPresentation.contribution.js';
import './planAwareness/chatPlanAwareness.contribution.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { Event } from '../../../../base/common/event.js';
import { IQuickChatService } from './chat.js';
import { IChatResponseFileChangesService } from './chatResponseFileChangesService.js';
import { EditorChatResponseFileChangesService } from './editorChatResponseFileChangesService.js';

registerSingleton(IChatResponseFileChangesService, EditorChatResponseFileChangesService, InstantiationType.Delayed);

// Some editor contributions query Quick Chat even when its UI is disabled.
class DisabledQuickChatService implements IQuickChatService {
	declare readonly _serviceBrand: undefined;
	readonly onDidClose = Event.None;
	readonly enabled = false;
	readonly focused = false;
	toggle(): void { }
	focus(): void { }
	open(): void { }
	close(): void { }
	openInChatView(): void { }
}

registerSingleton(IQuickChatService, DisabledQuickChatService, InstantiationType.Delayed);
