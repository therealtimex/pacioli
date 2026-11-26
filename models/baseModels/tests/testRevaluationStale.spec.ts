/**
 * Spike 04 r2 item 10 (agent-verify s04 r3 §4.1): a revaluation draft is
 * rebuilt from its basis at submit; if the books moved since it was drafted
 * (another revaluation, a receipt on the account), it is refused with
 * REVALUATION_STALE and stays an editable draft. Spike 04 r3: the basis is
 * fixed once written (REVALUATION_BASIS_LOCKED). Synthetic figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import {
  getForeignBalance,
  revalueForeignCurrencyAccounts,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { postingContent } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
let USD = '';
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const DAY = '2026-12-31';

type Row = Record<string, unknown>;

async function entry(day: string, accounts: Row[]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
  await je.sync();
  await je.submit();
  return je;
}

async function draft(rate: string) {
  const result = await revalueForeignCurrencyAccounts(fyo, {
    date: DAY,
    rates: { USD: rate },
    accounts: ['1122-01'],
  });
  return fyo.doc.getDoc(ModelNameEnum.JournalEntry, result.journalEntry!, {
    skipDocumentCache: true,
  });
}

async function posted(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map(
      (r) =>
        `${String(r.account).split(' - ')[0]} ${fyo
          .pesa(r.debit as string)
          .sub(r.credit as string)
          .round(0)}`
    )
    .sort();
}

async function balance() {
  const b = await getForeignBalance(fyo, USD, DAY);
  return [b.foreign.round(2), b.base.round(0)];
}

/** Submitting `doc` is refused as stale; it stays an editable draft. */
async function stale(t: Test, doc: Doc, msg: string) {
  try {
    await doc.submit();
    t.fail(`${msg}: posted`);
    return;
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'REVALUATION_STALE',
      `${msg}: REVALUATION_STALE (${String((error as Error).message).slice(
        0,
        160
      )})`
    );
    t.doesNotMatch(
      String((error as Error).message),
      /revalueForeignCurrencyAccounts|\w+\(\)/,
      `${msg}: the message names no internal function (Spike 05 WP1.4)`
    );
  }

  const stored = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, doc.name!, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    [doc.submitted, stored.submitted, await posted(doc.name!)],
    [false, false, []],
    `${msg}: still a draft, nothing posted`
  );
  await stored.setAndSync({ userRemark: 'checked' });
  t.equal(stored.userRemark, 'checked', `${msg}: and editable`);
}

test('setup: a USD account with USD 100 at 25,000', async (t) => {
  await setupVietnam(fyo);
  USD = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-01',
      name: 'Ngân hàng A - USD',
      currency: 'USD',
    })
  ).name;
  await entry('2026-06-01', [
    { account: USD, foreignDebit: 100, exchangeRate: 25000 },
    { account: CAPITAL, credit: fyo.pesa(2500000) },
  ]);
  t.deepEqual(await balance(), ['100.00', '2500000']);
});

test('the draft records its basis, and the approval hash covers it', async (t) => {
  const je = await draft('25400');
  t.deepEqual(
    JSON.parse(je.revaluationBasis as string),
    { date: DAY, rates: { USD: '25400' }, accounts: ['1122-01'] },
    'revaluationBasis: date, rates, accounts'
  );
  t.equal(
    postingContent(je).revaluationBasis,
    je.revaluationBasis,
    'in the posting content'
  );
  const plain = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(DAY),
    accounts: [],
  } as DocValueMap);
  t.notOk(
    'revaluationBasis' in postingContent(plain),
    'an ordinary entry has no revaluationBasis key (its hash is unchanged)'
  );
  await je.delete();
});

test('two drafts: the first posts, the second is refused', async (t) => {
  const a = await draft('25400');
  const b = await draft('25400');
  await a.submit();
  t.deepEqual(
    await posted(a.name!),
    ['1122-01 40000', '4131 -40000', '4131 40000', '515 -40000'],
    'A posts USD +40,000 (100 × 25,400 − 2,500,000) via 4131 to 515'
  );
  t.deepEqual(await balance(), ['100.00', '2540000']);
  await stale(t, b, 'B, drafted before A posted');
  t.deepEqual(
    await balance(),
    ['100.00', '2540000'],
    'the balance is unchanged'
  );
  await b.delete();
});

test('a receipt after the draft: refused; drafting again posts exactly', async (t) => {
  const c = await draft('25600');
  // USD 10 received on the revaluation day (the same day as A's row).
  await entry(DAY, [
    { account: USD, foreignDebit: 10, exchangeRate: 25500 },
    { account: SALES, credit: fyo.pesa(255000) },
  ]);
  t.deepEqual(await balance(), ['110.00', '2795000']);
  await stale(t, c, 'C, drafted before the receipt');

  const d = await draft('25600');
  await d.submit();
  t.deepEqual(
    await posted(d.name!),
    ['1122-01 21000', '4131 -21000', '4131 21000', '515 -21000'],
    'D: 110 × 25,600 − 2,795,000 = +21,000'
  );
  t.deepEqual(await balance(), ['110.00', '2816000'], 'USD 110 at 25,600');
  await c.delete();
});

test('an edited draft is refused, not adjusted', async (t) => {
  // At 25,700: USD Dr 11,000 / 4131 Cr 11,000, then 4131 Dr / 515 Cr 11,000.
  const e = await draft('25700');
  const rows = e.accounts as Doc[];
  const isZero = (m: unknown) => (m as { isZero(): boolean }).isZero();
  const usdLine = rows.find((r) => r.account === USD)!;
  const revalCredit = rows.find(
    (r) => String(r.account).startsWith('4131') && !isZero(r.credit)
  )!;
  // Still balanced: USD and 4131's credit both 12,000.
  await usdLine.set('debit', fyo.pesa(12000));
  await revalCredit.set('credit', fyo.pesa(12000));
  await e.sync();
  await stale(t, e, 'a draft whose USD line was changed to 12,000');

  const f = await draft('25700');
  await f.set('date', parseCalendarDate('2027-01-05'));
  await f.sync();
  await stale(t, f, 'a draft whose date was changed');
  await e.delete();
  await f.delete();
});

test('r3: the basis is locked once written', async (t) => {
  const g = await draft('25800');
  const basis = g.revaluationBasis as string;
  // A receipt makes g stale; clearing or changing the basis must not
  // let it post.
  await entry(DAY, [
    { account: USD, foreignDebit: 5, exchangeRate: 25500 },
    { account: SALES, credit: fyo.pesa(127500) },
  ]);
  for (const [label, value] of [
    ['cleared', ''],
    ['set to null', null],
    ['changed to other rates', basis.replace('25800', '25900')],
  ] as const) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, g.name!, {
      skipDocumentCache: true,
    });
    try {
      await doc.setAndSync({ revaluationBasis: value });
      t.fail(`${label}: saved`);
    } catch (error) {
      t.equal(
        (error as { code?: string }).code,
        'REVALUATION_BASIS_LOCKED',
        `${label}: REVALUATION_BASIS_LOCKED`
      );
    }
  }

  const stored = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, g.name!, {
    skipDocumentCache: true,
  });
  t.equal(stored.revaluationBasis, basis, 'the stored basis is unchanged');
  await stale(t, stored, 'and the draft is still refused as stale');

  // An ordinary draft cannot gain a basis either.
  const plain = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(DAY),
    accounts: [
      { account: SALES, debit: fyo.pesa(1000) },
      { account: CAPITAL, credit: fyo.pesa(1000) },
    ],
  } as DocValueMap);
  await plain.sync();
  try {
    await plain.setAndSync({ revaluationBasis: basis });
    t.fail('an ordinary draft gained a basis');
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'REVALUATION_BASIS_LOCKED',
      'an ordinary draft cannot gain a basis'
    );
  }

  // Other edits to a revaluation draft are still allowed (and checked at
  // submit), and re-drafting makes a new entry that posts.
  const h = await draft('25800');
  t.notEqual(h.name, g.name, 're-drafting makes a new entry');
  await h.submit();
  t.ok(h.submitted, 'and it posts');
  await fyo.doc
    .getDoc(ModelNameEnum.JournalEntry, g.name!)
    .then((d) => d.delete());
  await fyo.doc
    .getDoc(ModelNameEnum.JournalEntry, plain.name!, {
      skipDocumentCache: true,
    })
    .then((d) => d.delete());
});

test('the ledger balances', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { reverted: false },
  })) as Row[];
  t.equal(
    rows
      .reduce(
        (a, r) => a.add(r.debit as string).sub(r.credit as string),
        fyo.pesa(0)
      )
      .round(2),
    '0.00'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
