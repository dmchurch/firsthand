/* Turning GlkOte update objects into markdown.
 *
 * The display layer hands us content as runs tagged with Glk style names, so
 * emphasis arrives as structure rather than as something to infer from the
 * prose. That is the whole reason a transcript taken this way is better than
 * one scraped from a screen: nobody has to ask whether a line was italic.
 *
 * Two details of the protocol shape this module:
 *   - `windows` appears only when the window set changes, so a session must
 *     remember it. A later update with `windows: null` means "as before".
 *   - a text line with `append: true` continues the previous paragraph
 *     rather than starting one.
 */

/** Glk style name -> how it wraps. Anything unlisted passes through plain. */
const STYLE = {
    emphasized: ['*', '*'],
    header: ['**', '**'],
    subheader: ['**', '**'],
    alert: ['**', '**'],
    preformatted: ['`', '`'],
};

/** Styles whose content is literal and must not be escaped. */
const LITERAL = new Set(['preformatted']);

/* The `input` style is the game echoing back the command just typed. A
 * transcript wants that line, but deliberately placed and formatted, not
 * glued onto the front of the response, so it is dropped here. */
const DROPPED = new Set(['input']);

/** Escape the characters that would otherwise become accidental markdown. */
function escape(text) {
    return text.replace(/([\\`*_[\]])/g, '\\$1');
}

function wrap(style, text) {
    if (text === '') return '';
    const body = LITERAL.has(style) ? text : escape(text);
    const pair = STYLE[style];
    if (!pair) return body;
    // Markdown emphasis can't span leading or trailing spaces; move them out.
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(body);
    if (core === '') return body;
    return lead + pair[0] + core + pair[1] + trail;
}

/** One line's content runs -> a markdown string. */
function renderRuns(content = []) {
    let out = '';
    // Runs arrive flattened: style, text, style, text, ... or as objects.
    for (let i = 0; i < content.length; i++) {
        const item = content[i];
        if (typeof item === 'string') {
            const text = content[++i];
            if (DROPPED.has(item)) continue;
            out += wrap(item, typeof text === 'string' ? text : '');
        } else if (item && typeof item === 'object') {
            if (item.special) continue;        // images and the like
            if (DROPPED.has(item.style)) continue;
            out += wrap(item.style ?? 'normal', item.text ?? '');
        }
    }
    return out;
}

export class Screen {
    constructor() {
        /** window id -> { type, rock } */
        this.windows = new Map();
        this.generation = 0;
    }

    /** Remember the window layout when an update carries one. */
    #noteWindows(update) {
        if (!Array.isArray(update.windows)) return;
        this.windows.clear();
        for (const w of update.windows) {
            this.windows.set(w.id, { type: w.type, rock: w.rock, ...w });
        }
    }

    /**
     * Fold an update into a turn.
     * @returns {{markdown: string, status: string|null,
     *            input: object|null, generation: number}}
     */
    apply(update) {
        this.#noteWindows(update);
        if (typeof update.gen === 'number') this.generation = update.gen;

        const paragraphs = [];
        let status = null;

        for (const block of update.content ?? []) {
            const kind = this.windows.get(block.id)?.type ?? 'buffer';

            if (kind === 'grid') {
                // A status line: whitespace is layout, so keep it literal and
                // give it back separately rather than in the prose.
                const lines = (block.lines ?? [])
                    .map((l) => renderRuns(l.content).replace(/\s+$/, ''))
                    .filter((l) => l !== '');
                if (lines.length) status = lines.join('\n');
                continue;
            }

            for (const line of block.text ?? []) {
                const text = renderRuns(line.content);
                if (line.append && paragraphs.length) {
                    paragraphs[paragraphs.length - 1] += text;
                } else {
                    paragraphs.push(text);
                }
            }
        }

        // Collapse the runs of empty paragraphs the game uses for spacing.
        const markdown = paragraphs
            .map((p) => p.replace(/\s+$/, ''))
            .join('\n\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const input = (update.input ?? []).find((i) => i.type === 'line')
            ?? (update.input ?? [])[0] ?? null;

        return { markdown, status, input, generation: this.generation };
    }
}

/**
 * A turn, as it should appear in a transcript: the command that caused it,
 * then what the game said. The echo of the command comes back inside the
 * content as an `input` run, so it is dropped here and re-added deliberately.
 */
export function turnToMarkdown({ command, markdown, status }) {
    const parts = [];
    if (command != null) parts.push(`**> ${escape(command)}**`);
    if (status) parts.push('`' + status + '`');
    if (markdown) parts.push(markdown);
    return parts.join('\n\n');
}
