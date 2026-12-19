/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';
import { expandLocalHeaders } from './localHeaders';

/** Read unsaved editor contents before falling back to files on disk. */
export function sourceFreopenTargets(sourcePath: string, documents: readonly { fileName: string; getText(): string }[]): FreopenTarget[] {
	if (!/\.(c|cc|cpp|cxx)$/i.test(sourcePath)) { return []; }
	const read = (file: string) => {
		const resolved = path.resolve(file);
		return documents.find(document => path.resolve(document.fileName) === resolved)?.getText() ?? fs.readFileSync(file, 'utf8');
	};
	try {
		const source = read(sourcePath);
		// Without a quoted include, no local header can supply a call.
		if (!source.includes('"')) { return freopenTargets(source); }
		try { return freopenTargets(expandLocalHeaders(sourcePath, source, read)); }
		catch { return freopenTargets(source); }
	} catch { return []; }
}

export interface FreopenTarget {
	stream: 'stdin' | 'stdout' | 'unknown';
	fileName?: string;
}

/** Read call arguments without treating nested expressions or comments as filenames. */
export function freopenTargets(source: string): FreopenTarget[] {
	if (!source.includes('freopen')) { return []; }
	const content = source.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, text => text.startsWith('//') || text.startsWith('/*') ? ' ' : text);
	const targets: FreopenTarget[] = [];
	for (const match of content.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\bfreopen\s*\(/g)) {
		if (!match[0].endsWith('(')) { continue; }
		let depth = 1, start = match.index! + match[0].length;
		const args: string[] = [];
		for (let index = start; index < content.length; index++) {
			const char = content[index];
			// Single-character quote comparisons, not externalized strings.
			// eslint-disable-next-line local/code-no-unexternalized-strings
			if (char === '"' || char === "'") {
				for (index++; index < content.length; index++) {
					// eslint-disable-next-line local/code-no-unexternalized-strings
					if (content[index] === "\\") { index++; }
					else if (content[index] === char) { break; }
				}
			} else if (char === '(') { depth++; }
			else if (char === ')') {
				if (--depth === 0) { args.push(content.slice(start, index).trim()); break; }
			} else if (char === ',' && depth === 1) { args.push(content.slice(start, index).trim()); start = index + 1; }
		}
		if (args.length !== 3) { continue; }
		const stream = args[2].replace(/\s+/g, '').replace(/^std::/, '');
		if (stream === 'stderr') { continue; }
		let fileName: string | undefined;
		if (/^"(?:\\.|[^"\\])*"$/.test(args[0])) {
			try { fileName = JSON.parse(args[0]) as string; } catch { /* Keep non-JSON C escapes marked as runtime names. */ }
		}
		targets.push({ stream: stream === 'stdin' || stream === 'stdout' ? stream : 'unknown', fileName });
	}
	return targets;
}
