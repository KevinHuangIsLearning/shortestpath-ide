/*---------------------------------------------------------------------------------------------
 * Part of ShortestPath Judger. Licensed under GPL-3.0-or-later.
 *--------------------------------------------------------------------------------------------*/
import { Case, TestCase } from './types';

/** Older records can have duplicate IDs. Match the first case, as single runs do. */
export function indexTestcasesById(tests: readonly TestCase[]): Map<number, TestCase> {
    const byId = new Map<number, TestCase>();
    for (const test of tests) {
        if (!byId.has(test.id)) { byId.set(test.id, test); }
    }
    return byId;
}

export function hasChangedTestcases(current: readonly TestCase[], snapshot: readonly TestCase[]): boolean {
    const byId = indexTestcasesById(snapshot);
    return current.some(test => !sameTestcase(test, byId.get(test.id)));
}

/** Decide expansion once for the full list, before filtering visible rows. */
export function expansionById(mode: string, cases: Case[]): Map<number, boolean | undefined> {
    const expanded = new Map<number, boolean | undefined>();
    if (mode === 'same') { return expanded; }
    const first = mode === 'first' ? cases.find(item => !item.testcase.disabled)
        : mode === 'firstFailed' ? cases.find(item => !item.testcase.disabled && item.result?.pass === false)
        : undefined;
    for (const item of cases) {
        if (item.testcase.disabled || expanded.has(item.id)) { continue; }
        if (!item.result) { expanded.set(item.id, undefined); continue; }
        switch (mode) {
            case 'always': expanded.set(item.id, true); break;
            case 'never': expanded.set(item.id, false); break;
            case 'first':
            case 'firstFailed': expanded.set(item.id, item.id === first?.id); break;
            default: expanded.set(item.id, item.result.pass === false);
        }
    }
    return expanded;
}

/** Storage can reorder fields and omit false/undefined flags without changing a sample. */
export function sameTestcase(left: TestCase | undefined, right: TestCase | undefined): boolean {
    if (!left || !right) { return false; }
    return left.id === right.id && !!left.disabled === !!right.disabled
        && (left.inputPath || undefined) === (right.inputPath || undefined)
        && (left.outputPath || undefined) === (right.outputPath || undefined)
        && (left.inputPath ? true : left.input === right.input)
        && (left.outputPath ? true : left.output === right.output);
}
