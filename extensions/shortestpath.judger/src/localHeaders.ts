/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import path from 'path';

/** Expand only quoted project includes; retain system and unresolved includes. */
export function expandLocalHeaders(sourcePath: string, source = fs.readFileSync(sourcePath, 'utf8'), read = (file: string) => fs.readFileSync(file, 'utf8')): string {
	const quotedInclude = /^[ \t]*#[ \t]*include[ \t]+"([^"\r\n]+)"[^\r\n]*$/gm;
	if (!source.includes('"') || !quotedInclude.test(source)) { return source; }
	// Share reads only within this expansion. Each include still expands in its
	// own stack, so cycles, relative paths and conditional includes keep working.
	const headers = new Map<string, { file: string; canonical: string; text: string } | undefined>();
	const resolveHeader = (file: string, name: string) => {
		let directory = path.dirname(file);
		for (; ;) {
			const candidate = path.resolve(directory, name);
			if (!headers.has(candidate)) {
				headers.set(candidate, fs.existsSync(candidate) && fs.statSync(candidate).isFile()
					? { file: candidate, canonical: fs.realpathSync(candidate), text: read(candidate) } : undefined);
			}
			const header = headers.get(candidate);
			if (header) { return header; }
			const parent = path.dirname(directory);
			if (parent === directory || name.startsWith('.')) { return undefined; }
			directory = parent;
		}
	};
	const stack = new Set<string>();
	const expand = (file: string, text: string, canonical: string): string => {
		if (stack.has(canonical)) { return ''; }
		stack.add(canonical);
		try {
			return text.replace(quotedInclude, (line, name: string) => {
				const header = resolveHeader(file, name);
				if (!header) { return line; }
				const content = expand(header.file, header.text, header.canonical).replace(/^\s*#\s*pragma\s+once\s*$/gm, '');
				if (!/^\s*#\s*pragma\s+once\s*$/m.test(header.text)) { return content; }
				// A generated include guard preserves pragma-once semantics after flattening.
				const guard = 'SHORTESTPATH_HEADER_' + Buffer.from(header.canonical).toString('hex').toUpperCase();
				return `#ifndef ${guard}\n#define ${guard}\n${content}\n#endif`;
			});
		} finally { stack.delete(canonical); }
	};
	return expand(sourcePath, source, fs.realpathSync(sourcePath));
}
