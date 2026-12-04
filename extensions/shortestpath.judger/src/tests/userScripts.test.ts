/*---------------------------------------------------------------------------------------------
 * Part of ShortestPath Judger.
 * Licensed under GPL-3.0-or-later. See LICENSE for license information.
 *--------------------------------------------------------------------------------------------*/
import {
matchesUserScript,
parseUserScript,
} from '../userScripts';
const header =
	'// ==UserScript==\n// @name test\n// @match https://*.example.com/submit*\n// @exclude *private*\n// @run-at document-start\n// @grant none\n// ==/UserScript==\n';
describe('submission userscripts', () => {
	test('matches root and subdomains, rejects lookalikes and excludes', () => {
		const script = parseUserScript(header);
		expect(
			[
				'https://example.com/submit',
				'https://www.example.com/submit?q=1',
				'https://fakeexample.com/submit',
				'https://example.com/submit?private',
			].map((url) => matchesUserScript(script, url)),
		).toEqual([true, true, false, false]);
	});
});
