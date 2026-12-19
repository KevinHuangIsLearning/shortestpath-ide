/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatView, NewChatView } from './chatView.js';
import { DesktopChatViewFactory } from './desktopChatViewFactory.js';

/** The standalone Sessions window creates its initial grid synchronously. */
export class DefaultChatViewFactory extends DesktopChatViewFactory {
	protected override readonly views = { ChatView, NewChatView };
}
