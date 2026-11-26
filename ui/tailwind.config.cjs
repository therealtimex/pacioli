/**
 * Tailwind for the approval UI only (ui/). The legacy renderer keeps the
 * repo-root tailwind.config.js. Unused classes are purged from the build.
 */
/* eslint-disable */
const path = require('path');

module.exports = {
  purge: {
    enabled: true,
    content: [
      path.join(__dirname, 'index.html'),
      path.join(__dirname, 'src/**/*.{vue,ts}'),
    ],
  },
  theme: { extend: {} },
  variants: {},
  plugins: [],
};
