/**
 * #41: a recurring template's scheduled dates (agent-tools/recurring/
 * schedule.ts): month ends and short months, the last day, quarters from a
 * 30th, weeks across a year end, a day before the start, count and end
 * date, 29 February yearly.
 */
import test from 'tape';
import {
  describeSchedule,
  isScheduled,
  lastDateOf,
  nextAfter,
  periodsThrough,
  Schedule,
} from '../recurring/schedule';

const sch = (
  o: Partial<Schedule> & Pick<Schedule, 'frequency' | 'startDate'>
): Schedule => ({
  interval: 1,
  dayOfMonth: null,
  endDate: null,
  count: null,
  ...o,
});

test('monthly on 31: clamped to the month end, back to 31 (stepped from the start), through a leap and a common February', (t) => {
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'monthly', startDate: '2027-01-31' }),
      '2028-03-31'
    ),
    [
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
      '2027-07-31',
      '2027-08-31',
      '2027-09-30',
      '2027-10-31',
      '2027-11-30',
      '2027-12-31',
      '2028-01-31',
      '2028-02-29',
      '2028-03-31',
    ]
  );
  t.end();
});

test('-1: the last day of every month; a day of month before the start is not a period', (t) => {
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'monthly', startDate: '2028-01-15', dayOfMonth: -1 }),
      '2028-04-30'
    ),
    ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']
  );
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'monthly', startDate: '2026-01-15', dayOfMonth: 10 }),
      '2026-04-10'
    ),
    ['2026-02-10', '2026-03-10', '2026-04-10'],
    'day 10 from 15 Jan: the first is 10 Feb'
  );
  t.end();
});

test('quarterly from 30 Nov; yearly on 29 Feb; every 2 months', (t) => {
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'quarterly', startDate: '2026-11-30' }),
      '2027-12-31'
    ),
    ['2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30', '2027-11-30']
  );
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'yearly', startDate: '2028-02-29' }),
      '2032-12-31'
    ),
    ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']
  );
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'monthly', interval: 2, startDate: '2026-12-31' }),
      '2027-06-30'
    ),
    ['2026-12-31', '2027-02-28', '2027-04-30', '2027-06-30']
  );
  t.end();
});

test('weekly across a year end; every 2 weeks', (t) => {
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'weekly', startDate: '2026-12-24' }),
      '2027-01-14'
    ),
    ['2026-12-24', '2026-12-31', '2027-01-07', '2027-01-14']
  );
  t.deepEqual(
    periodsThrough(
      sch({ frequency: 'weekly', interval: 2, startDate: '2026-12-24' }),
      '2027-01-31'
    ),
    ['2026-12-24', '2027-01-07', '2027-01-21']
  );
  t.end();
});

test('count and endDate (inclusive, on and before a scheduled date); next; is scheduled', (t) => {
  const three = sch({
    frequency: 'monthly',
    startDate: '2026-01-31',
    count: 3,
  });
  t.deepEqual(
    periodsThrough(three, '2026-12-31'),
    ['2026-01-31', '2026-02-28', '2026-03-31'],
    'count 3'
  );
  t.equal(nextAfter(three, '2026-03-31'), null, 'then none');
  t.deepEqual(
    periodsThrough(
      sch({
        frequency: 'monthly',
        startDate: '2026-01-31',
        endDate: '2026-03-31',
      }),
      '2026-12-31'
    ),
    ['2026-01-31', '2026-02-28', '2026-03-31'],
    'endDate on a scheduled date: included'
  );
  t.deepEqual(
    periodsThrough(
      sch({
        frequency: 'monthly',
        startDate: '2026-01-31',
        endDate: '2026-03-30',
      }),
      '2026-12-31'
    ),
    ['2026-01-31', '2026-02-28'],
    'endDate a day before one: not'
  );
  const m = sch({ frequency: 'monthly', startDate: '2026-01-31' });
  t.deepEqual(
    [
      nextAfter(m, null),
      nextAfter(m, '2026-02-01'),
      isScheduled(m, '2026-02-28'),
      isScheduled(m, '2026-02-27'),
    ],
    ['2026-01-31', '2026-02-28', true, false]
  );
  t.end();
});

test('the last date is reckoned: as walking to it says', (t) => {
  const walked = (s: Schedule) => {
    const all = periodsThrough(s, '2100-12-31');
    return all[all.length - 1] ?? s.startDate;
  };
  const wrong: unknown[] = [];
  let cases = 0;
  for (const frequency of ['weekly', 'monthly', 'quarterly', 'yearly'] as const)
    for (const interval of [1, 2, 5])
      for (const dayOfMonth of frequency === 'weekly'
        ? [null]
        : [null, 1, 15, 30, 31, -1])
        for (const startDate of ['2026-01-31', '2026-02-14', '2028-02-29'])
          for (const endDate of [
            ...[null, '2025-06-30', '2026-01-31', '2026-02-28', '2026-03-30'],
            ...['2028-02-28', '2028-02-29', '2029-12-31', '2031-05-14'],
          ])
            for (const count of [null, 1, 3, 12]) {
              if (!endDate && !count) continue;
              cases++;
              const s = sch({
                ...{ frequency, interval, dayOfMonth },
                ...{ startDate, endDate, count },
              });
              if (lastDateOf(s) !== walked(s))
                wrong.push([s, lastDateOf(s), walked(s)]);
            }
  t.deepEqual(wrong.slice(0, 3), [], `${cases} schedules`);
  t.equal(
    lastDateOf(sch({ frequency: 'weekly', startDate: '2026-01-31' })),
    null
  );
  t.end();
});

test('in words', (t) => {
  t.equal(
    describeSchedule(sch({ frequency: 'monthly', startDate: '2026-01-31' })),
    "monthly on day 31 (the month's last day when shorter), from 2026-01-31"
  );
  t.equal(
    describeSchedule(
      sch({
        frequency: 'quarterly',
        startDate: '2026-01-01',
        dayOfMonth: -1,
        count: 4,
      })
    ),
    "quarterly on the month's last day, from 2026-01-01, 4 times"
  );
  t.equal(
    describeSchedule(
      sch({
        frequency: 'weekly',
        interval: 2,
        startDate: '2026-01-05',
        endDate: '2026-06-30',
      })
    ),
    'every 2 weeks, from 2026-01-05, until 2026-06-30'
  );
  t.end();
});
