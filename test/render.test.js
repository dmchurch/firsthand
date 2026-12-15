import assert from 'node:assert/strict';
import test from 'node:test';

import { Screen, turnToMarkdown } from '../src/render.js';

/* Update objects in the real protocol shape: content runs arrive flattened
 * as style, text, style, text. These are hand-built rather than captured, so
 * that the suite needs no story file to run. */

const OPENING = {
    type: 'update',
    gen: 1,
    windows: [
        { id: 2, type: 'grid', rock: 202, gridwidth: 40, gridheight: 1 },
        { id: 1, type: 'buffer', rock: 201 },
    ],
    content: [
        {
            id: 2,
            lines: [{ line: 0, content: ['normal', 'The Atrium              score 0  '] }],
        },
        {
            id: 1,
            text: [
                { content: ['header', 'A Test Chamber'] },
                { content: [] },
                { content: ['normal', 'A voice booms out: ', 'emphasized', 'welcome', 'normal', '.'] },
                { content: [] },
                { content: [] },
                { content: ['alert', '*** You have awakened ***'] },
            ],
        },
    ],
    input: [{ id: 1, gen: 1, type: 'line' }],
};

const AFTER_LOOK = {
    type: 'update',
    gen: 2,
    windows: null,
    content: [
        {
            id: 1,
            text: [
                { content: ['input', 'look'], append: true },
                { content: ['normal', 'Nothing much here.'] },
            ],
        },
    ],
    input: [{ id: 1, gen: 2, type: 'line' }],
};

test('style runs become markdown', () => {
    const screen = new Screen();
    const turn = screen.apply(OPENING);

    assert.match(turn.markdown, /\*\*A Test Chamber\*\*/);
    assert.match(turn.markdown, /A voice booms out: \*welcome\*\./);
    assert.match(turn.markdown, /\*\*\\\*\\\*\\\* You have awakened \\\*\\\*\\\*\*\*/);
});

test('the status line comes back separately, not in the prose', () => {
    const screen = new Screen();
    const turn = screen.apply(OPENING);

    assert.equal(turn.status, 'The Atrium              score 0');
    assert.ok(!turn.markdown.includes('score 0'));
});

test('window types are remembered when an update omits them', () => {
    const screen = new Screen();
    screen.apply(OPENING);
    // AFTER_LOOK has windows: null; window 1 must still be known as a buffer.
    const turn = screen.apply(AFTER_LOOK);
    assert.equal(turn.markdown, 'Nothing much here.');
    assert.equal(turn.generation, 2);
});

test('the echoed command is dropped, to be placed deliberately', () => {
    const screen = new Screen();
    screen.apply(OPENING);
    const turn = screen.apply(AFTER_LOOK);

    // The echo arrived as an `input` run with append: true. It must not have
    // been glued to the front of the response.
    assert.ok(!turn.markdown.startsWith('look'));
    assert.equal(turnToMarkdown({ command: 'look', ...turn }),
        '**> look**\n\nNothing much here.');
});

test('blank runs become paragraph breaks, not a wall of newlines', () => {
    const screen = new Screen();
    const turn = screen.apply(OPENING);
    assert.ok(!/\n{3,}/.test(turn.markdown), 'no runs of three or more newlines');
});

test('literal asterisks in prose are escaped, emphasis is not', () => {
    const screen = new Screen();
    screen.apply(OPENING);
    const turn = screen.apply({
        gen: 3, windows: null,
        content: [{ id: 1, text: [{ content: ['normal', 'a 2*3 grid of _things_'] }] }],
    });
    assert.equal(turn.markdown, 'a 2\\*3 grid of \\_things\\_');
});

test('emphasis does not swallow the spaces around it', () => {
    const screen = new Screen();
    screen.apply(OPENING);
    const turn = screen.apply({
        gen: 4, windows: null,
        content: [{ id: 1, text: [{ content: ['normal', 'the ', 'emphasized', 'word ', 'normal', 'ends'] }] }],
    });
    // "*word *ends" would not render as emphasis at all.
    assert.equal(turn.markdown, 'the *word* ends');
});

test('an input request is reported so a caller knows the game wants a line', () => {
    const screen = new Screen();
    const turn = screen.apply(OPENING);
    assert.equal(turn.input.type, 'line');
    assert.equal(turn.input.id, 1);
});
