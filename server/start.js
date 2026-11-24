/**
 * Cross-platform launcher for the Pacioli headless server (`yarn server`).
 *
 * Registers ts-node (CommonJS, transpile-only for fast start) and the
 * tsconfig path aliases, then loads server/index.ts. Type checking is done
 * by `yarn server:typecheck`, not at start-up.
 */
/* eslint-disable */
const path = require('path');

const root = path.resolve(__dirname, '..');
require('ts-node').register({
  project: path.join(root, 'tsconfig.json'),
  transpileOnly: process.env.PACIOLI_TS_TYPECHECK !== 'true',
  compilerOptions: { module: 'commonjs' },
});
require('tsconfig-paths').register({
  baseUrl: root,
  paths: require(path.join(root, 'tsconfig.json')).compilerOptions.paths,
});

require(path.resolve(root, process.argv[2] || 'server/index.ts'));
