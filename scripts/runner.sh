#! /usr/bin/env zsh

# Runs a TypeScript entry point under plain Node with ts-node and the
# tsconfig path aliases.
#
# Pacioli: this used to run under Electron's Node (ELECTRON_RUN_AS_NODE)
# so that better-sqlite3's native module matched Electron's ABI. The
# headless core now targets plain Node (>= 20) and better-sqlite3 is
# built for the installed Node; see team/core-dev/notes.md.

export TS_NODE_COMPILER_OPTIONS='{"module":"commonjs"}'
node --require ts-node/register --require tsconfig-paths/register $@
