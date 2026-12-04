globalThis.logger = { ...console };
import {
decodeShortestPathSourcePath,
findTemplateCursorPlaceholder,
replaceFileNamePlaceholders,
} from '../utilsPure';

test('ShortestPath paths support Unicode, legacy peers and reject injected controls', () => {
    const path = 'C:\\用户\\字母互换%20.cpp';
    expect([
        decodeShortestPathSourcePath(encodeURIComponent(path), undefined),
        decodeShortestPathSourcePath(undefined, '/tmp/legacy.cpp'),
        decodeShortestPathSourcePath('%0D%0AInjected', undefined),
        decodeShortestPathSourcePath('%ZZ', '/tmp/legacy.cpp'),
        decodeShortestPathSourcePath(undefined, '/tmp/a\u0000'),
    ]).toEqual([path, '/tmp/legacy.cpp', undefined, undefined, undefined]);
});


describe('findTemplateCursorPlaceholder', () => {


    test('removes every final tabstop and keeps the first position', () => {
        expect(findTemplateCursorPlaceholder('$0 int x = 0; $0')).toEqual({
            index: 0,
            ranges: [{ index: 0, length: 2 }, { index: 14, length: 2 }],
        });
    });

    test('does not treat longer tabstops or ordinary text as the final tabstop', () => {
        expect(findTemplateCursorPlaceholder('$00 $10 $')).toBeUndefined();
        expect(findTemplateCursorPlaceholder('int main() {}')).toBeUndefined();
    });


});

describe('replaceFileNamePlaceholders', () => {


    test('leaves unknown placeholders as-is', () => {
        const result = replaceFileNamePlaceholders('{slug}_{unknown}.{ext}', {
            slug: 'test',
            ext: 'py',
        });
        expect(result).toBe('test_{unknown}.py');
    });

});
