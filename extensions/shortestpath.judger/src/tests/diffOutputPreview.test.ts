/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { diffOutputPreview } from '../utils/diffOutput';


test('skips matching rows and includes differences beyond line ten', () => {
	const expected = Array.from({ length: 11 }, (_, index) => `expected ${index + 1}`).join('\n');
	const received = Array.from({ length: 11 }, (_, index) => index < 5 ? `expected ${index + 1}` : `received ${index + 1}`).join('\n');
	const preview = diffOutputPreview(expected, received);
	expect(preview.lines).toEqual(Array.from({ length: 6 }, (_, index) => ({
		lineNumber: index + 6, expected: `expected ${index + 6}`, received: `received ${index + 6}`, type: 'changed',
	})));
});

test('finds a difference after a matching prefix', () => {
	const prefix = 'same\n'.repeat(10);
	const preview = diffOutputPreview(prefix + 'a', prefix + 'b');
	expect(preview.isMatch).toBe(false);
	expect(preview.lines).toEqual([{ lineNumber: 11, expected: 'a', received: 'b', type: 'changed' }]);
	expect(diffOutputPreview('a\nb', 'a').lines[0].type).toBe('missing');
});

test('matching outputs have no diff rows, including trailing whitespace and CRLF', () => {
	expect(diffOutputPreview('a  \r\nb\r\n', 'a\nb\n')).toMatchObject({ isMatch: true, lines: [] });
});

test('compares the full line before truncating its displayed text', () => {
	const prefix = 'x'.repeat(2000);
	expect(diffOutputPreview(prefix + 'a', prefix + 'b').lines).toHaveLength(1);
});
