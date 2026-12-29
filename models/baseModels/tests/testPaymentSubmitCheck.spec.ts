/**
 * Spike 06 core-task r2 (the verifier's P1): a payment's references are
 * re-checked at submit against each invoice's live outstanding
 * (models/baseModels/Payment/paymentReferences.ts). Synthetic company,
 * parties and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CASH = '1111 - Tiền Việt Nam';
const SI = ModelNameEnum.SalesInvoice;

type Row = Record<string, unknown>;

async function setPartial(on: boolean) {
  await fyo.singles.AccountingSettings!.setAndSync('enablePartialPayment', on);
}

async function invoice(party: string, amount: number, day = '2026-04-01') {
  const doc = fyo.doc.getNewDoc(SI, {
    party,
    account: AR,
    date: parseCalendarDate(day),
    items: [{ item: 'Dịch vụ', rate: fyo.pesa(amount), quantity: 1 }],
  } as DocValueMap) as Invoice;
  await doc.sync();
  await doc.submit();
  return doc;
}

/** A saved, not submitted payment receiving `amount` against `inv`. */
async function draftPayment(party: string, amount: number, inv: Doc) {
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType: 'Receive',
    date: parseCalendarDate('2026-04-10'),
    account: AR,
    paymentAccount: CASH,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
    for: [
      { referenceType: SI, referenceName: inv.name, amount: fyo.pesa(amount) },
    ],
  } as DocValueMap);
  await payment.sync();
  return payment;
}

async function outstandingOf(schema: string, name: string) {
  const [row] = (await fyo.db.getAllRaw(schema, {
    fields: ['outstandingAmount'],
    filters: { name },
  })) as Row[];
  return fyo.pesa((row?.outstandingAmount ?? 0) as string).round(0);
}

async function stored(schema: string, name: string) {
  const [row] = (await fyo.db.getAllRaw(schema, {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as Row[];
  return row;
}

async function ledgerCount(name: string) {
  return (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { referenceName: name },
    })
  ).length;
}

async function partyAgrees(t: Test, party: string, expected: string) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  });
  const ledger = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: { party, account: AR, reverted: false },
    })) as Row[]
  ).reduce(
    (a, r) => a.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
  t.deepEqual(
    [(doc.outstandingAmount as Money).round(0), ledger.round(0)],
    [expected, expected],
    `${party}: outstanding ${expected} = ledger balance`
  );
}

/** Submits and expects the core's refusal `code`; nothing is posted. */
async function refusedAtSubmit(t: Test, payment: Doc, code: string) {
  try {
    await payment.submit();
    t.fail(`${payment.name!} submitted`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `submit refused: ${code}`);
    // Issue 416: only what is known, in the amounts an agent writes.
    const words = String((error as Error).message);
    if (code.endsWith('EXCEEDS_OUTSTANDING'))
      t.ok(
        /come to [\d.]+ VND, more than its outstanding \d+ VND now\. .*or an update put right/.test(
          words
        ),
        words
      );
  }
  t.notOk(
    (await stored(ModelNameEnum.Payment, payment.name!)).submitted,
    'still a draft'
  );
  t.equal(await ledgerCount(payment.name!), 0, 'nothing posted');
}

test('setup: VN company, customers, an item; partial payments off', async (t) => {
  await setupVietnam(fyo);
  for (const name of [
    'Khách hàng P',
    'Khách hàng Q',
    'Khách hàng R',
    'Khách hàng S',
    'Khách hàng T',
    'Khách hàng U',
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: SALES,
      expenseAccount: ADMIN,
    })
    .sync();
  await setPartial(false);
  t.notOk(fyo.singles.AccountingSettings!.enablePartialPayment);
});

test('a single payment of the outstanding still posts; its cancel is not re-checked', async (t) => {
  const P = 'Khách hàng P';
  const inv = await invoice(P, 1000000);
  const payment = await draftPayment(P, 1000000, inv);
  await payment.submit();
  t.ok(
    (await stored(ModelNameEnum.Payment, payment.name!)).submitted,
    'posted'
  );
  t.equal(await outstandingOf(SI, inv.name!), '0', 'invoice paid');
  await partyAgrees(t, P, '0');

  await payment.cancel();
  t.ok(
    (await stored(ModelNameEnum.Payment, payment.name!)).cancelled,
    'cancelled'
  );
  t.equal(await outstandingOf(SI, inv.name!), '1000000', 'outstanding back');
  await partyAgrees(t, P, '1000000');
});

test('two payments drafted for the same invoice: the second is refused at submit', async (t) => {
  const P = 'Khách hàng Q';
  const inv = await invoice(P, 2000000);
  const first = await draftPayment(P, 2000000, inv);
  const second = await draftPayment(P, 2000000, inv);
  t.ok(first.name && second.name, 'both saved while the invoice was unpaid');

  await first.submit();
  t.equal(await outstandingOf(SI, inv.name!), '0', 'the first pays it');
  await refusedAtSubmit(t, second, 'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING');
  t.equal(await outstandingOf(SI, inv.name!), '0', 'not negative');
  await partyAgrees(t, P, '0');
});

test('a journal entry settles the invoice after the payment was drafted: refused', async (t) => {
  const P = 'Khách hàng R';

  // Partial payments off: the entry settles all of it.
  const a = await invoice(P, 1000000);
  const pa = await draftPayment(P, 1000000, a);
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-04-05'),
    accounts: [
      { account: CASH, debit: fyo.pesa(1000000) },
      {
        account: AR,
        party: P,
        credit: fyo.pesa(1000000),
        referenceType: SI,
        referenceName: a.name,
      },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
  t.equal(await outstandingOf(SI, a.name!), '0', 'settled by the entry');
  await refusedAtSubmit(t, pa, 'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING');
  await partyAgrees(t, P, '0');

  // Partial payments on (the verifier's P1): 1,000,000 drafted, 400,000
  // settled by an entry → refused; 500,000 drafted → posts.
  await setPartial(true);
  const b = await invoice(P, 1000000);
  const full = await draftPayment(P, 1000000, b);
  const part = await draftPayment(P, 500000, b);
  const je2 = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-04-06'),
    accounts: [
      { account: CASH, debit: fyo.pesa(400000) },
      {
        account: AR,
        party: P,
        credit: fyo.pesa(400000),
        referenceType: SI,
        referenceName: b.name,
      },
    ],
  } as DocValueMap);
  await je2.sync();
  await je2.submit();
  t.equal(await outstandingOf(SI, b.name!), '600000', '400,000 settled');
  await refusedAtSubmit(t, full, 'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING');
  t.equal(await outstandingOf(SI, b.name!), '600000', 'not −400,000');

  await part.submit();
  t.equal(
    await outstandingOf(SI, b.name!),
    '100000',
    'a payment within what is left still posts (partial payments on)'
  );
  await partyAgrees(t, P, '100000');
  await setPartial(false);
});

test('partial payments off at submit: less than the outstanding is refused', async (t) => {
  const P = 'Khách hàng S';
  await setPartial(true);
  const inv = await invoice(P, 1000000);
  const payment = await draftPayment(P, 600000, inv);
  await setPartial(false);
  await refusedAtSubmit(t, payment, 'PAYMENT_REFERENCE_PARTIAL');
  t.equal(await outstandingOf(SI, inv.name!), '1000000', 'unchanged');
  await partyAgrees(t, P, '1000000');
});

/** As a form does it: the invoice first, and then the amount is typed. */
async function typedPayment(party: string, amount: number, inv: Doc) {
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType: 'Receive',
    date: parseCalendarDate('2026-04-10'),
    account: AR,
    paymentAccount: CASH,
    paymentMethod: 'Cash',
    for: [
      { referenceType: SI, referenceName: inv.name, amount: fyo.pesa(1000000) },
    ],
  } as DocValueMap);
  await payment.set('amount', fyo.pesa(amount));
  await payment.sync();
  return payment;
}

/** What it says; and not even a draft of it is kept. */
async function refusedAtSave(t: Test, save: () => Promise<unknown>) {
  const count = async () =>
    (await fyo.db.getAllRaw(ModelNameEnum.Payment, { fields: ['name'] }))
      .length;
  const before = await count();
  let message = '';
  try {
    await save();
  } catch (error) {
    message = (error as Error).message;
  }
  t.equal(await count(), before, 'no payment is saved');
  return message;
}

test('partial payments off when it is saved: a smaller amount is refused', async (t) => {
  const P = 'Khách hàng S';
  t.notOk(fyo.singles.AccountingSettings!.enablePartialPayment, 'they are off');
  const inv = await invoice(P, 1000000);
  t.match(
    await refusedAtSave(t, () => typedPayment(P, 600000, inv)),
    /Enable Partial payment to pay partial amount/
  );
  t.ok((await typedPayment(P, 1000000, inv)).name, 'all of it is saved');
  await setPartial(true);
  t.ok((await typedPayment(P, 600000, inv)).name, 'and a part once it is on');
  await setPartial(false);
});

test("a payment for another party's invoice is refused when it is saved", async (t) => {
  const inv = await invoice('Khách hàng P', 1000000);
  t.equal(
    await refusedAtSave(t, () => draftPayment('Khách hàng Q', 1000000, inv)),
    `${inv.name!} party Khách hàng P is different from Khách hàng Q`
  );
  t.ok(
    (await draftPayment('Khách hàng P', 1000000, inv)).name,
    'its own is not'
  );
});

test('a refund against a return: the second refund is refused', async (t) => {
  const P = 'Khách hàng T';
  const inv = await invoice(P, 1000000);
  await (await draftPayment(P, 1000000, inv)).submit();
  const ret = (await (
    (await fyo.doc.getDoc(SI, inv.name!, {
      skipDocumentCache: true,
    })) as Invoice
  ).getReturnDoc()) as Invoice;
  withReturnReason(ret);
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  t.equal(await outstandingOf(SI, ret.name!), '-1000000', 'owed back');

  const loaded = (await fyo.doc.getDoc(SI, ret.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  const refund = loaded.getPayment()!;
  await refund.sync();
  const refund2 = loaded.getPayment()!;
  await refund2.sync();

  await refund.submit();
  t.equal(await outstandingOf(SI, ret.name!), '0', 'the first refund posts');
  await refusedAtSubmit(t, refund2, 'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING');
  await partyAgrees(t, P, '0');
});

test('the invoice is cancelled after the payment was drafted: refused', async (t) => {
  const P = 'Khách hàng U';
  const inv = await invoice(P, 1000000);
  const payment = await draftPayment(P, 1000000, inv);
  await (await fyo.doc.getDoc(SI, inv.name!)).cancel();
  t.ok((await stored(SI, inv.name!)).cancelled, 'invoice cancelled');
  await refusedAtSubmit(t, payment, 'PAYMENT_REFERENCE_NOT_POSTED');
  await partyAgrees(t, P, '0');
});

test('cleanup', async () => {
  await fyo.close();
});
