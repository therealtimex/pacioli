#! /usr/bin/env zsh

# Runs a TypeScript entry point under plain Node with ts-node and the
# tsconfig path aliases.
#
# Pacioli: this used to run under Electron's Node (ELECTRON_RUN_AS_NODE)
# so that better-sqlite3's native module matched Electron's ABI. The
# headless core now targets plain Node (>= 20) and better-sqlite3 is
# built for the installed Node; see team/core-dev/notes.md.
#
# Pacioli (#57): with PACIOLI_TEST_NOW set, tests/clock.cjs is loaded
# first and "now" starts at that pin (see tests/README.md). Unset, nothing
# changes.
#
# Issue 374: in a built app, whose files the build translated, it loads
# those (server/register.js). A test run never does: it is for the sources.

export TS_NODE_COMPILER_OPTIONS='{"module":"commonjs"}'

# core r103 (brief 10, H2): a test run (IS_TEST, which scripts/test.sh
# exports, so the CLIs the specs spawn have it too) compiles without
# type-checking: about 14% faster and 30-50% less memory a process. The
# full run type-checks once before the tests (tsconfig.typecheck.json),
# and so does CI's typecheck job. A run of named files doesn't: run tsc.
if [ -n "$IS_TEST" ] && [ -z "$TS_NODE_TRANSPILE_ONLY" ]; then
  export TS_NODE_TRANSPILE_ONLY=true
fi
clock=()
if [ -n "$PACIOLI_TEST_NOW" ]; then
  clock=(--require "${0:A:h}/../tests/clock.cjs")
fi
loader=(--require ts-node/register --require tsconfig-paths/register)
# A test run can take compiled copies from a folder (tests/tsCopies.js).
if [ -n "$IS_TEST" ] && [ -n "$PACIOLI_TS_COPIES" ]; then
  loader=(--require "${0:A:h}/../tests/tsCopies.js" --require tsconfig-paths/register)
fi
if [ -z "$IS_TEST" ] && [ -f "${0:A:h}/../translated/index.json" ]; then
  loader=(--require "${0:A:h}/../server/register.js")
fi
node $clock $loader $@
