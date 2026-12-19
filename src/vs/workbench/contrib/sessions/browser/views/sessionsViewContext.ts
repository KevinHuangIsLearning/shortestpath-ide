/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { localize2 } from '../../../../../nls.js';
import { ContextKeyExpr, ContextKeyExpression, IContextKeyService, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';
import { createDecorator, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { FocusedViewContext } from '../../../../common/contextkeys.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { ChatViewId } from '../../../chat/browser/chat.js';
import { ChatContextKeys } from '../../../chat/common/actions/chatContextKeys.js';
import { SessionsGrouping, SessionsSorting } from './sessionsListCommon.js';
import type { SessionsView } from './sessionsView.js';

export const SessionsViewId = 'sessions.workbench.view.sessionsView';

/** Whether Group by Workspace separates groups and workspaces for a user who has not chosen. */
export const DEFAULT_SEPARATE_GROUPS_AND_WORKSPACES = false;

export const ISessionsViewLocator = createDecorator<ISessionsViewLocator>('sessionsViewLocator');

/** Knows the Sessions views that a host, such as another view, embeds instead of registering them with {@link SessionsViewId}. */
export interface ISessionsViewLocator {
	readonly _serviceBrand: undefined;

	/** Fires as an embedded Sessions view registers or goes. */
	readonly onDidChange: Event<void>;

	/** Registers an embedded Sessions view; the latest registered view is the active one. */
	register(view: SessionsView): IDisposable;

	getEmbeddedView(): SessionsView | undefined;
}

export class SessionsViewLocator implements ISessionsViewLocator {

	declare readonly _serviceBrand: undefined;

	private readonly views: SessionsView[] = [];

	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange = this._onDidChange.event;

	register(view: SessionsView): IDisposable {
		this.views.push(view);
		this._onDidChange.fire();
		return toDisposable(() => {
			const index = this.views.indexOf(view);
			if (index >= 0) {
				this.views.splice(index, 1);
				this._onDidChange.fire();
			}
		});
	}

	getEmbeddedView(): SessionsView | undefined {
		return this.views[this.views.length - 1];
	}
}

registerSingleton(ISessionsViewLocator, SessionsViewLocator, InstantiationType.Delayed);

/**
 * Resolves the Sessions view that the actions of the sessions list act on: the view of {@link SessionsViewId}, or else the one that a host embeds.
 * It takes its services now, so that the returned function can be called after the accessor is no longer valid.
 */
export function getSessionsViewResolver(accessor: ServicesAccessor): () => SessionsView | undefined {
	const viewsService = accessor.get(IViewsService);
	const locator = accessor.get(ISessionsViewLocator);
	return () => viewsService.getViewWithId<SessionsView>(SessionsViewId) ?? locator?.getEmbeddedView();
}

/**
 * The Sessions view to act on: the view registered with its id, opened as a view is so that it shows, else the view that a host
 * embeds. A registered view whose container is not created yet is not instantiated, so only opening it tells it from none.
 */
export async function openSessionsView(viewsService: IViewsService, locator: ISessionsViewLocator | undefined): Promise<SessionsView | undefined> {
	return await viewsService.openView<SessionsView>(SessionsViewId) ?? locator?.getEmbeddedView();
}

export function getActiveSessionsView(accessor: ServicesAccessor): SessionsView | undefined {
	return getSessionsViewResolver(accessor)();
}

/** Whether the window shows the Sessions view of an editor window, wherever it shows: in the Agents view or in the Chat view. */
export const EditorWindowSessionsContext = new RawContextKey<boolean>('editorWindowSessions', false);

/**
 * Whether the editor window has a Sessions view that offers Inbox, such as the one the Chat view embeds: the window-wide state,
 * as the Command Palette needs it wherever the focus is, which the view's own groupings do not tell outside the view.
 */
export const EditorWindowSessionsViewOffersInboxContext = new RawContextKey<boolean>('editorWindowSessionsViewOffersInbox', false);

/** Whether the focus is inside a Sessions view: set on the view's own scope, so it holds wherever the view is embedded. */
export const InSessionsViewContext = new RawContextKey<boolean>('inSessionsView', false);

/** The focus is in a Sessions view, whether it is the view of {@link SessionsViewId} or one that a host embeds. */
export const SessionsViewFocusedContext = ContextKeyExpr.or(FocusedViewContext.isEqualTo(SessionsViewId), InSessionsViewContext.isEqualTo(true))!;

export const SessionsViewGroupingContext = new RawContextKey<string>('sessionsViewPane.grouping', SessionsGrouping.Workspace);
export const SessionsViewSortingContext = new RawContextKey<string>('sessionsViewPane.sorting', SessionsSorting.Created);
/** The `when` of the actions of the shared sessions list in the title of the Chat view. */
export const ChatViewSessionsListTitleContext = ContextKeyExpr.and(ContextKeyExpr.equals('view', ChatViewId), ChatContextKeys.chatViewSessionsListTitle)!;
export const SessionsViewCompactContext = new RawContextKey<boolean>('sessionsViewPane.compact', false);
/** Whether Group by Workspace lists the custom groups and the workspaces under headers of their own, as the user chose. */
export const SessionsViewSeparateGroupsAndWorkspacesContext = new RawContextKey<boolean>('sessionsViewPane.separateGroupsAndWorkspaces', DEFAULT_SEPARATE_GROUPS_AND_WORKSPACES);
/** The label of the option of Group by Workspace that lists the custom groups and the workspaces under headers of their own. */
export const SEPARATE_GROUPS_AND_WORKSPACES_LABEL = localize2('separateGroupsAndWorkspaces', "Separate Groups and Workspaces");
export const IsWorkspaceGroupCappedContext = new RawContextKey<boolean>('sessionsViewPane.workspaceGroupCapped', true);
/** The groupings a Sessions view offers by default, as the Agents window's does: all of them. */
export const DEFAULT_SESSIONS_GROUPINGS: readonly SessionsGrouping[] = Object.values(SessionsGrouping);

/**
 * Per grouping, the context key that says whether the Sessions view does not offer it. Where no Sessions view binds them,
 * such as in the Command Palette outside one, a view offers {@link DEFAULT_SESSIONS_GROUPINGS}.
 */
const groupingUnavailableContexts = new Map(Object.values(SessionsGrouping).map(grouping => [grouping, new RawContextKey<boolean>(`sessionsViewPane.groupingUnavailable.${grouping}`, false)]));

/** Whether the Sessions view offers `grouping`, such as in its Grouping menu. */
export function sessionsViewOffersGrouping(grouping: SessionsGrouping): ContextKeyExpression {
	return groupingUnavailableContexts.get(grouping)!.negate();
}

/** Binds in `contextKeyService` that a Sessions view offers the `offered` groupings, and no others. */
export function bindSessionsViewGroupings(contextKeyService: IContextKeyService, offered: readonly SessionsGrouping[]): void {
	for (const [grouping, context] of groupingUnavailableContexts) {
		context.bindTo(contextKeyService).set(!offered.includes(grouping));
	}
}
