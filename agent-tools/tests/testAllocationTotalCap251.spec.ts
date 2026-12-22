/**
 * Task al1 (#251): the schedule to a date is never more than its total. Each
 * month takes total ÷ months, rounded, so a very small total rounded up used
 * to pass it before the last month, and the excess was never taken back. And
 * a schedule already above its total: nothing is drafted, and it is named.
 */
import test from 'tape';
import type { ScheduleRow } from 'models/allocations/allocations';
import { allocatedTo } from 'models/allocations/allocations';
import { monthEndOf } from 'models/schedules/monthRoom';
import { roundHalfAwayFromZero } from 'utils/currency';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany, linesOf } from './allocationCompany';
import { Any } from './fa3Company';

const MONTHS = ['03', '04', '05', '06', '07', '08'].map((m) => `2026-${m}`);
let n = 0;
type Company = Awaited<ReturnType<typeof allocationCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company) => Promise<void>
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await allocationCompany(fyo, `al1c${++n}`));
  });
/** The month's end, k months from 2026-01 (k = 1: January's). */
const endOf = (k: number) => {
  const m = 2026 * 12 + k - 1;
  return monthEndOf(
    `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`
  );
};

for (const deferred of [false, true])
  inCompany(
    `${deferred ? 'income' : 'costs'} in advance: small totals, month by month`,
    async (t, c) => {
      await c.schedule('S-9', '9', 6, {}, deferred);
      await c.schedule('S-3', '3', 6, {}, deferred);
      await c.schedule('S-100', '100', 6, {}, deferred);
      const got: Record<string, number[]> = {
        'S-9': [],
        'S-3': [],
        'S-100': [],
      };
      for (const m of MONTHS) {
        const out = await c.allocate(m);
        const drafted = new Map(linesOf(out));
        for (const k of Object.keys(got)) got[k].push(drafted.get(k) ?? 0);
        t.equal(out.aboveTotal, undefined, `${m}: none above its total`);
        if (out.journalEntry) await c.post(out.journalEntry.name);
      }
      t.deepEqual(
        got,
        {
          'S-9': [2, 2, 2, 2, 1, 0],
          'S-3': [1, 1, 1, 0, 0, 0],
          'S-100': [17, 17, 17, 17, 17, 15],
        },
        'the total and no more; a larger one as before'
      );
      const v = await c.read('get_allocation_schedules', {
        asOf: '2026-08-31',
      });
      t.deepEqual(
        v.schedules.map((s: Any) => Number(s.remaining)),
        [0, 0, 0],
        'nothing is left'
      );
      t.ok(v.ties, 'and it ties');
    }
  );

test('the schedule to a date, over many totals', async (t) => {
  const fyo = getTestFyo();
  t.teardown(() => fyo.close());
  const at = (total: string, months: number, k: number) =>
    allocatedTo(
      fyo,
      { total: fyo.pesa(total), startMonth: '2026-01', months } as ScheduleRow,
      endOf(k)
    );
  const list = (total: string, ks: number[]) =>
    ks.map((k) => at(total, 60, k).float);
  // The test company has 2 decimals: 0.11 a month.
  t.deepEqual(
    list('6.30', [1, 57, 58, 59, 60]),
    [0.11, 6.27, 6.3, 6.3, 6.3],
    '6.30 over 60 months stops at 6.30 (month 59 was 6.49)'
  );
  t.deepEqual(
    list('-6.30', [1, 57, 58, 59, 60]),
    [-0.11, -6.27, -6.3, -6.3, -6.3],
    'a negative total, by size: not all of it in the first month'
  );
  let same = 0;
  const wrong: string[] = [];
  for (const months of [1, 2, 3, 7, 12, 36, 60])
    for (const total of ['0.05', '0.66', '6.30', '17.71', '100', '1234.56']) {
      const per = roundHalfAwayFromZero(fyo.pesa(total).div(String(months)), 2);
      let before = fyo.pesa(0);
      for (let k = 0; k <= months + 1; k++) {
        const now = at(total, months, k);
        const uncapped = k >= months ? fyo.pesa(total) : per.mul(String(k));
        if (now.lt(before) || now.gt(fyo.pesa(total)))
          wrong.push(`${total}/${months} at ${k}: ${now.float}`);
        if (!uncapped.gt(fyo.pesa(total))) {
          same++;
          if (!now.eq(uncapped)) wrong.push(`${total}/${months} at ${k} moved`);
        }
        before = now;
      }
    }
  t.deepEqual(wrong, [], 'never down, never above, else as before');
  t.ok(same > 500, `${same} amounts are as before`);
});

inCompany('already above by rounding, and the way back', async (t, c) => {
  await c.schedule('PB-9', '9', 6);
  await c.schedule('PB-1', '600', 6);
  // As booked before the cap: 2 a month, March to July.
  const july: string[] = [];
  for (const m of MONTHS.slice(0, 5))
    july.push(await c.byHandOn('PB-9', monthEndOf(m), 2, true));
  const out = await c.allocate('2026-08');
  t.deepEqual(linesOf(out), [['PB-1', 600]], 'the other schedule is drafted');
  t.equal(out.coveredLater, undefined, 'and named in one place only');
  const [x] = out.aboveTotal;
  t.deepEqual(
    [out.aboveTotal.length, x.schedule, x.total, x.booked, x.above],
    [1, 'PB-9', '9.00', '10.00', '1.00'],
    'named, with how far it is above'
  );
  t.deepEqual(
    x.entries.map((e: Any) => [e.name, e.draft]),
    [...july].reverse().map((name) => [name, false]),
    'and its entries, the latest first'
  );
  t.equal(
    x.words.en,
    'PB-9 has 10 booked, 1 more than its total of 9, so nothing is drafted for it. The difference comes from rounding. To correct it, cancel its latest allocations until no more than 9 is booked, then draft those months again. If those months are closed, leave it and tell your accountant.'
  );
  t.equal(
    x.words.vi,
    'PB-9 đã ghi sổ 10, nhiều hơn tổng số 9 là 1, nên không lập thêm phân bổ. Phần chênh lệch là do làm tròn. Để sửa, hãy hủy các bút toán phân bổ gần nhất của lịch này cho đến khi số đã ghi không quá 9, rồi lập lại phân bổ cho các tháng đó. Nếu các tháng đó đã khóa sổ, hãy để nguyên và báo cho kế toán.'
  );
  // What the words say to do.
  await c.discard(out.journalEntry.name);
  await c.cancel(july[4]);
  const again = await c.allocate('2026-07');
  t.deepEqual(
    linesOf(again).filter(([s]) => s === 'PB-9'),
    [['PB-9', 1]],
    'July cancelled and drafted again gets the 1 that is left'
  );
  t.equal(again.aboveTotal, undefined, 'and it is above no more');
});

inCompany(
  'above for another reason, in a draft; booked early',
  async (t, c) => {
    await c.schedule('PB-1', '600', 6);
    await c.schedule('PB-2', '600', 6);
    await c.byHandOn('PB-1', '2026-03-31', 603);
    await c.byHandOn('PB-2', '2026-03-31', 600, true);
    const out = await c.allocate('2026-04');
    t.equal(out.journalEntry, null, 'nothing is drafted');
    t.deepEqual(
      out.aboveTotal.map((x: Any) => [x.schedule, x.above]),
      [['PB-1', '3.00']],
      'booked early up to its total is not named'
    );
    const { en, vi } = out.aboveTotal[0].words;
    t.ok(
      /Check its entries, cancel the one that is wrong/.test(en) &&
        !/rounding|latest/.test(en) &&
        /drafts/.test(en),
      `half the months, 3, is not rounding: ${en}`
    );
    t.ok(
      vi.includes('kiểm tra các bút toán') &&
        vi.includes('nháp') &&
        !vi.includes('làm tròn') &&
        !vi.includes('gần nhất'),
      vi
    );
  }
);

inCompany('a small excess that rounding cannot cause', async (t, c) => {
  // 1,000,000 a month, rounded down: the months never pass the total.
  await c.schedule('PB-D', '12000005', 12);
  await c.byHandOn('PB-D', '2026-03-31', 12000010, true);
  const out = await c.allocate('2026-04');
  t.deepEqual(
    out.aboveTotal.map((x: Any) => [x.schedule, x.above]),
    [['PB-D', '5.00']],
    'it is named'
  );
  const { en, vi } = out.aboveTotal[0].words;
  t.ok(
    /Check its entries/.test(en) &&
      !/rounding/.test(en) &&
      !vi.includes('làm tròn'),
    `and rounding is not blamed: ${en}`
  );
});
