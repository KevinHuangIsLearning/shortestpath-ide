/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Share one lazy entry for the editor window's session controls. Separate
// entries split their common dependencies into additional startup chunks.
export { SessionChangesEditor } from '../../../sessionChanges/browser/sessionChangesEditor.js';
export { registerAgentsViewComposerControls } from '../../providers/agentsView/browser/agentsViewComposerControls.js';
