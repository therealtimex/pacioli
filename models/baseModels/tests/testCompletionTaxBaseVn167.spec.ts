/**
 * #167 (task tb1, lead's OK 12-15): in Vietnam, a credit note that
 * completes a sale with an invoice discount before tax posts its lines
 * net of what is left of the sale's discount, as its draft (and so its
 * approval preview) showed, and the sale and its notes net to 0 on every
 * account and in the VAT invoice list.
 *
 * A Vietnamese company nets each line's share of an invoice discount
 * into the line (lead L-2, #122): no discount row. The ledger is posted
 * when the note is already stored, so it reads Invoice.storedTaxBaseWay.
 * A completing note takes back the VAT that is left (getReturnCompletion),
 * which may round to neither way; then the stored totals decided, and
 * before tax they can't tell, so the note was read "old".
 *
 * - One line, 3 × 33,330 with 7,000 off, refunded 1 at a time:
 *   fail-before (master 8c19970a), the third note's draft shows its line
 *   at 30,996 and no discount, but it posted 33,330 to revenue and 2,334
 *   as a discount, leaving 5113 at +2,334 after the full refund.
 * - Two lines on two revenue accounts (10% and 0%), the #167 example in
 *   đồng: fail-before, the completing note took its own spread
 *   (97,368 / 87,632), not what was left (97,369 / 87,631), leaving 1 đồng
 *   on each account and in each rate of the VAT invoice list.
 *
 * Synthetic company and figures (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { postingOf } from 'agent-tools/postingPreview';
import { ModelNameEnum } from 'models/types';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test, { Test } from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const SERVICES = '5113 - Doanh thu cung cấp dịch vụ';
const GOODS = '5111 - Doanh thu bán hàng hóa';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CUSTOMER = 'Khách hàng Mẫu';
const SERVICE = 'Dịch vụ mẫu';
const GOOD = 'Hàng xuất khẩu mẫu';
const DAY = '2026-03-10';

type Line = {
  item: string;
  rate: number;
  quantity: number;
  tax: string;
  itemDiscountPercent?: number;
};

async function sale(lines: Line[], discountAmount: number) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    account: AR,
    date: parseCalendarDate(DAY),
    setDiscountAmount: true,
    discountAmount: fyo.pesa(discountAmount),
    items: lines.map((l) => ({
      item: l.item,
      rate: fyo.pesa(l.rate),
      quantity: l.quantity,
      tax: l.tax,
      itemDiscountPercent: l.itemDiscountPercent ?? 0,
    })),
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** A draft credit note: `quantity` of each line back, or all that's left. */
async function note(invoice: string, quantity?: number) {
  const original = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice, {
    skipDocumentCache: true,
  })) as Invoice;
  const doc = withReturnReason((await original.getReturnDoc())!);
  doc.date = parseCalendarDate(DAY);
  if (quantity) for (const item of doc.items ?? []) item.quantity = -quantity;
  await doc.runFormulas();
  return doc;
}

async function post(doc: Invoice) {
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** The live ledger rows: account number → debit − credit, in đồng. */
async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const key = r.account.split(' - ')[0];
    out[key] = (out[key] ?? 0) + fyo.pesa(r.debit).sub(r.credit).float;
  }
  return out;
}

/** What a draft would post on each line and as a discount (signed). */
async function draftPosting(doc: Invoice) {
  await doc.loadPostedDiscounting();
  await doc.loadTaxBase();
  const posted = doc.getPostedLineAmounts();
  return {
    lines: posted.lines.map((m) => m.float),
    discount: posted.discount.float,
  };
}

async function netsToZero(t: Test, names: string[], msg: string) {
  const sum: Record<string, number> = {};
  for (const name of names)
    for (const [k, v] of Object.entries(await ledger(name)))
      sum[k] = (sum[k] ?? 0) + v;
  t.deepEqual(
    Object.entries(sum).filter(([, v]) => Math.abs(v) > 1e-9),
    [],
    `${msg}: the ledger nets to 0 on every account`
  );
}

test('setup: a Vietnamese company, discounting on, no discount account (the pack sets none)', async (t) => {
  await setupVietnam(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  for (const [name, income] of [
    [SERVICE, SERVICES],
    [GOOD, GOODS],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(1000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: income,
        expenseAccount: ADMIN,
      })
      .sync();
  }
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ enableDiscounting: true } as DocValueMap);
  t.equal(fyo.singles.SystemSettings?.countryCode, 'vn');
  t.notOk(
    fyo.singles.AccountingSettings?.discountAccount,
    'no discount account: every discount nets into its line'
  );
  t.end();
});

test('#167 VN: one line refunded 1 at a time: the third note posts as its draft showed, net, no discount row (fail-before: 33,330 + a 2,334 discount)', async (t) => {
  const name = await sale(
    [{ item: SERVICE, rate: 33330, quantity: 3, tax: 'VAT-10-OUT' }],
    7000
  );
  const first = await post(await note(name, 1));
  const second = await post(await note(name, 1));
  const draft = await note(name);
  const shown = await draftPosting(draft);
  t.deepEqual(
    shown,
    { lines: [-30996], discount: 0 },
    'the draft (its approval preview): the line at -30,996, no discount'
  );
  const third = await post(draft);
  t.deepEqual(
    await ledger(third),
    { '131': -34095, '33311': 3099, '5113': 30996 },
    'posted as the draft showed: 5113 30,996, VAT 3,099, no discount row'
  );
  await netsToZero(t, [name, first, second, third], 'the sale and its notes');
  t.end();
});

test('#167 VN: two lines on two revenue accounts, half then the rest: the rest takes what is left of each line (fail-before: 1 đồng left on each account and rate)', async (t) => {
  const name = await sale(
    [
      { item: SERVICE, rate: 100000, quantity: 2, tax: 'VAT-10-OUT' },
      {
        item: GOOD,
        rate: 100000,
        quantity: 2,
        tax: 'VAT-0-OUT',
        itemDiscountPercent: 10,
      },
    ],
    10000
  );
  t.deepEqual(
    await ledger(name),
    { '131': 389474, '33311': -19474, '5111': -175263, '5113': -194737 },
    'the sale: 194,737 and 175,263, VAT 19,474'
  );
  const first = await post(await note(name, 1));
  t.deepEqual(
    await ledger(first),
    { '131': -194737, '33311': 9737, '5111': 87632, '5113': 97368 },
    'the first note: its own share, 97,368 and 87,632'
  );
  const draft = await note(name);
  const shown = await draftPosting(draft);
  t.deepEqual(
    shown,
    { lines: [-97369, -87631], discount: 0 },
    'the completing note, a draft: what is left, 97,369 and 87,631'
  );
  const rest = await post(draft);
  t.deepEqual(
    await ledger(rest),
    { '131': -194737, '33311': 9737, '5111': 87631, '5113': 97369 },
    'posted as the draft showed'
  );
  await netsToZero(t, [name, first, rest], 'the sale and its notes');

  const list = await getVatInvoiceList(fyo, {
    fromDate: DAY,
    toDate: DAY,
    kind: 'sales',
  });
  const mine = new Set([name, first, rest]);
  const byRate: Record<string, number> = {};
  for (const row of list.rows.filter((r) => mine.has(r.invoice)))
    byRate[row.rate] = (byRate[row.rate] ?? 0) + Number(row.net);
  t.deepEqual(
    byRate,
    { '10': 0, '0': 0 },
    'the VAT invoice list: the net at each rate comes to 0'
  );
  t.end();
});

test('verifier v1, B: two notes drafted together, the later-named one submitted first: the completing note posts what its approval preview showed (fail-before at 9f75539d: preview 97,369 / 87,631, ledger 97,368 / 87,632)', async (t) => {
  const name = await sale(
    [
      { item: SERVICE, rate: 100000, quantity: 2, tax: 'VAT-10-OUT' },
      {
        item: GOOD,
        rate: 100000,
        quantity: 2,
        tax: 'VAT-0-OUT',
        itemDiscountPercent: 10,
      },
    ],
    10000
  );
  const x = await note(name, 1);
  await x.sync();
  const y = await note(name, 1);
  await y.sync();
  t.ok(x.name! < y.name!, `drafted ${x.name} then ${y.name}`);
  await y.submit();
  t.deepEqual(
    await ledger(y.name!),
    { '131': -194737, '33311': 9737, '5111': 87632, '5113': 97368 },
    `${y.name}, submitted first: its own share`
  );

  const x2 = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, x.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  await x2.runFormulas();
  const preview: Record<string, number> = {};
  for (const l of await postingOf(x2)) {
    const key = l.account.split(' - ')[0];
    preview[key] = (preview[key] ?? 0) + Number(l.debit) - Number(l.credit);
  }
  t.deepEqual(
    preview,
    { '131': -194737, '33311': 9737, '5111': 87631, '5113': 97369 },
    `${x.name}, its approval preview: what is left, 97,369 and 87,631`
  );
  await x2.sync();
  await x2.submit();
  t.deepEqual(
    await ledger(x.name!),
    preview,
    'its ledger is its approval preview'
  );
  await netsToZero(t, [name, y.name!, x.name!], 'the sale and its notes');
  t.end();
});

test('verifier v2, G: the first note cancelled after the second completed the sale, then refunded again: the second still reads what it posted, the third posts its preview (fail-before at 95f4e1cf: the second read 97,368 / 87,632 against its ledger 97,369 / 87,631)', async (t) => {
  const name = await sale(
    [
      { item: SERVICE, rate: 100000, quantity: 2, tax: 'VAT-10-OUT' },
      {
        item: GOOD,
        rate: 100000,
        quantity: 2,
        tax: 'VAT-0-OUT',
        itemDiscountPercent: 10,
      },
    ],
    10000
  );
  const first = await post(await note(name, 1));
  const second = await post(await note(name));
  const posted = await ledger(second);
  t.deepEqual(
    [posted['5113'], posted['5111']],
    [97369, 87631],
    `${second} completes the sale: what was left`
  );
  const cancelled = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, first, {
    skipDocumentCache: true,
  })) as Invoice;
  await cancelled.cancel();

  const read = async (n: string) =>
    (
      await draftPosting(
        (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, n, {
          skipDocumentCache: true,
        })) as Invoice
      )
    ).lines;
  t.deepEqual(
    await read(second),
    [-97369, -87631],
    `${second}, read after ${first} was cancelled: still its ledger`
  );

  const third = await note(name, 1);
  const preview: Record<string, number> = {};
  for (const l of await postingOf(third)) {
    const key = l.account.split(' - ')[0];
    preview[key] = (preview[key] ?? 0) + Number(l.debit) - Number(l.credit);
  }
  t.deepEqual(
    [preview['5113'], preview['5111']],
    [97368, 87632],
    "the third's approval preview: what is left after the second"
  );
  const name3 = await post(third);
  t.deepEqual(await ledger(name3), preview, 'its ledger is its preview');
  t.deepEqual(
    await read(name3),
    [-97368, -87632],
    'and it reads what it posted'
  );
  await netsToZero(t, [name, second, name3], 'the sale and its standing notes');
  t.end();
});

test('verifier v3, J: the completing note cancelled, then the rest refunded again: the new completing note leaves out the cancelled one and posts its preview (a draft counting cancelled notes left 1 đồng: 97,368 / 87,632 against a 97,369 / 87,631 preview)', async (t) => {
  const name = await sale(
    [
      { item: SERVICE, rate: 100000, quantity: 2, tax: 'VAT-10-OUT' },
      {
        item: GOOD,
        rate: 100000,
        quantity: 2,
        tax: 'VAT-0-OUT',
        itemDiscountPercent: 10,
      },
    ],
    10000
  );
  const first = await post(await note(name, 1));
  const second = await post(await note(name));
  const cancelled = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, second, {
    skipDocumentCache: true,
  })) as Invoice;
  await cancelled.cancel();

  const third = await note(name);
  const preview: Record<string, number> = {};
  for (const l of await postingOf(third)) {
    const key = l.account.split(' - ')[0];
    preview[key] = (preview[key] ?? 0) + Number(l.debit) - Number(l.credit);
  }
  t.deepEqual(
    [preview['5113'], preview['5111']],
    [97369, 87631],
    `the rest again, after ${second} was cancelled: what is left after ${first}`
  );
  const name3 = await post(third);
  t.deepEqual(await ledger(name3), preview, 'its ledger is its preview');
  await netsToZero(t, [name, first, name3], 'the sale and its standing notes');
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
