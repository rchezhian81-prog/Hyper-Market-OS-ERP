import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { ERP_NAVIGATION, NAV_GROUP_LABELS } from '../../apps/web-erp/src/navigation';

/**
 * **A runbook that quotes an office menu path names a menu that is really there (D-173 · P-07).**
 *
 * `docs/runbooks/product-recall.md` told a store manager, on the worst day of the year, to open "Quality → Lot trace →
 * Export" — no such group, no such screen and no such button had existed for weeks (the screen is **Recalls & trace**
 * under **Waste, expiry & returns**). A person who cannot find the menu the paper names improvises, and a recall is the
 * one job where improvising costs most.
 *
 * Two rules, both on paths written in bold with arrows ("**A → B**"):
 *  1. Every runbook, guide and procedure sheet (English): a bold path whose FIRST step is an office menu group (its
 *     English heading on the rail) must name, as its second step, a screen of that group — by the label the rail shows.
 *     Paths that start anywhere else (Windows, GitHub, Bpal) are not office menus and are left alone, so this never
 *     raises a false alarm on them.
 *  2. The recall runbook, strictly: EVERY bold arrow path in it is either such a menu path, or words the recall screens
 *     themselves show (their word lists), and every step after a screen is a word that screen shows. The runbook must
 *     also name the real path to **Recalls & trace** and to **Expiry & recalls**.
 */

const GROUPS = new Map<string, string>(Object.entries(NAV_GROUP_LABELS).map(([key, l]) => [l.en, key]));

/** The bold spans on one line, paired left to right. */
const boldSpans = (line: string): string[] => [...line.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]!.trim());

/** The bold spans of a document that hold an arrow, split into their trimmed steps, with the line they are on. */
export function arrowPaths(markdown: string): { line: number; text: string; steps: string[] }[] {
  const out: { line: number; text: string; steps: string[] }[] = [];
  markdown.split('\n').forEach((line, i) => {
    for (const span of boldSpans(line)) {
      if (!span.includes('→')) continue;
      const steps = span.split('→').map((s) => s.trim().replace(/[.:,]$/, '').trim());
      if (steps.some((s) => s === '')) continue; // a fragment of a sentence, not a path
      out.push({ line: i + 1, text: span, steps });
    }
  });
  return out;
}

/** The screen a menu path's first two steps name, or why they do not. */
export function menuScreen(steps: readonly string[]): { ok: true; path: string } | { ok: false; why: string } | null {
  const group = GROUPS.get(steps[0] ?? '');
  if (group === undefined) return null; // not an office menu path
  const item = ERP_NAVIGATION.find((n) => n.group === group && n.label === steps[1]);
  if (item === undefined) {
    const labels = ERP_NAVIGATION.filter((n) => n.group === group).map((n) => n.label);
    return { ok: false, why: `"${steps[1] ?? ''}" is not a screen under "${steps[0]}" (its screens: ${labels.join(', ')})` };
  }
  return { ok: true, path: item.path };
}

/** The words a screen shows: its view file's source, with escaped quotes read as quotes. */
const screenWords = (path: string): string | null => {
  const file = `apps/web-erp/web/${path.replace(/^\/|\/$/g, '')}.js`;
  return existsSync(file) ? readFileSync(file, 'utf8').replace(/\\'/g, "'") : null;
};
const shows = (source: string, words: string): boolean => source.includes(`'${words}'`) || source.includes(`"${words}"`) || source.includes(`\`${words}\``);

/** Rule 1 over one document: a path that starts at an office menu group names a real screen of it. */
export function generalProblems(markdown: string): string[] {
  const problems: string[] = [];
  for (const p of arrowPaths(markdown)) {
    const screen = menuScreen(p.steps);
    if (screen !== null && !screen.ok) problems.push(`line ${p.line}: **${p.text}** — ${screen.why}`);
  }
  return problems;
}

/** Rule 2 over the recall runbook. */
export function recallProblems(markdown: string): string[] {
  const problems: string[] = [];
  const recallScreens = ['/recall-trace', '/expiry/'].map((p) => screenWords(p) ?? '');
  for (const p of arrowPaths(markdown)) {
    const screen = menuScreen(p.steps);
    if (screen === null) {
      if (!recallScreens.some((src) => shows(src, p.text))) {
        problems.push(`line ${p.line}: **${p.text}** — not an office menu path (no menu group "${p.steps[0]}") and not words the recall screens show`);
      }
      continue;
    }
    if (!screen.ok) { problems.push(`line ${p.line}: **${p.text}** — ${screen.why}`); continue; }
    const source = screenWords(screen.path);
    for (const step of p.steps.slice(2)) {
      if (source === null || !shows(source, step)) problems.push(`line ${p.line}: **${p.text}** — "${step}" is not a word the screen ${screen.path} shows`);
    }
  }
  for (const needed of ['Waste, expiry & returns → Recalls & trace', 'Waste, expiry & returns → Expiry & recalls']) {
    if (!arrowPaths(markdown).some((p) => p.text.startsWith(needed))) problems.push(`the runbook never names the menu path **${needed}**`);
  }
  return problems;
}

const RECALL = 'docs/runbooks/product-recall.md';
const ENGLISH_DOCS = [
  ...readdirSync('docs/runbooks').filter((f) => f.endsWith('.md')).map((f) => `docs/runbooks/${f}`),
  ...readdirSync('docs/guides').filter((f) => f.endsWith('.md')).map((f) => `docs/guides/${f}`),
  ...readdirSync('docs/sop').filter((f) => f.endsWith('.en.md')).map((f) => `docs/sop/${f}`),
];

describe('a runbook names the office menu that is really there (D-173)', () => {
  it('the recall runbook: every bold arrow path is a real menu path or words the recall screens show', () => {
    expect(recallProblems(readFileSync(RECALL, 'utf8'))).toEqual([]);
  });

  it('every runbook, guide and English sheet: a path that starts at an office menu group names a real screen of it', () => {
    const problems = ENGLISH_DOCS.flatMap((f) => generalProblems(readFileSync(f, 'utf8')).map((p) => `${f} ${p}`));
    expect(problems).toEqual([]);
  });

  it('the rule bites: the old "Quality → Lot trace → Export" and a wrong screen under a real group are both caught', () => {
    expect(recallProblems('- On the ERP: **Quality → Lot trace → Export**, enter the batch.').join('\n')).toMatch(/Quality → Lot trace → Export/);
    expect(generalProblems('Open **Waste, expiry & returns → Lot trace**.')).toHaveLength(1);
    expect(recallProblems('**Waste, expiry & returns → Recalls & trace → Export** and **Waste, expiry & returns → Expiry & recalls**').join('\n')).toMatch(/"Export" is not a word/);
    // A path that is not an office menu (Windows, Bpal) is never judged by the general rule.
    expect(generalProblems('**Settings → System → About** and **Stock Report → Stock Summary → Product Summary**')).toEqual([]);
  });
});
