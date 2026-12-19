/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerEditorFeature } from '../../../../editor/common/editorFeatures.js';
import { registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IWorkbenchContribution, WorkbenchPhase, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { IChatSpeechToTextService } from './speechToText/chatSpeechToTextService.js';
import { registerConfigureSpeechInstructionsActions } from './actions/configureVoiceInstructionsAction.js';
import { ChatAgentRecommendation } from './actions/chatAgentRecommendationActions.js';
import { ChatContextContributions } from './actions/chatContext.js';
import { registerChatContextActions } from './actions/chatContextActions.js';
import { registerChatExecuteActions } from './actions/chatExecuteActions.js';
import { registerLanguageModelActions } from './actions/chatLanguageModelActions.js';
import { registerNewChatActions } from './actions/chatNewActions.js';
import { registerChatPluginActions } from './actions/chatPluginActions.js';
import { registerChatSpeechToTextActions } from './actions/chatSpeechToTextActions.js';
import { registerChatToolActions } from './actions/chatToolActions.js';
import { ChatReferenceAttachmentWidgetContribution } from './attachments/chatReferenceAttachmentWidget.contribution.js';
import { TranscriptContextAttachmentWidgetContribution } from './attachments/transcriptContextAttachmentWidget.contribution.js';
import { ChatEditingEditorAccessibility } from './chatEditing/chatEditingEditorAccessibility.js';
import { registerChatEditorActions } from './chatEditing/chatEditingEditorActions.js';
import { ChatEditingEditorContextKeys } from './chatEditing/chatEditingEditorContextKeys.js';
import { ChatEditingEditorOverlay } from './chatEditing/chatEditingEditorOverlay.js';
import { ChatInputBoxContentProvider } from './widget/input/editor/chatEditorInputContentProvider.js';
import { ChatInputSessionLinkProvider } from './widget/input/editor/chatInputSessionLinkProvider.js';
import { ChatSetupContribution, ChatTeardownContribution } from './chatSetup/chatSetupContributions.js';
import { ChatEntitlementSimulationContribution, SimulateChatEntitlementAction } from './chatSetup/chatEntitlementSimulation.js';
import { EditorSideChatProviderContribution } from './chatSideChatProvider.js';
import { ChatStatusBarEntry } from './chatStatus/chatStatusEntry.js';
import './widget/input/editor/agentHostQuestionAnswerCompletions.js';
import './widget/input/editor/chatInputCommandArgumentHint.js';
import './widget/input/editor/chatInputCompletions.js';
import './widget/input/editor/chatInputEditorHover.js';
import { ChatPasteProvidersFeature } from './widget/input/editor/chatPasteProviders.js';

/**
 * Forces the speech service to instantiate at startup so
 * it can publish the `chatSpeechToTextConfigured` context key that gates the
 * dictation (mic) button. Registered singletons are created lazily on first
 * access, so without this the key would never be set and the button never shows.
 */
class ChatSpeechToTextInitContribution implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.chatSpeechToTextInit';

	constructor(
		@IChatSpeechToTextService _chatSpeechToTextService: IChatSpeechToTextService,
	) {
		// Injecting the service is enough to construct it.
	}
}

registerEditorFeature(ChatInputBoxContentProvider);
registerEditorFeature(ChatInputSessionLinkProvider);
registerWorkbenchContribution2(ChatSpeechToTextInitContribution.ID, ChatSpeechToTextInitContribution, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(EditorSideChatProviderContribution.ID, EditorSideChatProviderContribution, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(ChatSetupContribution.ID, ChatSetupContribution, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(ChatEntitlementSimulationContribution.ID, ChatEntitlementSimulationContribution, WorkbenchPhase.AfterRestored);
registerAction2(SimulateChatEntitlementAction);
registerWorkbenchContribution2(ChatTeardownContribution.ID, ChatTeardownContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ChatStatusBarEntry.ID, ChatStatusBarEntry, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(ChatAgentRecommendation.ID, ChatAgentRecommendation, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(ChatEditingEditorAccessibility.ID, ChatEditingEditorAccessibility, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ChatEditingEditorOverlay.ID, ChatEditingEditorOverlay, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ChatEditingEditorContextKeys.ID, ChatEditingEditorContextKeys, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ChatContextContributions.ID, ChatContextContributions, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(ChatReferenceAttachmentWidgetContribution.ID, ChatReferenceAttachmentWidgetContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(TranscriptContextAttachmentWidgetContribution.ID, TranscriptContextAttachmentWidgetContribution, WorkbenchPhase.AfterRestored);
registerChatExecuteActions();
registerChatSpeechToTextActions();
registerConfigureSpeechInstructionsActions();
registerNewChatActions();
registerChatContextActions();
registerChatEditorActions();
registerChatToolActions();
registerLanguageModelActions();
registerChatPluginActions();
registerEditorFeature(ChatPasteProvidersFeature);
