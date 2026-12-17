/**
 * #111 P2 (core2 r181): related parties under Decree 255/2026 Art. 5(2).
 * - `Party.relatedParty`/`relatedSince`/`relatedUntil` on Vietnam
 *   companies, checked on save (Product/UX words-core2-r181).
 * - relatedPartySummary: sales and purchases before VAT (returns netted),
 *   borrowed (341 credits) and lent (128 debits), on related days only;
 *   each figure ties to the party's ledger rows.
 * Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  letterOf,
  relatedAlsoOf,
  relatedAlsoText,
  relatedPartySummary,
  RELATED_PARTY_CHOICES,
} from 'models/regionalModels/vn/relatedParties';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, TEST_RETURN_REASON } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const AP = '331 - Phải trả cho người bán';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
let BANK = '';
let LOANS = '';
let LENT = '';

const accountByNumber = async (prefix: string) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as { name: string; accountNumber: string; isGroup: number }[];
  const leaf = rows
    .filter((r) => String(r.accountNumber).startsWith(prefix) && !r.isGroup)
    .sort((a, b) => (a.accountNumber < b.accountNumber ? -1 : 1))[0];
  if (!leaf) throw new Error(`no leaf account ${prefix}`);
  return leaf.name;
};

async function saveParty(values: Record<string, unknown>) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Party, values as DocValueMap);
  await doc.sync();
  return doc;
}

async function refusedParty(values: Record<string, unknown>) {
  try {
    await saveParty(values);
    return 'saved';
  } catch (error) {
    return String((error as Error).message);
  }
}

async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  day: string,
  rate: number,
  tax: string,
  quantity = 1
) {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: sales ? AR : AP,
      date: parseCalendarDate(day),
      items: [{ item: 'Dịch vụ', rate: fyo.pesa(rate), quantity, tax }],
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function journal(
  day: string,
  rows: { account: string; debit?: number; credit?: number; party?: string }[],
  entryType = 'Journal Entry'
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(day),
    accounts: rows.map((r) => ({
      account: r.account,
      debit: fyo.pesa(r.debit ?? 0),
      credit: fyo.pesa(r.credit ?? 0),
      party: r.party,
    })),
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup', async () => {
  await setupVietnam(fyo);
  BANK = await accountByNumber('112');
  LOANS = await accountByNumber('341');
  LENT = await accountByNumber('128');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: SALES,
      expenseAccount: ADMIN,
    })
    .sync();
});

test('W2: the related fields are checked on save, in Product/UX words', async (t) => {
  t.equal(
    await refusedParty({
      name: 'Bên A',
      role: 'Both',
      relatedSince: parseCalendarDate('2026-06-01'),
    }),
    "Related since is set, but the party isn't marked as related. Choose the relationship, or clear the date."
  );
  t.equal(
    await refusedParty({
      name: 'Bên A',
      role: 'Both',
      relatedUntil: parseCalendarDate('2026-06-01'),
    }),
    "Related until is set, but the party isn't marked as related. Choose the relationship, or clear the date."
  );
  t.equal(
    await refusedParty({
      name: 'Bên A',
      role: 'Both',
      relatedParty: 'a',
      relatedSince: parseCalendarDate('2026-06-01'),
      relatedUntil: parseCalendarDate('2026-03-31'),
    }),
    'Related until (2026-03-31) is before Related since (2026-06-01). Correct one of them, or clear Related until.'
  );
  const field = fyo.schemaMap.Party!.fields.find(
    (f) => f.fieldname === 'relatedParty'
  ) as unknown as { options: { value: string }[] };
  t.deepEqual(
    field.options.map((o) => o.value),
    [...'abcd', 'dd', ...'eghiklm', 'de'],
    'the 12 points of Art. 5(2) in order, then the old (đ) or (e)'
  );
  t.deepEqual(
    [...RELATED_PARTY_CHOICES, 'de'],
    field.options.map((o) => o.value),
    'the 12 to pick from; de is stored only'
  );
  t.deepEqual(
    (['d', 'dd', 'e', 'de'] as const).map(letterOf),
    ['d', 'đ', 'e', 'đ/e'],
    "Appendix I's columns"
  );
});

test('issue 111 A: the other relationships are checked on save', async (t) => {
  const also = (relatedAlso: string, relatedParty?: string) =>
    // Ended before 2026, so the summaries below don't list it.
    refusedParty({
      name: 'Bên B',
      role: 'Both',
      relatedParty,
      relatedAlso,
      relatedUntil: relatedParty && parseCalendarDate('2025-12-31'),
    });
  t.equal(
    await also('c'),
    "Other relationships are set, but the party isn't marked as related. Choose the main relationship, or clear the others.",
    'others with no main one'
  );
  t.equal(
    await also('c,z', 'a'),
    'Other relationships: "z" isn\'t a relationship under Decree 255/2026 Art. 5(2).',
    'an unknown letter'
  );
  t.ok(/"de" isn't/.test(await also('de', 'a')), 'nor the old (đ) or (e)');
  t.equal(
    await also('c,dd', 'dd'),
    'Other relationships: (đ) is already the main relationship. Leave it out of the others.',
    'the main one again'
  );
  t.equal(
    await also('c,g,c', 'a'),
    'Other relationships: (c) is given twice. Give it once.',
    'twice'
  );
  t.equal(await also('g, c', 'a'), 'saved', 'two others');
  t.deepEqual(relatedAlsoOf('g, c'), ['c', 'g'], 'read in the Decree’s order');
  t.deepEqual(
    [relatedAlsoOf(null), relatedAlsoText([]), relatedAlsoText(['e', 'dd'])],
    [[], null, 'dd,e'],
    'none, and as stored'
  );
});

test('the summary: before VAT, returns netted, loans, related days only; ties to ledger rows', async (t) => {
  // Mẹ (a), related all year: a sale, a part return, a purchase, a loan in.
  await saveParty({ name: 'Công ty mẹ', role: 'Both', relatedParty: 'a' });
  // Chị em (i), related from 2026-06-01: a sale before, one after; a loan out.
  await saveParty({
    name: 'Công ty chị em',
    role: 'Both',
    relatedParty: 'i',
    relatedSince: parseCalendarDate('2026-06-01'),
  });
  // Not related: never listed.
  await saveParty({ name: 'Khách lẻ', role: 'Customer' });
  // (k), related until 2026-03-31.
  await saveParty({
    name: 'Bên khác',
    role: 'Both',
    relatedParty: 'k',
    relatedUntil: parseCalendarDate('2026-03-31'),
  });

  const sale = await invoice(
    'sales',
    'Công ty mẹ',
    '2026-02-10',
    2_000_000,
    'VAT-10-OUT',
    5
  );
  const ret = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Công ty mẹ',
    account: AR,
    date: parseCalendarDate('2026-02-20'),
    isReturn: true,
    returnAgainst: sale.name,
    returnReason: TEST_RETURN_REASON,
    items: [
      {
        item: 'Dịch vụ',
        rate: fyo.pesa(2_000_000),
        quantity: -1,
        tax: 'VAT-10-OUT',
      },
    ],
  } as DocValueMap) as Invoice;
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  await invoice('purchase', 'Công ty mẹ', '2026-03-05', 4_000_000, 'VAT-8-IN');
  await invoice('sales', 'Khách lẻ', '2026-03-06', 9_000_000, 'VAT-10-OUT');
  await journal('2026-04-01', [
    { account: BANK, debit: 50_000_000 },
    { account: LOANS, credit: 50_000_000, party: 'Công ty mẹ' },
  ]);
  await invoice(
    'sales',
    'Công ty chị em',
    '2026-05-15',
    3_000_000,
    'VAT-10-OUT'
  );
  await invoice(
    'sales',
    'Công ty chị em',
    '2026-07-15',
    5_000_000,
    'VAT-10-OUT'
  );
  await journal('2026-08-01', [
    { account: LENT, debit: 20_000_000, party: 'Công ty chị em' },
    { account: BANK, credit: 20_000_000 },
  ]);
  const cancelled = await invoice(
    'sales',
    'Công ty chị em',
    '2026-08-10',
    7_000_000,
    'VAT-10-OUT'
  );
  await cancelled.cancel();
  await invoice('purchase', 'Bên khác', '2026-02-01', 1_000_000, 'VAT-10-IN');
  await invoice('purchase', 'Bên khác', '2026-05-01', 6_000_000, 'VAT-10-IN');

  const rows = await relatedPartySummary(fyo, '2026-01-01', '2026-12-31');
  const brief = rows.map((r) => [
    r.party,
    r.letter,
    r.relatedDays,
    r.salesTo,
    r.purchasesFrom,
    r.borrowedFrom,
    r.lentTo,
  ]);
  t.deepEqual(brief, [
    [
      'Bên khác',
      'k',
      'Related until 2026-03-31',
      '0.00',
      '1000000.00',
      '0.00',
      '0.00',
    ],
    [
      'Công ty chị em',
      'i',
      'Related from 2026-06-01',
      '5000000.00',
      '0.00',
      '0.00',
      '20000000.00',
    ],
    [
      'Công ty mẹ',
      'a',
      null,
      '8000000.00',
      '4000000.00',
      '50000000.00',
      '0.00',
    ],
  ]);
  t.equal(
    rows.find((r) => r.party === 'Công ty chị em')!.documents.length,
    2,
    'the sale after 06-01 and the loan out; not the one before, nor the cancelled one'
  );

  // The tie: Công ty mẹ's sales are its 131 rows less the invoices' VAT.
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'referenceName'],
    filters: {
      reverted: false,
      referenceName: ['in', [sale.name!, ret.name!]],
    },
  })) as { account: string; debit: string; credit: string }[];
  const sum = (acc: string) =>
    ledger
      .filter((r) => r.account === acc)
      .reduce((s, r) => s.add(r.debit).sub(r.credit), fyo.pesa(0));
  const out = ledger.find((r) => r.account.startsWith('33311'))!.account;
  t.equal(
    sum(AR).add(sum(out)).round(2),
    '8000000.00',
    'the receivable rows (8.8m) less the output VAT (0.8m)'
  );

  const half = await relatedPartySummary(fyo, '2026-01-01', '2026-03-31');
  t.deepEqual(
    half.map((r) => [r.party, r.salesTo, r.borrowedFrom]),
    [
      ['Bên khác', '0.00', '0.00'],
      ['Công ty mẹ', '8000000.00', '0.00'],
    ],
    'Q1: the sister company is not related yet; the loan is in April'
  );
});

test('core2 r184 (verify r181 S3-1, S4-1): an opening balance is not the year’s loan; the last related day counts', async (t) => {
  await saveParty({
    name: 'Bên cho vay (mẫu)',
    role: 'Both',
    relatedParty: 'b',
    relatedUntil: parseCalendarDate('2026-08-31'),
  });
  const lender = 'Bên cho vay (mẫu)';
  // A loan carried in from before, on an opening entry with the party.
  await journal(
    '2026-01-01',
    [
      { account: BANK, debit: 30_000_000 },
      { account: LOANS, credit: 30_000_000, party: lender },
    ],
    'Opening Entry'
  );
  // Borrowed on the last related day, and the day after.
  await journal('2026-08-31', [
    { account: BANK, debit: 7_000_000 },
    { account: LOANS, credit: 7_000_000, party: lender },
  ]);
  await journal('2026-09-01', [
    { account: BANK, debit: 1_000_000 },
    { account: LOANS, credit: 1_000_000, party: lender },
  ]);
  const row = (await relatedPartySummary(fyo, '2026-01-01', '2026-12-31')).find(
    (r) => r.party === lender
  )!;
  t.equal(
    Number(row.borrowedFrom),
    7_000_000,
    'the 31 August loan only: not the opening 30m, not 1 September'
  );
  t.equal(row.documents.length, 1, 'the opening entry is not a document');
});

closeTestFyo(fyo, __filename);
