import { diffOutput } from '../utils/diffOutput';

describe('diffOutput — line-level', () => {

    it('single changed line is detected', () => {
        const r = diffOutput('42\n', '43\n');
        expect(r.isMatch).toBe(false);
        expect(r.lines[0].type).toBe('changed');
        expect(r.lines[0].expected).toBe('42');
        expect(r.lines[0].received).toBe('43');
    });

    it('extra line in received is detected', () => {
        const r = diffOutput('1\n2\n', '1\n2\n3\n');
        expect(r.isMatch).toBe(false);
        expect(r.lines[2].type).toBe('extra');
        expect(r.lines[2].received).toBe('3');
        expect(r.lines[2].expected).toBeNull();
    });

    it('missing line in received is detected', () => {
        const r = diffOutput('1\n2\n3\n', '1\n2\n');
        expect(r.isMatch).toBe(false);
        expect(r.lines[2].type).toBe('missing');
        expect(r.lines[2].received).toBeNull();
    });

    it('CRLF line endings are normalised', () => {
        expect(diffOutput('42\r\n', '42\n').isMatch).toBe(true);
    });

    it('trailing whitespace per line is normalised', () => {
        expect(diffOutput('42  \n', '42\n').isMatch).toBe(true);
    });

    it('does not ignore leading newlines', () => {
        expect(diffOutput('42\n', '\n42\n').isMatch).toBe(false);
        expect(diffOutput('\n42\n', '42\n').isMatch).toBe(false);
    });

});

describe('diffOutput — token-level LCS diff', () => {

    it('tokens across multiple lines are preserved', () => {
        const r = diffOutput('1\n2\n3', '1\n2\n4');
        const tokens = r.tokenDiff.map((t) => t.token);
        expect(tokens).toContain('\n');
        expect(r.tokenDiff.find((t) => t.status === 'missing')?.token).toBe(
            '3',
        );
        expect(r.tokenDiff.find((t) => t.status === 'extra')?.token).toBe('4');
    });


});
