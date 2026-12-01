/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';
import { getShortestPathProblemPath } from '../shortestpathProblemPath';

describe('ShortestPath paths from bridge metadata', () => {
	const context = { ref: 'dsu/found/A', topic: { slug: 'dsu', title: '并查集' } };
	const url = 'https://shortestpath.cn/problem/12345';
	test('uses metadata without parsing the page path', () => {
		expect(getShortestPathProblemPath(url, '字母互换', '', true, undefined, context)).toBe(path.join('dsu', 'found', 'A_字母互换.cpp'));
		expect(getShortestPathProblemPath(url, '字母互换')).toBeUndefined();
	});
	test('falls back to the topic title and respects directory settings', () => {
		expect(getShortestPathProblemPath(url, 'Title', 'OJ', false, undefined, { ...context, topic: { slug: '', title: '并查集' } })).toBe(path.join('OJ', '并查集', 'A_Title.cpp'));
	});
	test('accepts only the production or explicitly configured loopback origin', () => {
		expect(getShortestPathProblemPath('https://example.com/problem/123', 'Title', '', true, undefined, context)).toBeUndefined();
		expect(getShortestPathProblemPath('http://127.0.0.1:13000/problem/123', 'Title', '', true, 'http://127.0.0.1:13000', context)).toBe(path.join('dsu', 'found', 'A_Title.cpp'));
	});
	test('sanitizes directory and filename components', () => {
		expect(getShortestPathProblemPath(url, 'a/b?', '../CON', true, undefined, { ...context, topic: { slug: '', title: '../并查集' } })).toBe(path.join('_', '_CON', '.._并查集', 'found', 'A_a_b_.cpp'));
	});
});
