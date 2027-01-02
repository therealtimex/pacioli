/**
 * Issue 378, part C: `getForeignBalance` sums its rows as integers. It must
 * give, bit for bit, what the sum of a Money for every row gave (core-dev's
 * reading, S3-1): it decides posted amounts (a journal entry's opening
 * balance) and revaluation. The old sum is kept here as it was, and both are
 * compared on `.store`, over random rows and rows a float column can hold.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { getForeignBalance } from 'models/baseModels/JournalEntry/foreignCurrency';
import { inOneRequest } from 'models/requestReads';
import { ModelNameEnum } from 'models/types';
import { DAY, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** getForeignBalance as v0.4.56 had it, without the pending rows. */
async function oldSum(
  fyo: Fyo,
  account: string,
  date: string,
  exceptReference?: { schemaName: string; name: string }
) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'date',
      'debit',
      'credit',
      'foreignDebit',
      'foreignCredit',
      'referenceType',
      'referenceName',
    ],
    filters: { account, reverted: false },
  })) as Record<string, unknown>[];
  const pesa = (v: unknown) =>
    v === null || v === undefined || v === ''
      ? fyo.pesa(0)
      : fyo.pesa(typeof v === 'number' ? String(v) : (v as string));
  let foreign = fyo.pesa(0);
  let base = fyo.pesa(0);
  for (const r of rows) {
    if (String(r.date).slice(0, 10) > date) continue;
    if (
      exceptReference &&
      r.referenceType === exceptReference.schemaName &&
      r.referenceName === exceptReference.name
    )
      continue;
    foreign = foreign.add(pesa(r.foreignDebit)).sub(pesa(r.foreignCredit));
    base = base.add(pesa(r.debit)).sub(pesa(r.credit));
  }
  return { foreign, base };
}

/** A made-up random number generator, the same every run. */
function random(seed: number) {
  let x = seed;
  return () => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return x / 2147483648;
  };
}

/** Values a float column can hold: noise, many digits, half-way digits. */
const ODD = [
  0.1 + 0.2,
  1.23456789012345,
  // Not below 1e-6: the Float column gives that back as "5e-12", which pesa
  // refuses, before and after (the last case).
  '0.000005',
  '-0.0000049999',
  -0,
  123456789.98765432,
  '0.000001',
  '0.3',
  '12.50000000000000',
  '-7.000000000006',
  '',
  null,
];

withCompany('378: the integer sum is the Money sum', async (t, c: Any) => {
  const { fyo } = c;
  await c.tool('create_account', {
    name: 'Bank EUR',
    parentAccount: 'Bank Accounts',
    isGroup: false,
    currency: 'EUR',
  });
  const recv = await c.leaf({ accountType: 'Receivable' });
  const first = (
    await c.tool('create_draft_journal_entry', {
      date: DAY,
      entryType: 'Journal Entry',
      userRemark: 'synthetic',
      lines: [
        { account: 'Bank EUR', foreignDebit: '1000.00', exchangeRate: '30' },
        { account: recv, credit: '30000.00', party: 'Buyer' },
      ],
    })
  ).name as string;
  await c.decide(await c.ask(first, 'JournalEntry'));
  await c.post(first, 'JournalEntry');
  const [row] = await c.knex('AccountingLedgerEntry').where({
    account: 'Bank EUR',
  });
  const next = random(378);
  const value = () => {
    const r = next();
    if (r < 0.3) return ODD[Math.floor(next() * ODD.length)];
    if (r < 0.6) return Math.round(next() * 1e6) / 100;
    return next() * 1e4;
  };
  // Dated around DAY in both stored forms, some on the day itself.
  const days = ['2026-02-27', '2026-03-01', DAY, '2026-03-03', '2026-04-01'];
  const dateOf = () => {
    const d = days[Math.floor(next() * days.length)];
    return next() < 0.5 ? d : `${d}T${next() < 0.5 ? '00:00:00' : '23:59:59'}`;
  };
  await c.knex.transaction(async (trx: Any) => {
    for (let i = 0; i < 1000; i += 50)
      await trx('AccountingLedgerEntry').insert(
        Array.from({ length: 50 }, (_, k) => ({
          ...row,
          name: String(800000 + i + k),
          date: dateOf(),
          referenceName: k % 7 ? row.referenceName : `JV-OTHER-${k}`,
          debit: value(),
          credit: value(),
          foreignDebit: value(),
          foreignCredit: value(),
        }))
      );
    // The account stays in debit: the entry posted below only adds to it, and
    // settles no exchange difference.
    await trx('AccountingLedgerEntry').insert({
      ...row,
      name: '801000',
      debit: 1e12,
      foreignDebit: 1e11,
    });
  });
  const except = { schemaName: 'JournalEntry', name: first };
  for (const date of ['2026-02-28', DAY, `${DAY}T12:00:00`, '2026-12-31'])
    for (const ex of [undefined, except]) {
      const a = await oldSum(fyo, 'Bank EUR', date, ex);
      const b = await getForeignBalance(fyo, 'Bank EUR', date, ex);
      t.deepEqual(
        [b.foreign.store, b.base.store],
        [a.foreign.store, a.base.store],
        `${date}${ex ? ', without the first entry' : ''}: the same, bit for bit`
      );
    }
  const sameDay = await getForeignBalance(fyo, 'Bank EUR', DAY);
  const dayBefore = await getForeignBalance(fyo, 'Bank EUR', '2026-03-01');
  t.notEqual(
    sameDay.foreign.store,
    dayBefore.foreign.store,
    'rows dated on the day itself, also with a time, are in'
  );

  // Kept for one request (core-dev's C2): the same request reads, writes
  // through fyo.db (another entry posts), and reads again.
  const LATE = '2026-12-31';
  const same = async (what: string, date = DAY) => {
    const a = await oldSum(fyo, 'Bank EUR', date);
    const b = await getForeignBalance(fyo, 'Bank EUR', date);
    t.deepEqual(
      [b.foreign.store, b.base.store],
      [a.foreign.store, a.base.store],
      what
    );
    return b.foreign.store;
  };
  await inOneRequest(fyo, async () => {
    await same('in a request: the same');
    const before = await same('in a request, another day: the same', LATE);
    const second = (
      await c.tool('create_draft_journal_entry', {
        // After every made-up row: foreign entries post in date order.
        date: '2026-04-02',
        entryType: 'Journal Entry',
        userRemark: 'synthetic',
        lines: [
          { account: 'Bank EUR', foreignDebit: '7.00', exchangeRate: '30' },
          { account: recv, credit: '210.00', party: 'Buyer' },
        ],
      })
    ).name as string;
    await c.decide(await c.ask(second, 'JournalEntry'));
    await c.post(second, 'JournalEntry');
    const after = await same('in a request, after a posting: the same', LATE);
    t.notEqual(after, before, 'in a request, the posting is in');
    // A cancel is an update (`reverted`): the count sees it too.
    await c.decide(await c.ask(second, 'JournalEntry', { action: 'cancel' }));
    await c.tool('cancel_document', {
      schemaName: 'JournalEntry',
      name: second,
    });
    t.equal(
      await same('in a request, after the cancel: the same', LATE),
      before,
      'in a request, the cancel is in'
    );
  });

  // A delimiter pesa takes, the same in both; a "+" it refuses.
  await c.knex('AccountingLedgerEntry').insert({
    ...row,
    name: '899998',
    foreignDebit: '1,000.50',
  });
  await same('a value with a delimiter: the same');
  await c.knex('AccountingLedgerEntry').where({ name: '899998' }).delete();

  // A value pesa refuses fails the same way in both.
  await c.knex('AccountingLedgerEntry').insert({
    ...row,
    name: '899999',
    foreignDebit: 1e-7,
  });
  const why = async (run: () => Promise<unknown>) =>
    run().then(
      () => 'no error',
      (e: Error) => e.message
    );
  t.equal(
    await why(() => getForeignBalance(fyo, 'Bank EUR', DAY)),
    await why(() => oldSum(fyo, 'Bank EUR', DAY)),
    'an exponent: the same error as before'
  );

  // The rows above are made up to read, not books: gone before the close.
  await c
    .knex('AccountingLedgerEntry')
    .where('name', '>=', '800000')
    .andWhere('name', '<=', '899999')
    .delete();
});
