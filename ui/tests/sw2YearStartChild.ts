/**
 * Task sw2 (ck1 F1, issue 152): run by testSw2Sweep.spec.ts in a child
 * process on a pinned clock (PACIOLI_TEST_NOW, scripts/runner.sh loads
 * tests/clock.cjs). Prints, as one JSON line, this year's first day as the
 * ui says it for a company in Asia/Ho_Chi_Minh, and the UTC clock's year.
 * Not a spec: no tape, nothing written.
 */
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { session } =
  require('../src/lib/session') as typeof import('../src/lib/session');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { calendarYearStart, today } =
  require('../src/lib/format') as typeof import('../src/lib/format');

Object.assign(session, {
  lang: 'en',
  company: {
    id: 'sample',
    name: 'Sample Household (sample)',
    currency: 'VND',
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZoneSource: 'set',
  },
});

process.stdout.write(
  `${JSON.stringify({
    now: new Date().toISOString(),
    today: today(),
    yearStart: calendarYearStart(),
    fromServer: calendarYearStart('2031-01-01'),
    utcYear: new Date().toISOString().slice(0, 4),
  })}\n`
);
