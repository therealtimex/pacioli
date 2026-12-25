/**
 * Cross-platform launcher for the Pacioli headless server (`yarn server`),
 * and for a script named after it (`yarn books:unposted`), which reads its
 * flags from process.argv. It needs no shell: many a Linux has no zsh.
 *
 * server/register.js lets Node load the TypeScript (translated by the build,
 * or now by ts-node, without a type check for a fast start) and the tsconfig
 * path aliases; then this loads server/index.ts. Type checking is done by
 * `yarn server:typecheck`, not at start-up.
 */
/* eslint-disable */
const path = require('path');
const { root } = require('./register');

require(path.resolve(root, process.argv[2] || 'server/index.ts'));
