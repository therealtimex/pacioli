/**
 * Task al1 (#255, Product/UX S2): the schedules page shows a cancelled or
 * returned source's words in Polish too. Each of the returned words' cases
 * says the same names and amounts in each language.
 */
import test from 'tape';
import {
  returnedWords,
  stillPostedWords,
} from 'models/allocations/returnedWords';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { allocationCompany } from './allocationCompany';
import { Any } from './fa3Company';

/** What a sentence names: documents, schedules, amounts and months, sorted. */
const factsOf = (text: string) =>
  text
    .replace(/(\d)[,.\u00a0](?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d{2})\/(\d{4})/g, '$2-$1')
    .match(/[A-Z]+-[A-Z0-9]+|\d{4}-\d{2}|\d+/g)!
    .sort();

test('returned: every case names the same in each language', async (t) => {
  const fyo = getTestFyo();
  t.teardown(() => fyo.close());
  const base = {
    schedule: 'PB-A',
    source: 'PINV-B',
    returns: ['PINV-R'],
    amount: fyo.pesa(3000000),
    left: fyo.pesa(9000000),
    booked: fyo.pesa(1000000),
    monthly: fyo.pesa(800000),
    from: '2026-04' as string | null,
    newer: [] as string[],
    rest: null as Any,
    opening: false,
    drafts: [] as string[],
    account: '242 - Prepaid',
    target: '6422 - Costs',
    differs: fyo.pesa(-500000),
    untouched: false,
    most: fyo.pesa(0),
    ahead: fyo.pesa(0),
  };
  const above = { differs: fyo.pesa(700000) };
  const cases: [string, Any][] = [
    ['reduced', {}],
    ['reduced', { from: null }],
    ['reduced', { returns: ['PINV-R', 'PINV-S'], drafts: ['JV-D'] }],
    ['reduced', { drafts: ['JV-D', 'JV-E'] }],
    ['nothing-left', { left: fyo.pesa(0) }],
    ['nothing-left', { left: fyo.pesa(0), opening: true }],
    ['stopped', {}],
    ['stopped', { newer: ['PB-N'] }],
    ['stopped', { newer: ['PB-N', 'PB-M'], rest: fyo.pesa(2000000) }],
    ['stopped', { newer: ['PB-N'], rest: fyo.pesa(0) }],
    ['stopped', { newer: ['PB-N', 'PB-M'], rest: fyo.pesa(0) }],
    ['too-much-booked', { booked: fyo.pesa(9500000) }],
    ['too-much-booked', { left: fyo.pesa(0) }],
    ['too-much-booked', { untouched: true }],
    ['too-much-booked', { left: fyo.pesa(0), untouched: true }],
    ['too-much-booked', above],
    ['too-much-booked', { left: fyo.pesa(0), ...above }],
    ['too-much-booked', { differs: fyo.pesa(0) }],
    ['reduced', { ...above, most: fyo.pesa(800000) }],
    ['reduced', { ...above, most: fyo.pesa(600000) }],
    ['reduced', { differs: fyo.pesa(0), ahead: fyo.pesa(400000) }],
  ];
  const seen = new Set<string>();
  for (const [state, x] of cases) {
    const w = returnedWords(fyo, { ...base, ...x, state } as Any);
    for (const l of ['vi', 'pl'] as const)
      t.deepEqual(
        [...new Set(factsOf(w[l]))],
        [...new Set(factsOf(w.en))],
        `${state} ${l}: ${w[l]}`
      );
    seen.add(w.pl);
  }
  t.equal(seen.size, cases.length, 'and each case has its own Polish');
});

test('cancelled, still posted: the same in each language', async (t) => {
  const fyo = getTestFyo();
  t.teardown(() => fyo.close());
  const seen = new Set<string>();
  for (const differs of [0, -2000000, -1000000, 3000000]) {
    const w = stillPostedWords(
      fyo,
      '242 - Prepaid',
      'JV-A, JV-B',
      fyo.pesa(2000000),
      fyo.pesa(differs)
    );
    for (const l of ['vi', 'pl'] as const)
      t.deepEqual(
        [...new Set(factsOf(w[l]))],
        [...new Set(factsOf(w.en))],
        `${differs} ${l}: ${w[l]}`
      );
    seen.add(w.pl);
  }
  t.equal(seen.size, 4, 'and each case has its own Polish');
});

test('cancelled: in Polish, as in English', async (t) => {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const token = process.env.PACIOLI_APPROVER_TOKEN;
  t.teardown(async () => {
    if (token === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = token;
    await fyo.close();
  });
  const c = await allocationCompany(fyo, 'al1pl');
  const source = await c.schedule('PB-1', '12000000', 12);
  const draft = (await c.allocate('2026-03')).journalEntry.name;
  await c.cancel(source);
  const v = await c.read('get_allocation_schedules', { asOf: '2026-03-31' });
  const { en, pl } = v.sourceCancelled[0].words;
  t.deepEqual(factsOf(pl), factsOf(en), pl);
  t.ok(
    pl.includes('jest anulowany') && pl.includes(`Szkicu ${draft}`),
    'with the draft to remove'
  );
});
