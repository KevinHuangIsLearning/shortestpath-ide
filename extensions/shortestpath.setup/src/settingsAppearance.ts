/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const settingsSwitchStyles = `
:root {
	--settings-switch-knob: var(--vscode-button-foreground, #fff);
	--settings-switch-off: color-mix(in srgb, var(--vscode-foreground) 22%, transparent);
	--settings-switch-on: var(--vscode-button-background, var(--vscode-focusBorder));
	--settings-switch-shadow: color-mix(in srgb, #000 22%, transparent);
	--settings-switch-focus: var(--vscode-focusBorder);
}
input[type="checkbox"] { appearance: none; -webkit-appearance: none; position: relative; display: inline-block; flex: none; width: 36px; height: 20px; min-height: 20px; margin: 0; padding: 0; border: 0; border-radius: var(--vscode-cornerRadius-circle, 999px); background: var(--settings-switch-off); cursor: pointer; vertical-align: middle; transition: background-color var(--settings-duration, 120ms) var(--settings-ease, cubic-bezier(.2, .8, .2, 1)); }
input[type="checkbox"]::before { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--settings-switch-knob); box-shadow: 0 1px 2px var(--settings-switch-shadow); transition: transform var(--settings-duration, 120ms) var(--settings-ease, cubic-bezier(.2, .8, .2, 1)); }
input[type="checkbox"]:checked { background: var(--settings-switch-on); }
input[type="checkbox"]:checked::before { transform: translateX(16px); }
input[type="checkbox"]:disabled { opacity: .45; cursor: default; }
input[type="checkbox"]:focus-visible { outline: 2px solid var(--settings-switch-focus); outline-offset: 2px; }
.toggle { display: inline-flex; align-items: center; justify-content: flex-end; justify-self: end; gap: 8px; min-height: 32px; width: fit-content; cursor: pointer; }
body.vscode-reduce-motion input[type="checkbox"], body.vscode-reduce-motion input[type="checkbox"]::before { transition: none; }
@media (prefers-reduced-motion: reduce) { input[type="checkbox"], input[type="checkbox"]::before { transition: none; } }
@media (forced-colors: active) { input[type="checkbox"] { background: Canvas; border: 1px solid ButtonText; } input[type="checkbox"]::before { background: ButtonText; } input[type="checkbox"]:checked { background: Highlight; } input[type="checkbox"]:checked::before { background: HighlightText; } }
`;
