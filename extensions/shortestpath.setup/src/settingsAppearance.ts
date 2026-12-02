/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const settingsSwitchStyles = `
input[type="checkbox"] { appearance: none; -webkit-appearance: none; position: relative; display: inline-block; flex: none; width: 36px; height: 20px; min-height: 20px; margin: 0; padding: 0; border: 1px solid var(--vscode-checkbox-border, var(--vscode-input-border, transparent)); border-radius: var(--vscode-cornerRadius-circle, 999px); background: color-mix(in srgb, var(--vscode-foreground) 24%, transparent); cursor: pointer; vertical-align: middle; transition: background-color var(--settings-feedback-duration, 120ms) var(--settings-ease, cubic-bezier(.2, .8, .2, 1)); }
input[type="checkbox"]::before { content: ''; position: absolute; width: 16px; height: 16px; left: 1px; top: 1px; border-radius: 50%; background: var(--vscode-button-foreground, #fff); box-shadow: 0 1px 2px #0003; transition: transform var(--settings-feedback-duration, 120ms) var(--settings-ease, cubic-bezier(.2, .8, .2, 1)); }
input[type="checkbox"]:checked { background: var(--vscode-button-background, var(--vscode-focusBorder)); border-color: transparent; }
input[type="checkbox"]:checked::before { transform: translateX(16px); }
input[type="checkbox"]:disabled { opacity: .45; cursor: default; }
input[type="checkbox"]:focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 3px; }
.toggle { display: inline-flex; align-items: center; justify-self: end; gap: 8px; min-height: 30px; width: fit-content; cursor: pointer; }
body.vscode-reduce-motion input[type="checkbox"], body.vscode-reduce-motion input[type="checkbox"]::before { transition: none; }
@media (prefers-reduced-motion: reduce) { input[type="checkbox"], input[type="checkbox"]::before { transition: none; } }
@media (forced-colors: active) { input[type="checkbox"] { background: Canvas; border-color: ButtonText; } input[type="checkbox"]::before { background: ButtonText; } input[type="checkbox"]:checked { background: Highlight; } input[type="checkbox"]:checked::before { background: HighlightText; } }
`;
