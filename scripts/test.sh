TEST_PATH=$@

if [ $# -eq 0 ]
  then
    TEST_PATH=./**/tests/**/*.spec.ts
fi

export IS_TEST=true
# Pacioli (lead core2-task r10 item 5; verifier-2 r33): the run fails when
# tape (a failing test) or tap-spec fails. POSIX sh, as dash has no
# pipefail: each side of the pipe writes its exit status to fd 3, which is
# read back here; tap-spec's output goes to the real stdout (fd 4).
exec 4>&1
statuses=$(
  {
    { ./scripts/runner.sh ./node_modules/.bin/tape $TEST_PATH 3>&- 4>&-; echo $? >&3; } |
      ./node_modules/.bin/tap-spec 3>&- >&4 4>&-
    echo $? >&3
  } 3>&1
)
exec 4>&-
for status in $statuses; do
  [ "$status" -eq 0 ] || exit "$status"
done
