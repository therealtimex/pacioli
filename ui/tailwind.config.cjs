/**
 * Tailwind for the approval UI only (ui/). The legacy renderer keeps the
 * repo-root tailwind.config.js. Unused classes are purged from the build.
 *
 * Colours are semantic names only, each a variable from src/theme.css (dark
 * and light from RealTimeX's design values). Tailwind's own palette
 * (gray-*, red-* …) is left out on purpose: a raw palette class builds
 * nothing, and ui/tests/testDesign.spec.ts fails on one. docs/design.md
 * lists the names and what each means.
 */
/* eslint-disable */
const path = require('path');

const v = (name) => `var(--color-${name})`;
const status = (s) => ({
  [`status-${s}-fg`]: v(`status-${s}-fg`),
  [`status-${s}-surface`]: v(`status-${s}-surface`),
  [`status-${s}-border`]: v(`status-${s}-border`),
});
const role = (r) => ({
  [`role-${r}-fg`]: v(`role-${r}-fg`),
  [`role-${r}-surface`]: v(`role-${r}-surface`),
  [`role-${r}-border`]: v(`role-${r}-border`),
});

const colors = {
  transparent: 'transparent',
  current: 'currentColor',
  bg: v('bg'),
  surface: v('surface'),
  'surface-subtle': v('surface-subtle'),
  chrome: v('chrome'),
  'chrome-hover': v('chrome-hover'),
  'chrome-selected': v('chrome-selected'),
  hover: v('hover'),
  text: v('text'),
  'text-muted': v('text-muted'),
  border: v('border'),
  'border-subtle': v('border-subtle'),
  accent: v('accent'),
  'accent-hover': v('accent-hover'),
  'accent-fg': v('accent-fg'),
  'accent-text': v('accent-text'),
  'accent-subtle': v('accent-subtle'),
  ...status('info'),
  ...status('success'),
  ...status('warn'),
  ...status('danger'),
  ...role('human'),
  ...role('agent'),
};

module.exports = {
  purge: {
    enabled: true,
    content: [
      path.join(__dirname, 'index.html'),
      path.join(__dirname, 'src/**/*.{vue,ts}'),
    ],
  },
  theme: {
    colors,
    borderColor: (theme) => ({ ...theme('colors'), DEFAULT: v('border') }),
    fontFamily: {
      sans: ['var(--font-sans)'],
      mono: ['var(--font-mono)'],
    },
    extend: {
      // Task gp1 (issue 149, ga2 follow-up 5): `w-fit`, as wide as its
      // content (a disclosure's summary, so its click area isn't the whole
      // row). Tailwind 2's scale has no `fit`, so the class built nothing.
      width: {
        fit: 'fit-content',
      },
      // G3 S3: a headline amount, with font-semibold and tnum (tabular).
      fontSize: {
        figure: ['var(--type-figure)', { lineHeight: '2rem' }],
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        DEFAULT: 'var(--radius-md)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
      },
    },
  },
  variants: {},
  plugins: [],
};
