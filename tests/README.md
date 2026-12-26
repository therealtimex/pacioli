# tests

`./scripts/test.sh [spec …]` runs the specs (all `**/tests/**/*.spec.ts` when none is given) under tape. `scripts/runner.sh` runs one TypeScript entry point the same way.

**Without the gallery:** `./scripts/test.sh --no-gallery=<commit>` leaves out the four specs that draw the design gallery, `ui/tests/testGalleryPages1` to `4`: about 15% of a full run. The commit is one whose own run drew it, and the option refuses when anything the gallery is drawn from has changed since. The last line then starts with `SKIP:`, as this is not a whole run. A release commit's normal run always draws it. So does GitHub in Vietnam's time zone, and not in the two others. A second run of the same commit, such as one a year ahead, takes `--no-gallery=HEAD`.

**Compiled copies:** `PACIOLI_TS_COPIES=<folder>` takes the compiled TypeScript of a test run from a folder, when the folder is there (`scripts/tsCopies.js`). A short spec then takes 3 seconds, not 23, on one core of the test farm. `node scripts/tsCopies.js --fill <folder>` fills it from this checkout. A file that has changed is compiled as ever, and added. Nothing is deleted there, so a folder that is kept grows. Leave the variable unset for a release commit's normal run, so that one run compiles everything itself.

## The pinned clock (#57)

Set `PACIOLI_TEST_NOW` to an ISO date-time and the run starts at that moment. `tests/clock.cjs`, which `scripts/runner.sh` loads only when the variable is set, does the work.

```sh
TZ=Asia/Ho_Chi_Minh PACIOLI_TEST_NOW=2027-04-01T12:00:00+07:00 ./scripts/test.sh
```

**Days ahead (task ck1, #152):** `./scripts/test.sh --ahead=<days>` sets `PACIOLI_TEST_NOW` to the real now plus that many days, and its first line names the pin. It finds a spec that passes today and fails on a later day: a fixed "today" against a real-clock write, or a fixed year against a read of this year. `--ahead=367` crosses a day, a month and a year at once. It refuses a `PACIOLI_TEST_NOW` of your own, and anything but a whole number of days.

```sh
TZ=Asia/Ho_Chi_Minh ./scripts/test.sh --shards=12 --ahead=367
```

- **What moves:** "now" is the real time plus a fixed offset. That covers `new Date()`, `Date()`, `Date.now()`, and luxon's `DateTime.now()`/`local()`.
  - The clock is shifted, not frozen: time still moves, so names unique per millisecond and timeouts behave.
  - A date built from a value (`new Date('2026-01-01')`, `new Date(ms)`) is untouched.
- **Unset:** nothing changes. `Date` is the original, and the regular matrix doesn't use the clock.
- **Out of its reach:** a file that calls `pinClock` (tests/pinClock.ts) runs on its own clock, so `--ahead` doesn't move it. Keep `pinClock` for files whose fixtures sit in one year, each with a line saying why.
- **Child processes** that inherit the environment get the same clock and offset, through `NODE_OPTIONS` and `PACIOLI_TEST_CLOCK_OFFSET`. That covers a server, `scenario.mjs` and the RTA CLI.
  - A spec that starts a child with a fresh environment passes `clockEnv()` from `tests/helpers.ts` (with `TZ`), as `server/tests/testPluginStart.spec.ts` does.
  - `PACIOLI_TEST_CLOCK_OFFSET` is `<pin>|<offset>`. It is used only when its pin is this run's; a stale one (another pin's, a bare number) is replaced.
- **What doesn't move:**
  - **File times** (mtime, ctime) are the real time; a spec comparing one with "now" stamps the file (`fs.utimesSync`), as `testRtaBackfill` does.
  - **`new Date().constructor` is the original `Date`,** not the global one, so `d.constructor === Date` is false under a pin. Nothing in the code or its libraries compares it; don't start.
  - **A browser** gets no clock (no spec starts one).
- **The core isn't changed.** It reads "today" as it always has (`new Date()`, luxon), and fyo stores a Date field as its local calendar date.
- **Writing a spec:**
  - Take "today" as the core does: the local calendar date, `toCalendarDate(new Date())` from `utils/dates`.
  - Read a date stored in a ledger entry, invoice, quote or payment with `storedCalendarDate`. In a test run `toCalendarDate` throws on one (`PACIOLI_TEST_REFUSE_STORED_DAYS`, issue 183): west of UTC it would give the day before. `tests/testCalendarDateReads.spec.ts` lists each product file that uses it, with what the value is.
  - Never `new Date().toISOString().slice(0, 10)`: that is the UTC date, which is yesterday before 07:00 in Asia/Ho_Chi_Minh and tomorrow after 16:00 in Los Angeles.
  - Date arithmetic on `YYYY-MM-DD` strings with `Date.UTC(...)` and UTC getters is fine.
- **A failure under a pin** that is the core's (a UTC date in a model, report or tool) is a finding for the lead, with file and line. Don't work around it in the spec.

### The five clock runs (on the test farm)

When to run them (lead r23):
- for #57's DONE;
- in any round that touches dates, periods or fiscal years;
- in milestone verifies.

They are not a permanent matrix leg. Merge current master into the branch first and commit. Then, from the checkout:

```sh
SHA=$(git rev-parse HEAD)
tf run --team pacioli --role <role> --rev $SHA --wait 240 --node 24.22.2 -- 'TZ=Asia/Ho_Chi_Minh PACIOLI_TEST_NOW=2027-03-31T12:00:00+07:00 ./scripts/test.sh'
tf run --team pacioli --role <role> --rev $SHA --wait 240 --node 24.22.2 -- 'TZ=Asia/Ho_Chi_Minh PACIOLI_TEST_NOW=2027-04-01T12:00:00+07:00 ./scripts/test.sh'
tf run --team pacioli --role <role> --rev $SHA --wait 240 --node 24.22.2 -- 'TZ=Asia/Ho_Chi_Minh PACIOLI_TEST_NOW=2026-12-31T12:00:00+07:00 ./scripts/test.sh'
tf run --team pacioli --role <role> --rev $SHA --wait 240 --node 24.22.2 -- 'TZ=Asia/Ho_Chi_Minh PACIOLI_TEST_NOW=2027-01-01T00:30:00+07:00 ./scripts/test.sh'
tf run --team pacioli --role <role> --rev $SHA --wait 240 --node 24.22.2 -- 'TZ=America/Los_Angeles PACIOLI_TEST_NOW=2026-12-31T23:30:00-08:00 ./scripts/test.sh'
```

| Clock | What it catches |
|---|---|
| 31 Mar 2027, 12:00 HCM | the last day of an April fiscal year (the India test company) |
| 1 Apr 2027, 12:00 HCM | the first day of the year (the helper once gave start = end here) |
| 31 Dec 2026, 12:00 HCM | the calendar year end (Vietnam's fiscal year) |
| 1 Jan 2027, 00:30 HCM | the local day and year have turned, UTC is still 31 Dec |
| 31 Dec 2026, 23:30 Los Angeles | the reverse: local is still 31 Dec, UTC is 1 Jan |

At 23:30 Los Angeles, local midnight comes 30 minutes after the test process starts. On the farm the suite takes 7 to 15 minutes, so it finishes on 31 Dec. A longer run would see the day turn, as a real one would.

Quote the run id, host and counts, as for the matrix (rule 10).

## Time budgets: opt-in only (#248)

The shared suite runs in parallel shards on loaded CI machines, so a spec asserts what it reads or computes, never how many milliseconds it took: a clock there fails on load, not on the code. A spec may print its time and check a budget only when `PACIOLI_PERF=1` is set (today: the 300-credit-note batch in `agent-tools/tests/testPointsSpent197.spec.ts`; its gate is a read count). Run it alone, on an idle machine:

```
PACIOLI_PERF=1 ./scripts/test.sh agent-tools/tests/testPointsSpent197.spec.ts
```

It's a diagnostic, not part of CI or the release checks. A performance lane, if one is wanted, gets its own dedicated machine.
