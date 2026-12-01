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

export TS_NODE_COMPILER_OPTIONS='{"module":"commonjs"}'
clock=()
if [ -n "$PACIOLI_TEST_NOW" ]; then
  clock=(--require "${0:A:h}/../tests/clock.cjs")
fi
node $clock --require ts-node/register --require tsconfig-paths/register $@
