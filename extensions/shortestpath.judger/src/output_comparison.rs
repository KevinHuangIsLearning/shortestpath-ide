/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) };
}

// JS writes two blocks of UTF-16 units or two sequences of interned token IDs.
#[no_mangle]
pub extern "C" fn prepare(units: usize) -> *mut u16 {
    INPUT.with_borrow_mut(|input| {
        input.resize(units, 0);
        input.as_mut_ptr()
    })
}

fn whitespace(c: u16) -> bool {
    // ECMAScript whitespace and line terminators, including BOM but excluding NEL.
    matches!(c, 9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a
        | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

// Each block starts with a state word carried over from the block to its right.
// Compact backwards so a line or whitespace run can span any number of blocks.
// Return the start of the normalized suffix, relative to the text (not the state).
#[no_mangle]
pub extern "C" fn normalize(offset: usize, len: usize, tokens: bool) -> usize {
    const END: u16 = 0;
    const TEXT: u16 = 1;
    const SEPARATOR: u16 = 2;
    INPUT.with_borrow_mut(|input| {
        let mut state = input[offset];
        let block = &mut input[offset + 1..][..len];
        let mut start = len;
        for i in (0..len).rev() {
            let mut c = block[i];
            if tokens && whitespace(c) {
                // JS trims leading whitespace. Emit one space between tokens.
                if state != TEXT { continue; }
                c = 32;
                state = SEPARATOR;
            } else if !tokens && c == 10 {
                if state == END { continue; }
                state = SEPARATOR;
            } else if !tokens && state != TEXT && matches!(c, 9 | 13 | 32) {
                continue;
            } else {
                state = TEXT;
            }
            start -= 1;
            block[start] = c;
        }
        input[offset] = state;
        start
    })
}

// Keep one row of LCS lengths and one byte per cell for the traceback.
// On ties, prefer an extra received token, matching the original inline diff.
#[derive(Clone, Copy)]
#[repr(u8)]
enum Step {
    Match = 0,
    Extra = 1,
    Missing = 2,
}

#[no_mangle]
pub extern "C" fn diff(boundary: usize) -> usize {
    INPUT.with_borrow_mut(|input| {
        let (expected, received) = input.split_at(boundary);
        let width = received.len();
        let mut row = vec![0u16; width + 1];
        let mut steps = Vec::with_capacity(expected.len() * width);
        for left in expected {
            let mut diagonal = 0;
            for (j, right) in received.iter().enumerate() {
                let above = row[j + 1];
                if left == right {
                    row[j + 1] = diagonal + 1;
                    steps.push(Step::Match);
                } else if row[j] >= above {
                    row[j + 1] = row[j];
                    steps.push(Step::Extra);
                } else {
                    steps.push(Step::Missing);
                }
                diagonal = above;
            }
        }

        // Token IDs are no longer needed. Reuse the input tail for the ordered steps.
        let (mut i, mut j) = (boundary, width);
        let mut start = input.len();
        while i > 0 || j > 0 {
            let step = match (i, j) {
                (0, _) => Step::Extra,
                (_, 0) => Step::Missing,
                _ => steps[(i - 1) * width + j - 1],
            };
            match step {
                Step::Match => { i -= 1; j -= 1; }
                Step::Extra => j -= 1,
                Step::Missing => i -= 1,
            }
            start -= 1;
            input[start] = step as u16;
        }
        start
    })
}
