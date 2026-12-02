import { describe, it, expect } from 'vitest';
import { sheetBlocks } from '../../apps/web-erp/src/help-session';

/**
 * **D-167 (found 2 Dec 2026 while writing the role user guides): the Help page showed a sheet's raw marks.**
 *
 * Every sheet is written with headings (`#`), numbered steps, **bold** screen words, `code`, tables and lines. The Help
 * page put the whole text in one paragraph as it was typed, so a cashier read "**Pay**" and "| Step | … |". `sheetBlocks`
 * reads a sheet into plain blocks — headings, paragraphs, numbered and bulleted lists, tables, lines — each with runs of
 * plain, bold or code text. The page builds them as elements with their text only (never as HTML), so a sheet a manager
 * typed can never put anything else on the page.
 */
describe('D-167: a help sheet reads as a page', () => {
  it('headings, paragraphs, numbered and bulleted lists, a line', () => {
    const blocks = sheetBlocks('# Sheet 5 — The till\n\n**Sheet id:** SOP-05\n\n## Selling\n1. Scan the item.\n2. Press **Pay**.\n\n- one\n- two\n\n---\nEnd.');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'heading', 'numbered', 'bulleted', 'line', 'paragraph']);
    expect(blocks[0]).toMatchObject({ kind: 'heading', level: 1, runs: [{ text: 'Sheet 5 — The till' }] });
    expect(blocks[2]).toMatchObject({ kind: 'heading', level: 2 });
    const steps = blocks[3] as { kind: 'numbered'; items: { text: string; bold?: true }[][] };
    expect(steps.items).toHaveLength(2);
    expect(steps.items[1]).toEqual([{ text: 'Press ' }, { text: 'Pay', bold: true }, { text: '.' }]);
  });

  it('bold, code and the words between them; no mark is left in the text', () => {
    const [p] = sheetBlocks('Type `owner-01`, then press **Read the files** — done.');
    expect(p).toEqual({ kind: 'paragraph', runs: [{ text: 'Type ' }, { text: 'owner-01', code: true }, { text: ', then press ' }, { text: 'Read the files', bold: true }, { text: ' — done.' }] });
  });

  it('a table: its header and its rows, the line of dashes dropped', () => {
    const [tb] = sheetBlocks('| Step | What you see |\n|---|---|\n| 1 | **Signed in** |\n| 2 | the list |');
    expect(tb).toEqual({ kind: 'table', head: [[{ text: 'Step' }], [{ text: 'What you see' }]], rows: [[[{ text: '1' }], [{ text: 'Signed in', bold: true }]], [[{ text: '2' }], [{ text: 'the list' }]]] });
  });

  it('a line that only looks like code stays text: an angle bracket or a script tag is just words', () => {
    const blocks = sheetBlocks('<script>alert(1)</script> and <b>bold</b>');
    expect(blocks).toEqual([{ kind: 'paragraph', runs: [{ text: '<script>alert(1)</script> and <b>bold</b>' }] }]);
  });

  it('a step that runs on to the next line stays one step; an empty sheet is no blocks', () => {
    const [ol] = sheetBlocks('1. Open the page\n   and press Go.\n2. Wait.');
    expect((ol as unknown as { items: unknown[] }).items).toHaveLength(2);
    expect(sheetBlocks('')).toEqual([]);
  });
});
