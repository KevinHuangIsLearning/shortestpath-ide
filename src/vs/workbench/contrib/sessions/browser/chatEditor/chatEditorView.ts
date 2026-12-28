/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerContentDropTarget } from '../../../../browser/dnd.js';
import { $ } from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { autorun, derived, observableValue } from '../../../../../base/common/observable.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '../../../../../platform/instantiation/common/serviceCollection.js';
import { ActiveEditorContext } from '../../../../common/contextkeys.js';
import { IViewEditorView } from '../../../../browser/parts/editor/viewEditorRegistry.js';
import { IEditorPaneTitleMenu } from '../../../../browser/parts/editor/editor.js';
import { ChatWindowLayoutMode } from '../../../chatWindow/common/chatWindowLayout.js';
import { ChatEditorContent } from './chatEditorContent.js';
import { ISessionChatViewHost, SESSION_CHAT_VIEW_HOST_OPTIONS, SESSION_CHAT_VIEW_MINIMUM_WIDTH, SessionChatViewInputOnly } from './chatEditor.js';

/**
 * A chat as an editor: one chat, with the header of its session, as the chat part of a chat window shows its chats. It
 * brings its own title, the session header, at the top of its card, as the main window shows a session.
 */
export class ChatEditorView extends Disposable implements IViewEditorView {

	readonly element: HTMLElement;
	readonly sessionView: ChatEditorContent;
	readonly providesTitle = true;

	/** Whether the view shows: not while another editor of its group, as a tab, shows. */
	private readonly _visible = observableValue(this, true);

	/** Whether the view shows its title, the session header: not while its group shows its tabs, which show its actions. */
	private readonly _providedTitleVisible = observableValue(this, true);

	/** The session header drags the chat. */
	get dragHandle(): HTMLElement { return this.sessionView.headerElement; }

	/** The actions of the session header, which the tab bar of its group shows while the header hides; none without the header. */
	get titleMenu(): IEditorPaneTitleMenu | undefined { return this._showsHeader ? this.sessionView.titleMenu : undefined; }

	private readonly _showsHeader: boolean;

	private readonly _onDidChange = this._register(new Emitter<{ width: number; height: number } | undefined>());
	readonly onDidChange: Event<{ width: number; height: number } | undefined> = this._onDidChange.event;

	private readonly _inputOnly: SessionChatViewInputOnly;

	readonly minimumWidth = SESSION_CHAT_VIEW_MINIMUM_WIDTH;
	readonly maximumWidth = Number.POSITIVE_INFINITY;
	get minimumHeight(): number { return this._inputOnly.minimumHeight.get(); }
	get maximumHeight(): number { return this._inputOnly.maximumHeight.get(); }

	/** The services of the view's own scope, which what it shows is created with: disposed after it, see {@link dispose}. */
	private readonly _scopedServices = new DisposableStore();

	override dispose(): void {
		super.dispose();
		this._scopedServices.dispose();
	}

	constructor(
		host: ISessionChatViewHost | undefined,
		@IInstantiationService instantiationService: IInstantiationService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super();

		// Styled as the session views of the Agents window are, which show in its sessions part or in a window of their own.
		this.element = $('.session-chat-view-editor.sessions-window-host');
		// The chat takes what is dropped on it, such as files to attach; editors dropped on the edges of its part split it.
		this._register(registerContentDropTarget(this.element));
		// What its host opens on a drop, such as a session or chat that a chat window opens beside it
		if (host?.createDropTarget) {
			this._register(host.createDropTarget(this.element, () => host.content.get()?.chat.get().resource));
		}
		// The active editor, for what the chat shows, such as the checked entries of its Session Activity Bar, is the one of
		// its window's main part, as the main window's chat reads the one of its editor area.
		const scopedContextKeyService = this._scopedServices.add(contextKeyService.createScoped(this.element));
		const activeEditor = ActiveEditorContext.bindTo(scopedContextKeyService);
		this._register(autorun(reader => {
			const mainPart = host?.window.read(reader)?.mainPart;
			if (!mainPart) {
				activeEditor.reset();
				return;
			}
			const groupListener = reader.store.add(new MutableDisposable());
			const trackActiveGroup = () => {
				const update = () => activeEditor.set(mainPart.activeGroup.activeEditorPane?.getId() ?? null);
				groupListener.value = mainPart.activeGroup.onDidActiveEditorChange(update);
				update();
			};
			reader.store.add(mainPart.onDidChangeActiveGroup(trackActiveGroup));
			trackActiveGroup();
		}));
		const scopedInstantiationService = this._scopedServices.add(instantiationService.createChild(new ServiceCollection([IContextKeyService, scopedContextKeyService])));
		const hostOptions = host?.hostOptions ?? SESSION_CHAT_VIEW_HOST_OPTIONS;
		this._showsHeader = hostOptions.showHeader ?? true;
		const sessionView = this.sessionView = this._register(scopedInstantiationService.createInstance(ChatEditorContent, hostOptions));
		this.element.appendChild(sessionView.element);
		// Styled as the active session of the grid is.
		sessionView.element.classList.add('is-active');

		const window = derived(this, reader => host?.window.read(reader));
		this._inputOnly = this._register(new SessionChatViewInputOnly(sessionView, window));
		// The command center of the window names the session while the chat shows only its input, and the tabs of its group
		// name the chat while they show: its header hides.
		this._register(autorun(reader => sessionView.setHeaderHidden(this._inputOnly.shownInputOnly.read(reader) || !this._providedTitleVisible.read(reader))));
		this._register(autorun(reader => {
			this._inputOnly.minimumHeight.read(reader);
			this._inputOnly.maximumHeight.read(reader);
			this._onDidChange.fire(undefined);
		}));

		if (!host) {
			return;
		}
		// Without the chat, such as while its window shows only its main part, or while another editor beside it, as a tab,
		// shows, its view is hidden; as with what hosts it hidden, its Session Activity Bar can still show outside of it. Its
		// host sees it shown or hidden from the moment the view attaches, such as to mark its chat read only while it shows.
		this._register(autorun(reader => {
			const mode = host.window.read(reader)?.layoutMode.read(reader);
			const visible = mode !== ChatWindowLayoutMode.EditorOnly && this._visible.read(reader);
			sessionView.setVisible(visible, visible);
		}));
		this._register(host.attach(sessionView));
		this._register(autorun(reader => sessionView.setComposer(host.composer?.read(reader))));
		this._register(autorun(reader => sessionView.setContent(host.content.read(reader))));
		this._register(autorun(reader => sessionView.setActive(host.active.read(reader))));
	}

	layout(width: number, height: number, top: number, left: number): void {
		this.sessionView.layout(width, height, top, left);
		this._inputOnly.layout(height);
	}

	focus(): void {
		this.sessionView.focus();
	}

	/** Hides the chat while another editor of its group, as a tab, shows, and shows it again. */
	setVisible(visible: boolean): void {
		this._visible.set(visible, undefined);
	}

	setProvidedTitleVisible(visible: boolean): void {
		this._providedTitleVisible.set(visible, undefined);
	}

	/** Saves what the chat shows, such as where it is scrolled to, before its editor moves: the view where it moves to shows the same. */
	saveViewState(): void {
		this.sessionView.primaryChatView.get()?.saveViewState();
	}
}
