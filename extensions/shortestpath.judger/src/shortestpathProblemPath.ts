/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';

export type ShortestPathImportContext = {
	ref: string;
	topic: { slug: string; title: string };
};

/** Fixed workspace-relative C++ paths for supported ShortestPath pages. */
export function getShortestPathProblemPath(problemUrl: string, title: string, prefix = '', includeCategory = true, developmentOrigin?: string, context?: ShortestPathImportContext): string | undefined {
	let url: URL;
	try { url = new URL(problemUrl); } catch { return undefined; }
	const isDevelopmentOrigin = url.origin === developmentOrigin && ['http:', 'https:'].includes(url.protocol)
		&& ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
	if (url.origin !== 'https://shortestpath.cn' && !isDevelopmentOrigin) { return undefined; }
	// New page URLs identify problems by ID; the bridge carries their logical location.
	const refParts = typeof context?.ref === 'string' ? context.ref.split('/') : [];
	if (refParts.length !== 3 || !refParts.every(part => part.trim())) { return undefined; }
	let directories: string[];
	const label = refParts[2];
	if (refParts[0] === 'contest') {
		directories = ['contest', refParts[1]];
	} else if (refParts[0] === 'upsolving' && refParts[1] === 'id' && /^[1-9]\d*$/.test(label)) {
		directories = ['upsolving'];
	} else if (['found', 'adv', 'chal', 'past'].includes(refParts[1])) {
		const topic = typeof context?.topic?.slug === 'string' && context.topic.slug.trim()
			|| typeof context?.topic?.title === 'string' && context.topic.title.trim() || refParts[0];
		directories = includeCategory ? [topic, refParts[1]] : [topic];
	} else {
		return undefined;
	}
	const prefixDirectories = prefix.trim().split(/[/\\]/).filter(Boolean).map(fileComponent);
	return path.join(...prefixDirectories, ...directories.map(fileComponent), `${fileComponent(label)}_${fileComponent(title)}.cpp`);
}

// Keep Chinese and spaces, replacing only characters unusable on Windows/macOS.
function fileComponent(value: string): string {
	const component = value.replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g, '_').replace(/[ .]+$/, '') || '_';
	return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(component) ? `_${component}` : component;
}
