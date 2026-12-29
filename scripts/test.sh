#!/bin/sh
# Runs the specs given (files or patterns), or every spec, under tape.
#
# Named specs run transpile-only (scripts/runner.sh): no type errors. So
# the local check before a handoff is the touched specs plus
# `npx tsc -p tsconfig.typecheck.json` (and `yarn ui:typecheck` and
# `yarn gallery:typecheck` for ui code), each exit code quoted in the DONE
# (shared-rules, from core r103). The full run (no arguments) type-checks
# first, then runs the suite in shards (scripts/testShards.js; --shards N).
#
# #55 (lead tools-task r34):
# - POSIX sh, by the shebang: the result doesn't depend on the caller's shell.
# - The default pattern is quoted, so tape expands it with its own glob
#   (`**` across folders). Unquoted, a shell expands `**` as `*` (one folder
#   level) and would run only what that happens to match.
# - The run prints how many spec files it found, and the default run fails
#   when a spec file git tracks isn't among the files matched, so a
#   pattern that silently matches fewer files (a moved folder, a shell
#   expanding it) can't pass as a green run.
# - Task ci1: that floor is read from git (scripts/specFloor.js), not a
#   hand-edited MIN_SPEC_FILES, so adding or removing a spec edits nothing
#   here. (The old number's history is in git: `git log -p scripts/test.sh`.)

# core r103 (brief 10, H1): `--shards N` (or PACIOLI_TEST_SHARDS) runs the
# files in N tape processes in parallel (scripts/testShards.js). It is taken
# out of the arguments here; the rest are the files or patterns, as before.
#
# Several named files run in as many processes as the machine has cores and
# memory for (scripts/testShards.js, `namedCount`); one file, or little memory:
# one process. `--shards=1` or PACIOLI_TEST_SHARDS=1 asks for one. The results
# then come together at the end, not as each file runs.
#
# Task ck1 (#152): `--ahead=<days>` (or `--ahead <days>`) runs the specs as
# if it were that many days later: PACIOLI_TEST_NOW (tests/clock.cjs) is set
# to the real now plus those days, and the first line says so. It finds a
# spec that passes today and fails on a later day (a fixed "today" against a
# real-clock write, a fixed year against this year's read). It can't be
# combined with a PACIOLI_TEST_NOW of your own.
#
# Task ci2: `--part <i>/<n>` runs part i of n of the files, so a leg can be
# spread over n machines. scripts/testShards.js divides them as it divides
# shards, so each file is in exactly one part; a part without files fails.
#
# `--no-gallery=<commit>` leaves out the specs that draw the design
# gallery (scripts/noGallery.js). It refuses when the gallery isn't as it was
# at that commit, whose own run drew it. The last line then says SKIP, so
# nobody takes the run for a whole one (push-gated.sh refuses it by that).
asked="${PACIOLI_TEST_SHARDS:-}"
part=
part_given=
ahead=
ahead_given=
gallery=
gallery_given=
n=$#
while [ "$n" -gt 0 ]; do
  a=$1
  shift
  n=$((n - 1))
  case "$a" in
    --shards)
      asked=${1:-}
      [ "$n" -gt 0 ] && { shift; n=$((n - 1)); }
      ;;
    --shards=*) asked=${a#--shards=} ;;
    --part)
      part_given=1
      part=${1:-}
      [ "$n" -gt 0 ] && { shift; n=$((n - 1)); }
      ;;
    --part=*)
      part_given=1
      part=${a#--part=}
      ;;
    --ahead)
      ahead_given=1
      ahead=${1:-}
      [ "$n" -gt 0 ] && { shift; n=$((n - 1)); }
      ;;
    --no-gallery | --no-gallery=*)
      gallery_given=1
      case "$a" in *=*) gallery=${a#--no-gallery=} ;; esac
      ;;
    --ahead=*)
      ahead_given=1
      ahead=${a#--ahead=}
      ;;
    *) set -- "$@" "$a" ;;
  esac
done
case "$asked" in
  '') ;;
  *[!0-9]* | 0)
    echo "scripts/test.sh: --shards must be a whole number of 1 or more, not \"$asked\"" >&2
    exit 1
    ;;
esac
if [ -n "$part_given" ]; then
  part_i=${part%%/*}
  part_n=${part#*/}
  case "$part" in
    */*) part_ok=1 ;;
    *) part_ok=0 ;;
  esac
  case "$part_i" in '' | *[!0-9]*) part_ok=0 ;; esac
  case "$part_n" in '' | *[!0-9]*) part_ok=0 ;; esac
  if [ "$part_ok" -eq 1 ]; then
    [ "$part_i" -ge 1 ] && [ "$part_i" -le "$part_n" ] || part_ok=0
  fi
  if [ "$part_ok" -eq 0 ]; then
    echo "scripts/test.sh: --part must be like 1/3 (part 1 of 3), not \"$part\"" >&2
    exit 1
  fi
fi
if [ -n "$gallery_given" ] && [ -z "$gallery" ]; then
  echo "scripts/test.sh: --no-gallery needs the commit whose run drew the gallery: --no-gallery=<commit>" >&2
  exit 1
fi
if [ -n "$ahead_given" ]; then
  case "$ahead" in
    '' | *[!0-9]*) ahead_ok=0 ;;
    *) [ "$ahead" -ge 1 ] && ahead_ok=1 || ahead_ok=0 ;;
  esac
  if [ "$ahead_ok" -eq 0 ]; then
    echo "scripts/test.sh: --ahead must be a whole number of days, 1 or more, not \"$ahead\"" >&2
    exit 1
  fi
  if [ -n "${PACIOLI_TEST_NOW:-}" ]; then
    echo "scripts/test.sh: --ahead and PACIOLI_TEST_NOW=$PACIOLI_TEST_NOW both set the clock: give one" >&2
    exit 1
  fi
  PACIOLI_TEST_NOW=$(node -e 'process.stdout.write(new Date(Date.now() + Number(process.argv[1]) * 86400000).toISOString())' "$ahead") || exit 1
  export PACIOLI_TEST_NOW
  echo "scripts/test.sh: $ahead day(s) ahead: the clock starts at $PACIOLI_TEST_NOW (PACIOLI_TEST_NOW)"
fi

if [ $# -eq 0 ]; then
  set -- './**/tests/**/*.spec.ts'
  default=1
else
  default=0
fi

# The files tape will load: each pattern by tape's own glob (its own copy,
# so the count can't drift from what tape loads; verifier-2 r37 note 2),
# each plain argument as itself. A plain argument that doesn't exist is
# refused here, so a sharded run can't drop it and go green (verifier-2
# r103 S2-1; tape itself fails on it in one process).
count=$(node -e '
  const fs = require("fs");
  // As tape itself resolves it, from its own folder.
  const glob = require("module").createRequire(require.resolve("tape"))("glob");
  let n = 0;
  const missing = [];
  for (const a of process.argv.slice(1))
    if (glob.hasMagic(a)) n += glob.sync(a).length;
    else if (fs.existsSync(a)) n += 1;
    else missing.push(a);
  if (missing.length) {
    process.stderr.write("scripts/test.sh: no such spec file: " + missing.join(", ") + "\n");
    process.exit(1);
  }
  process.stdout.write(String(n));
' "$@") || exit 1
echo "scripts/test.sh: $count spec file(s)"
if [ "$count" -eq 0 ]; then
  echo "scripts/test.sh: no spec file matches: $*" >&2
  exit 1
fi
# Task ci1: the full run's floor is every spec file git tracks; it names
# any the pattern missed (scripts/specFloor.js), and stops the run before
# the type-check and the shards.
if [ "$default" -eq 1 ]; then
  node ./scripts/specFloor.js "$@" >/dev/null || exit 1
fi

# Without the gallery's drawing, once the whole list is known to be right.
left_out=0
if [ -n "$gallery_given" ]; then
  files=$(node ./scripts/noGallery.js "$gallery" "$@") || exit 1
  [ -n "$files" ] || {
    echo "scripts/test.sh: --no-gallery leaves no spec file to run" >&2
    exit 1
  }
  set --
  while IFS= read -r file; do set -- "$@" "$file"; done <<FILES
$files
FILES
  left_out=$((count - $#))
fi
# The run's last words, and its exit status.
finish() {
  [ "$left_out" -eq 0 ] ||
    echo "SKIP: this is not a whole run: $left_out spec file(s) that draw the gallery were left out, as nothing in it changed since $gallery (--no-gallery)"
  exit "$1"
}

export IS_TEST=true

# Issue 183: in a test run, utils/dates.ts's toCalendarDate throws on a day
# as stored (midnight UTC), in every time zone. Read that with
# storedCalendarDate: toCalendarDate gives the day before west of UTC.
export PACIOLI_TEST_REFUSE_STORED_DAYS=1

# core r103 (brief 10, H2): the tests run transpile-only (scripts/runner.sh),
# so the full run type-checks once first: the server, agent-tools, the
# tests and ui/tests (tsconfig.typecheck.json). A type error fails the run
# here, once. PACIOLI_TEST_TYPECHECK=0 skips it where a job of its own has
# done it (CI's typecheck job).
if [ "$default" -eq 1 ] && [ "${PACIOLI_TEST_TYPECHECK:-1}" != 0 ]; then
  echo "scripts/test.sh: type-checking (tsc -p tsconfig.typecheck.json)"
  node ./node_modules/typescript/bin/tsc -p tsconfig.typecheck.json || {
    echo "scripts/test.sh: the type-check failed: no test was run" >&2
    exit 1
  }
fi

# The shards: as asked; else, for the full run, scripts/testShards.js picks
# (min(4, cores), fewer when memory is short), and for several named files too,
# by a rule of their own. When that is one process, it is this one, below.
named=
if [ -n "$asked" ]; then
  shards=$asked
elif [ "$default" -eq 1 ]; then
  shards=auto
elif [ "$((count - left_out))" -le 1 ]; then
  shards=1
else
  shards=$(node ./scripts/testShards.js --how-many "$((count - left_out))") || exit 1
  [ "$shards" = 1 ] && [ -z "$part" ] || {
    shards=auto
    named=1
  }
fi
if [ "$shards" != 1 ] || [ -n "$part" ]; then
  [ "$shards" = auto ] && shards=0
  export PACIOLI_TEST_PART="$part" PACIOLI_TEST_SHARDS_ASKED="$shards" PACIOLI_TEST_NAMED="$named"
  # exec, so that what stops this process stops the run.
  [ "$left_out" -eq 0 ] && exec node ./scripts/testShards.js "$@"
  node ./scripts/testShards.js "$@"
  finish $?
fi
# #55: each spec file runs as if alone in the tape process
# (tests/harness/isolate.ts): env, umask, cwd and the repo's class methods
# are put back around every file, and its temp folders removed.
# Pacioli (lead core2-task r10 item 5; verifier-2 r33): the run fails when
# tape (a failing test) or tap-spec fails. POSIX sh, as dash has no
# pipefail: each side of the pipe writes its exit status to fd 3, which is
# read back here; tap-spec's output goes to the real stdout (fd 4).
exec 4>&1
statuses=$(
  {
    { ./scripts/runner.sh ./node_modules/.bin/tape -r ./tests/harness/isolate.ts "$@" 3>&- 4>&-; echo $? >&3; } |
      ./node_modules/.bin/tap-spec 3>&- >&4 4>&-
    echo $? >&3
  } 3>&1
)
exec 4>&-
for status in $statuses; do
  [ "$status" -eq 0 ] || finish "$status"
done
finish 0
