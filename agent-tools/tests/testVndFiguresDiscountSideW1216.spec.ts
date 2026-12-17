/**
 * Task w1216 item 3 (lead): a posted note's VND figures match its own
 * ledger, whichever way its discount was posted. A company in Vietnam
 * keeping its books in USD, VAT 10%.
 *
 * A note whose discount comes out the other way round (it gives back what
 * was over-credited) was posted, before w1216, as a credit to Discounts
 * with Round Off taking twice the difference; since w1216 it debits
 * Discounts. The two have the same stored totals, so the VND figures read
 * the discount's side from the note's own ledger row
 * (vndFigures.invoiceByAccount). Here the shape is made as #158 made it
 * (the pre-#158 netting of an amount line and a % line on the note), each
 * note posted today's way and the old way, before and after tax; at a rate
 * of 25,000 every row is exact, so each figure is its ledger row × 25,000.
 *
 * Synthetic companies and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const CUSTOMER = 'Harbor Buyer (synthetic)';
const ITEM = 'Tư vấn (mẫu)';
const DATE = parseCalendarDate('2026-06-15');
const RATE = '25000';

let seq = 0;
const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `w1216-vnd-${name}-${++seq}`,
      agentId: 'w1216',
      reason: 'w1216 VND figures',
      ...input,
    })
  ).result as Any;

const read = async (name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;

/** The note's live ledger rows, net by account, in đồng at RATE. */
async function ledgerVnd(name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType: SI, referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows)
    out[r.account] = fyo
      .pesa(out[r.account] ?? 0)
      .add(fyo.pesa(r.debit).sub(r.credit).mul(RATE))
      .round(0);
  for (const k of Object.keys(out)) if (Number(out[k]) === 0) delete out[k];
  return out;
}

async function vndFigures(name: string) {
  await tool('set_vnd_rates', {
    rates: [
      {
        referenceType: SI,
        referenceName: name,
        rate: RATE,
        source: 'Sample bank buying rate (synthetic)',
      },
    ],
  });
  const got = await read('get_vnd_rates', {
    documents: [{ referenceType: SI, referenceName: name }],
  });
  const byAccount = got.documents[0].byAccount as Record<string, string>;
  return Object.fromEntries(
    Object.entries(byAccount).map(([k, v]) => [k, fyo.pesa(v).round(0)])
  );
}

/** The pre-#158 netting of a return's line discounts (testAfterTaxReturnMix158). */
function beforeTheFix(this: Invoice) {
  let sum = fyo.pesa(0);
  for (const item of this.items ?? []) {
    const pct = Math.abs(item.itemDiscountPercent ?? 0) / 100;
    const d = item.setItemDiscountAmount
      ? item.itemDiscountAmount!.mul(item.quantity!)
      : this.discountAfterTax
      ? item.itemTaxedTotal!.mul(-pct)
      : item.amount!.mul(pct);
    sum = sum.add(this.roundToMinorUnit(d));
  }
  return sum.neg();
}

/** The posting before w1216: a stored note's discount read as a magnitude. */
function postedTheOldWay(doc: Invoice) {
  const build = doc.buildPosting.bind(doc);
  doc.buildPosting = async () => {
    const carved = doc.getCarvedTotalDiscount;
    doc.getCarvedTotalDiscount = () => carved.call(doc).abs().neg();
    try {
      return await build();
    } finally {
      doc.getCarvedTotalDiscount = carved;
    }
  };
}

async function sale(afterTax: boolean) {
  const doc = fyo.doc.getNewDoc(SI, {
    party: CUSTOMER,
    date: DATE,
    discountAfterTax: afterTax,
    items: [
      {
        item: ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'VAT-10-OUT',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      },
      {
        item: ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'VAT-10-OUT',
        itemDiscountPercent: 10,
      },
    ],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function note(inv: Invoice, shape: 'ordinary' | 'today' | 'old') {
  const doc = withReturnReason((await inv.getReturnDoc())!);
  for (const item of doc.items ?? []) await item.set('quantity', -1);
  if (shape !== 'ordinary') {
    doc.getItemDiscountAmount = beforeTheFix.bind(doc);
    // It gave back more than was paid: refused since issue 192.
    doc.validateReturnLimit = async () => undefined;
  }
  if (shape === 'old') postedTheOldWay(doc);
  doc.date = DATE;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: a company in Vietnam keeping its books in USD, discounting on', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Đô La Mẫu (synthetic)',
      currency: 'USD',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  await tool('create_party', { name: CUSTOMER, role: 'Customer' });
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '5113' },
    })) as Any[]
  )[0].name;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: income,
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const discount = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
      filters: { isGroup: false },
    })) as Any[]
  ).find((a) => String(a.accountNumber ?? '') === '5111')!.name;
  await s.setAndSync({
    enableDiscounting: true,
    discountAccount: discount,
  } as DocValueMap);
  t.ok(s.discountAccount, `a discount account (${String(s.discountAccount)})`);
  t.ok(await fyo.db.exists('Tax', 'VAT-10-OUT'), 'VAT-10-OUT');
  t.end();
});

for (const afterTax of [true, false]) {
  const when = afterTax ? 'after tax' : 'before tax';
  for (const shape of ['ordinary', 'today', 'old'] as const) {
    const what =
      shape === 'ordinary'
        ? 'a note as usual'
        : `a note in #158's shape, posted ${
            shape === 'old' ? 'the way it posted before w1216' : 'today'
          }`;
    test(`${when}, ${what}: its VND figures are its own ledger × 25,000`, async (t) => {
      const inv = await sale(afterTax);
      const doc = await note(inv, shape);
      const ledger = await ledgerVnd(doc.name!);
      const figures = await vndFigures(doc.name!);
      t.deepEqual(figures, ledger, 'every account, to the đồng');
      if (afterTax && shape !== 'ordinary') {
        const discount = fyo.singles.AccountingSettings!
          .discountAccount as string;
        t.equal(
          Number(ledger[discount]) > 0,
          shape === 'today',
          shape === 'today'
            ? 'it debits Discounts (posted today)'
            : 'it credits Discounts (posted the old way)'
        );
        t.equal(
          Object.keys(ledger).length,
          shape === 'old' ? 5 : 4,
          shape === 'old' ? 'with a Round Off row' : 'and no Round Off row'
        );
      }
      t.deepEqual(
        await vndFigures(inv.name!),
        await ledgerVnd(inv.name!),
        'the sale too'
      );
      t.end();
    });
  }
}

test('the discount account is also the lines’ income account: the figures still match the ledger (verifier v1 m9)', async (t) => {
  // The ledger nets the discount into the lines' row, so its side tells
  // nothing about the discount's: invoiceByAccount keeps the document's.
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const was = s.discountAccount as string;
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '5113' },
    })) as Any[]
  )[0].name as string;
  await s.setAndSync('discountAccount', income);
  try {
    for (const afterTax of [true, false]) {
      const inv = await sale(afterTax);
      const doc = await note(inv, 'ordinary');
      const ledger = await ledgerVnd(doc.name!);
      t.notOk(was in ledger, 'nothing on the usual discount account');
      t.deepEqual(
        await vndFigures(doc.name!),
        ledger,
        `${afterTax ? 'after' : 'before'} tax: every account, to the đồng`
      );
      t.deepEqual(
        await vndFigures(inv.name!),
        await ledgerVnd(inv.name!),
        'the sale too'
      );
    }
  } finally {
    await s.setAndSync('discountAccount', was);
  }
  t.end();
});

closeTestFyo(fyo, __filename);
