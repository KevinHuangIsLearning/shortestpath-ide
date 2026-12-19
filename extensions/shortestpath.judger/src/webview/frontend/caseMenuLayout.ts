/*---------------------------------------------------------------------------------------------
 * Part of ShortestPath Judger. Licensed under GPL-3.0-or-later.
 *--------------------------------------------------------------------------------------------*/

export type MenuAnchor = { right: number; top: number; bottom: number };

/**
 * One placement recipe for every menu drawn in viewport coordinates: anchor to
 * the button's right edge, keep the whole menu inside the panel on both sides,
 * and flip upward when there is more room above. The menu's width is clamped to
 * the viewport so a narrow side bar never pushes it off the left edge.
 */
export function menuLayout(
	anchor: MenuAnchor,
	viewportWidth: number,
	viewportHeight: number,
	preferredWidth = 240,
): React.CSSProperties {
	const margin = Math.min(8, viewportWidth / 2, viewportHeight / 2);
	const width = Math.min(preferredWidth, Math.max(0, viewportWidth - margin * 2));
	const left = Math.max(margin, Math.min(anchor.right - width, viewportWidth - width - margin));
	const opensUp = anchor.top > viewportHeight / 2;
	const edge = Math.max(margin, Math.min(opensUp ? viewportHeight - anchor.top + 4 : anchor.bottom + 4, viewportHeight - margin));
	return {
		position: 'fixed',
		left,
		width,
		maxHeight: Math.max(0, viewportHeight - edge - margin),
		overflowY: 'auto',
		...(opensUp ? { bottom: edge } : { top: edge }),
	};
}

/** A testcase card's menu is 240px wide where the panel allows it. */
export function caseMenuLayout(anchor: MenuAnchor, viewportWidth: number, viewportHeight: number): React.CSSProperties {
	return menuLayout(anchor, viewportWidth, viewportHeight, 240);
}
