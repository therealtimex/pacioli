/**
 * The gallery's Tailwind: the app's own config (ui/tailwind.config.cjs),
 * with the gallery's files added to what is kept, so the gallery builds
 * the same classes the app does and its own frame's.
 */
/* eslint-disable */
const path = require('path');
const app = require('../tailwind.config.cjs');

module.exports = {
  ...app,
  purge: {
    ...app.purge,
    content: [
      ...app.purge.content,
      path.join(__dirname, 'index.html'),
      path.join(__dirname, '**/*.{vue,ts}'),
    ],
  },
};
