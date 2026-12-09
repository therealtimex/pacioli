/**
 * The Pacioli design gallery's shapes (#77). An entry shows one component
 * of ui/src/components with its states; a state is one starting point of
 * the review (the review bar's "scenario").
 */
import type { VNodeChild } from 'vue';

/**
 * The states every base component shows, or says why it has none
 * (docs/design.md, Gallery). ui/tests/testDesign.spec.ts checks each.
 */
export const STATE_KINDS = [
  'default',
  'focus',
  'disabled',
  'loading',
  'error',
  'long',
] as const;
export type StateKind = typeof STATE_KINDS[number];

export interface GalleryState {
  /** In the address: unique within its entry (a-z, 0-9, -). */
  id: string;
  /** Which of the required states this is; `other` for more variants. */
  kind: StateKind | 'other';
  label: string;
  /** The real component, with sample props. */
  render: () => VNodeChild;
  /**
   * The element that has focus when this scenario starts (a selector
   * inside the state). The headless pass checks it.
   */
  focus?: string;
  /**
   * Shown alone only (an open modal dialog): "All states" links to it
   * instead of drawing it.
   */
  alone?: boolean;
}

export interface GalleryEntry {
  /** In the address. */
  id: string;
  title: string;
  /**
   * Base components (ui/), or the app's own (#72 R1: Statements; #69 D1:
   * Document; #84: Setup; #77 G2: Shell, Patterns, Till; issue 114: Sales).
   */
  group:
    | 'Base components'
    | 'Statements'
    | 'Document'
    | 'Setup'
    | 'Shell'
    | 'Patterns'
    | 'Till'
    | 'Sales';
  /**
   * The component, relative to ui/src/components (ui/Button.vue). A
   * pattern (#77 G2) is the app's shared classes or helpers: its file,
   * relative to ui/src (styles.css, lib/format.ts).
   */
  source: string;
  /** One line: what it is for. */
  about: string;
  states: GalleryState[];
  /** A required state this component can't have, and why. */
  notApplicable?: Partial<Record<StateKind, string>>;
}

/** The entry's source as a path in the repository. */
export const sourcePath = (e: Pick<GalleryEntry, 'group' | 'source'>) =>
  e.group === 'Patterns'
    ? `ui/src/${e.source}`
    : `ui/src/components/${e.source}`;

/** Keeps an entry file's object typed. */
export const defineEntry = (e: GalleryEntry): GalleryEntry => e;

/** The review bar's widths (#77): 1024 is the app with its sidebar open. */
export const WIDTHS = [1920, 1280, 1024, 560, 390] as const;
export const THEMES = ['light', 'dark'] as const;
export type GalleryTheme = typeof THEMES[number];
