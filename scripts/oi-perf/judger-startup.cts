/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readDashboard } = require('../../extensions/shortestpath.judger/out/dashboardRepository.js');
const { reconcileSourceRecords } = require('../../extensions/shortestpath.judger/out/sourceLifecycle.js');
const { createSharedDirectoryReader } = require('../../extensions/shortestpath.judger/out/directoryReader.js');
const { cleanJudgerTempFiles } = require('../../extensions/shortestpath.judger/out/tempCleanup.js');

async function measure(root) {
	const storage = source => path.join(root, '.shortestpath', path.relative(root, source));
	const count = 512;
	const deleted = process.argv.includes('--deleted') ? path.join(root, 'Contest0', 'P0.cpp') : undefined;
	for (let i = 0; i < count; i++) {
		const source = path.join(root, 'Contest' + Math.floor(i / 8), 'P' + i + '.cpp');
		fs.mkdirSync(path.dirname(source), { recursive: true });
		fs.writeFileSync(source, 'int main(){}\n');
		fs.mkdirSync(storage(source), { recursive: true });
		fs.writeFileSync(path.join(storage(source), 'problem.json'), JSON.stringify({
			version: 2,
			problem: { srcPath: source, workspaceRelativeSourcePath: path.relative(root, source), name: 'Problem ' + i, url: '', timeSpentMs: 12345 },
			tests: [{ id: 1, input: 'testcases/1.in' }],
		}));
	}

	if (deleted) { fs.unlinkSync(deleted); }
	const cleanup = process.argv.includes('--cleanup');
	const listDirectory = createSharedDirectoryReader();
	const paths = new Set();
	let listings = 0;
	const readdir = fs.promises.readdir;
	if (cleanup) {
		// The production cleanup also sweeps the system temp folder. Confine it
		// to a private, empty sibling of the simulated workspace.
		const temp = path.join(path.dirname(root), 'temp');
		fs.mkdirSync(temp);
		process.env.TMPDIR = process.env.TEMP = process.env.TMP = temp;
		if (os.tmpdir() !== temp) { throw new Error('Expected isolated temp folder'); }
		fs.promises.readdir = (directory, ...args) => {
			if (directory !== temp) { listings++; paths.add(directory); }
			return readdir(directory, ...args);
		};
	}
	const start = performance.now();
	const cleaned = cleanup ? cleanJudgerTempFiles([root], undefined, listDirectory) : undefined;
	const { records, skipped } = await readDashboard([root], undefined, true, cleanup ? listDirectory : undefined);
	const scanned = performance.now();
	const changes = reconcileSourceRecords(records, [root], [], storage);
	const reconciled = performance.now();
	const identities = new Map();
	for (const record of records) {
		if (!record.sourceAvailable) { continue; }
		const stat = fs.statSync(record.srcPath);
		identities.set(`${stat.dev}:${stat.ino}`, record.srcPath);
	}
	const end = performance.now();
	await cleaned;
	const finished = performance.now();
	fs.promises.readdir = readdir;
	const expected = count - Number(Boolean(deleted));
	if (identities.size !== expected || skipped || changes.deleted.length !== count - expected || changes.deleted[0] !== deleted || changes.renamed.length) {
		throw new Error('Unexpected changes or missing records in the startup fixture');
	}
	for (const record of records) {
		if (fs.existsSync(record.recordId) !== (record.srcPath !== deleted)) {
			throw new Error('Incorrect problem cleanup: ' + record.recordId);
		}
	}
	console.log(JSON.stringify({
		count, deleted: changes.deleted.length, scanMs: scanned - start, reconcileMs: reconciled - scanned,
		identitiesMs: end - reconciled, totalMs: end - start,
		...(cleanup && { listings, distinct: paths.size, includingCleanupMs: finished - start }),
	}, null, 2));
}

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'spide-judger-startup-'));
measure(path.join(fixture, 'workspace')).finally(() => fs.rmSync(fixture, { recursive: true, force: true }));
