TEST_PATH=$@

if [ $# -eq 0 ]
  then
    TEST_PATH=./**/tests/**/*.spec.ts
fi

export IS_TEST=true
# Pacioli (lead core2-task r10 item 5): the exit status is tape's, not
# tap-spec's, so a failing test fails the run.
set -o pipefail
./scripts/runner.sh ./node_modules/.bin/tape $TEST_PATH | ./node_modules/.bin/tap-spec