/**
 * Every gallery entry: each file under entries/ is one, found by Vite at
 * build time, so an entry can't be left out of a hand-kept list.
 */
import type { GalleryEntry } from './types';
import { sourcePath, STATE_KINDS, THEMES, WIDTHS } from './types';
import type { GalleryTheme } from './types';

const files = import.meta.glob<{ default: GalleryEntry }>('./entries/**/*.ts', {
  eager: true,
});

export const ENTRIES: GalleryEntry[] = Object.values(files)
  .map((m) => m.default)
  .sort(
    (a, b) => a.group.localeCompare(b.group) || a.title.localeCompare(b.title)
  );

/**
 * What the address holds: the page, the scenario, the theme, the width,
 * and (G3 S10a) whether one state is shown at a time with the strip of its
 * states (`strip=1`; a Screen always is).
 */
export interface Choice {
  page: string;
  scenario: string;
  theme: GalleryTheme;
  width: number;
  strip: boolean;
}

/** `all` shows every state of the page at once. */
export const ALL = 'all';

/** Reads a choice from `page=…&scenario=…&theme=…&width=…`; junk falls back. */
export function readChoice(query: string, entries = ENTRIES): Choice {
  const q = new URLSearchParams(query.replace(/^[#?]/, ''));
  const entry = entries.find((e) => e.id === q.get('page')) ?? entries[0];
  const scenario = q.get('scenario') ?? ALL;
  const theme = q.get('theme');
  const width = Number(q.get('width'));
  return {
    page: entry?.id ?? '',
    scenario:
      scenario === ALL || entry?.states.some((s) => s.id === scenario)
        ? scenario
        : ALL,
    theme: (THEMES as readonly string[]).includes(theme ?? '')
      ? (theme as GalleryTheme)
      : 'light',
    width: (WIDTHS as readonly number[]).includes(width) ? width : 1280,
    strip: q.get('strip') === '1',
  };
}

/** The address of a choice; `strip=1` only when asked for. */
export function writeChoice(c: Choice): string {
  const q = new URLSearchParams({
    page: c.page,
    scenario: c.scenario,
    theme: c.theme,
    width: String(c.width),
  });
  if (c.strip) q.set('strip', '1');
  return q.toString();
}

/** For the headless pass: every page and scenario, as data. */
export function manifest(entries = ENTRIES) {
  return entries.map((e) => ({
    id: e.id,
    group: e.group,
    source: e.source,
    /** In the repository (#77 G2: a pattern's file is under ui/src). */
    path: sourcePath(e),
    states: e.states.map((s) => ({
      id: s.id,
      kind: s.kind,
      focus: s.focus ?? null,
      alone: Boolean(s.alone),
    })),
    missing: STATE_KINDS.filter(
      (k) => !e.states.some((s) => s.kind === k) && !e.notApplicable?.[k]
    ),
  }));
}
