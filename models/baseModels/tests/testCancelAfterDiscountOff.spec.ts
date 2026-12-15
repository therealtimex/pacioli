/**
 * Pacioli (task w1215 item 1, fx2 follow-up 4): a posted invoice that isn't
 * a return or a till sale, cancelled after discounting has been switched
 * off. Its cancel recomputes its posting with today's setting only to check
 * it balances (Transactional.afterCancel → postReverse); what it reverses
 * is the stored ledger rows. The question was whether that check could
 * refuse, or the reversal differ, once the setting has moved. It doesn't:
 * every stored row is reversed exactly, and the party owes what it did
 * before. Each case runs with discounting still on as a control. Discounts before
 * tax and after tax, line and invoice-level, sale and bill. Synthetic US
 * company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

async function setDiscounting(on: boolean) {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', on);
}

type Row = { account: string; debit: number; credit: number };

/** Every ledger row of one document, live or reverted, in stored order. */
async function rows(name: string, reverted: boolean): Promise<Row[]> {
  const raw = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted },
    orderBy: 'name',
    order: 'asc',
  })) as { account: string; debit: unknown; credit: unknown }[];
  return raw.map((r) => ({
    account: r.account,
    debit: fyo.pesa(r.debit as string).float,
    credit: fyo.pesa(r.credit as string).float,
  }));
}

/** Net debit (+) or credit (−) per account over every row of a document. */
async function net(name: string): Promise<Record<string, number>> {
  const all = [...(await rows(name, false)), ...(await rows(name, true))];
  const out: Record<string, number> = {};
  for (const r of all) {
    out[r.account] =
      Math.round(((out[r.account] ?? 0) + r.debit - r.credit) * 100) / 100;
  }
  for (const k of Object.keys(out)) {
    if (out[k] === 0) delete out[k];
  }
  return out;
}

const outstanding = async (schema: string, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(schema, {
        fields: ['outstandingAmount'],
        filters: { name },
      })) as { outstandingAmount: unknown }[]
    )[0].outstandingAmount
  );

const partyOutstanding = async () =>
  Number(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Party, {
        fields: ['outstandingAmount'],
        filters: { name: 'Sample Customer' },
      })) as { outstandingAmount: unknown }[]
    )[0].outstandingAmount ?? 0
  );

async function invoice(
  schemaName: Kind,
  opts: { discountAfterTax?: boolean; invoiceLevel?: boolean }
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Sample Customer',
    account: schemaName === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    discountAfterTax: !!opts.discountAfterTax,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity: 2,
        tax: 'SR',
        itemDiscountPercent: opts.invoiceLevel ? 0 : 10,
      },
    ],
  }) as Invoice;
  if (opts.invoiceLevel) {
    await doc.set('setDiscountAmount', true);
    await doc.set('discountAmount', fyo.pesa(150));
  }
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: a US company, 9% tax, discounting on, Discounts account', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Tax A',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'SR',
      details: [{ account: 'Tax A', rate: 9 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('discountAccount', 'Discounts');
});

for (const kind of [SI, PI] as const) {
  for (const [label, opts] of [
    ['line discount before tax', {}],
    ['line discount after tax', { discountAfterTax: true }],
    ['invoice discount before tax', { invoiceLevel: true }],
    [
      'invoice discount after tax',
      { invoiceLevel: true, discountAfterTax: true },
    ],
  ] as const) {
    for (const switchOff of [false, true]) {
      test(`${kind}, ${label}: cancelled ${
        switchOff
          ? 'after discounting is switched off'
          : 'with discounting on (control)'
      }`, async (t) => {
        await setDiscounting(true);
        const partyBefore = await partyOutstanding();
        const doc = await invoice(kind, opts);
        const posted = await rows(doc.name!, false);
        t.ok(
          posted.some((r) => r.account === 'Discounts'),
          'it posted a Discounts row'
        );
        const party = kind === SI ? 'Debtors' : 'Creditors';
        t.ok(
          doc.grandTotal!.float < 2180,
          `grand total discounted: ${doc.grandTotal!.float}`
        );

        if (switchOff) await setDiscounting(false);
        const fresh = (await fyo.doc.getDoc(kind, doc.name!)) as Invoice;
        let error: unknown;
        try {
          await fresh.cancel();
        } catch (e) {
          error = e;
        }
        t.equal(
          error,
          undefined,
          `the cancel goes through${error ? `: ${String(error)}` : ''}`
        );
        if (error) return;

        t.deepEqual(
          await rows(doc.name!, false),
          [],
          'no live ledger row left'
        );
        const reverted = await rows(doc.name!, true);
        t.equal(
          reverted.length,
          posted.length * 2,
          'each stored row and its reversal'
        );
        t.deepEqual(await net(doc.name!), {}, 'every account nets to zero');
        t.notOk(party in (await net(doc.name!)), `${party} nets to zero`);
        const reversals = reverted.filter(
          (r) =>
            !posted.some(
              (p) =>
                p.account === r.account &&
                p.debit === r.debit &&
                p.credit === r.credit
            )
        );
        t.deepEqual(
          reversals.map((r) => [r.account, r.credit, r.debit]).sort(),
          posted.map((p) => [p.account, p.debit, p.credit]).sort(),
          'the reversal mirrors the stored rows exactly'
        );
        // A cancelled invoice keeps its stored outstanding amount, discounting
        // or not (as upstream; the control case shows the same): what counts
        // is that the party's balance is back and its account nets to zero.
        t.equal(
          await outstanding(kind, doc.name!),
          doc.grandTotal!.float,
          'the invoice row is left as it was stored, as any cancel leaves it'
        );
        t.equal(
          await partyOutstanding(),
          partyBefore,
          'the party owes what it did before'
        );
      });
    }
  }
}

/*
 * Item 1b's guard: a posted credit note (after tax, and before tax as a
 * control), cancelled after the switch-off. A stored after-tax return now
 * reads the discounting its stored totals tell, so its cancel's recomputed
 * posting is the one it posted; the stored rows are reversed exactly and
 * the sale owes its whole total again.
 */
for (const discountAfterTax of [true, false]) {
  test(`a credit note ${
    discountAfterTax ? 'after' : 'before'
  } tax, cancelled after discounting is switched off`, async (t) => {
    await setDiscounting(true);
    const sale = await invoice(SI, { discountAfterTax });
    const note = withReturnReason(await sale.getReturnDoc())!;
    note.date = DATE;
    await note.runFormulas();
    await note.sync();
    await note.submit();
    t.equal(
      await outstanding(SI, sale.name!),
      0,
      'the sale owes 0 after the note'
    );
    const posted = await rows(note.name!, false);
    t.ok(
      posted.some((r) => r.account === 'Discounts'),
      'the note posted a Discounts row'
    );

    await setDiscounting(false);
    fyo.doc.removeFromCache(SI, note.name!);
    const fresh = (await fyo.doc.getDoc(SI, note.name!)) as Invoice;
    let error: unknown;
    try {
      await fresh.cancel();
    } catch (e) {
      error = e;
    }
    t.equal(
      error,
      undefined,
      `the cancel goes through${error ? `: ${String(error)}` : ''}`
    );
    if (error) return;
    t.deepEqual(await rows(note.name!, false), [], 'no live ledger row left');
    t.deepEqual(await net(note.name!), {}, 'every account nets to zero');
    t.equal(
      (await rows(note.name!, true)).length,
      posted.length * 2,
      'each stored row and its reversal'
    );
    t.equal(
      await outstanding(SI, sale.name!),
      sale.grandTotal!.float,
      'the sale owes its whole total again'
    );
  });
}

/*
 * Verifier v1 m2 (1b's carriesDiscount): a stored after-tax credit note
 * whose only discount is the invoice's (150.00), sold and credited with
 * discounting off, so none was posted. Switched on later, it still reads
 * as posted: off, no discount.
 */
test('an after-tax credit note with only an invoice discount, posted with discounting off, reads off', async (t) => {
  await setDiscounting(false);
  const sale = await invoice(SI, {
    discountAfterTax: true,
    invoiceLevel: true,
  });
  t.equal(
    sale.grandTotal!.float,
    2180,
    'sold for 2180.00, the 150.00 not taken'
  );
  const note = withReturnReason(await sale.getReturnDoc())!;
  note.date = DATE;
  await note.runFormulas();
  await note.sync();
  await note.submit();
  t.equal(note.grandTotal!.float, -2180, 'credited -2180.00');
  t.notOk(
    (await rows(note.name!, false)).some((r) => r.account === 'Discounts'),
    'the note posted no Discounts row'
  );

  await setDiscounting(true);
  fyo.doc.removeFromCache(SI, note.name!);
  const read = (await fyo.doc.getDoc(SI, note.name!)) as Invoice;
  t.equal(
    await read.postedWithDiscounting(),
    false,
    'its stored totals tell: posted with discounting off'
  );
  await read.loadPostedDiscounting();
  t.equal(
    read.getInvoiceDiscountAmount().float,
    0,
    'it reads no invoice discount, as posted'
  );
  t.equal(read.grandTotal!.float, -2180, 'its total as stored');
  await setDiscounting(true);
});

test('cleanup', async () => {
  await fyo.close();
});
