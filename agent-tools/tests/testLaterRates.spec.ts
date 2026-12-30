/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A dollar entry dated too early, with exchange rates of a period's end among
 * the later ones: they restate unpaid invoices too, and can't be entered again
 * while a payment of one, from any account, is dated after them. So the list
 * of what to cancel first has it. Two dollar banks in Vietnam; made up.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

const [BILL, ENTRY] = ['PurchaseInvoice', 'JournalEntry'];

async function start() {
  const g: Any = await goods('MovingAverage', 'tt133');
  const { fyo } = g;
  const banks: string[] = [];
  for (const i of [1, 2])
    banks.push(
      (
        await createSubAccount(fyo, {
          ...{ code: `1122-${i}0`, parent: '1122', name: `USD ${i}` },
          currency: 'USD',
        })
      ).name!
    );
  await g.write('update_accounting_settings', {
    exchangeGainAccount: g.acc('515'),
    exchangeLossAccount: g.acc('635'),
    exchangeRevaluationAccount: '4131',
    enablePartialPayment: true,
  });
  await fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'Seller', role: 'Supplier', currency: 'USD' },
      defaultAccount: g.acc('331'),
    })
    .sync();
  const submit = async (schemaName: string, name: string) => {
    await (await fyo.doc.getDoc(schemaName, name)).submit();
    return name;
  };
  const bill = async (usd: number, rate: number, date = '2026-08-02') => {
    const doc = fyo.doc.getNewDoc(BILL, {
      ...{ party: 'Seller', date: day(date), account: g.acc('331') },
      ...{ currency: 'USD', exchangeRate: rate },
    });
    await doc.append('items', {
      ...{ item: 'Dịch vụ', quantity: 1, rate: fyo.pesa(usd) },
      account: g.acc('6422'),
    });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const into = async (bank: number, date: string) => {
    const lines = [
      { account: banks[bank], foreignDebit: '100', exchangeRate: '25000' },
      { account: g.acc('4111'), credit: '2500000' },
    ];
    const more = { entryType: 'Journal Entry', userRemark: 'made up', lines };
    const { name } = await g.write('create_draft_journal_entry', {
      date,
      ...more,
    });
    return submit(ENTRY, name);
  };
  const pay = async (invoice: Any, bank: number, date: string) => {
    const { journalEntry } = await g.write('create_draft_payment', {
      ...{ invoiceType: BILL, invoice: invoice.name, amount: '50' },
      ...{ exchangeRate: '25100', date, cashAccount: banks[bank] },
      ...{ paymentMethod: 'Transfer', referenceId: 'R', clearanceDate: date },
    });
    return submit(ENTRY, journalEntry.name);
  };
  const rates = async (rate: number, more: Any = {}, date = '2026-08-31') => {
    const { journalEntry } = await g.write('create_draft_revaluation', {
      ...{ date, invoices: true, ...more },
      rates: [{ currency: 'USD', rate: String(rate) }],
    });
    return submit(ENTRY, journalEntry.name);
  };
  const cancel = async (name: string) =>
    (await fyo.doc.getDoc(ENTRY, name, { skipDocumentCache: true })).cancel();
  /** What the refusal of an entry into the first bank on 5 August says. */
  const early = async (): Promise<string> => {
    try {
      await into(0, '2026-08-05');
    } catch (e) {
      return (e as Error).message;
    }
    return 'not refused';
  };
  await into(0, '2026-08-01');
  await into(1, '2026-08-01');
  return { g, banks, bill, into, pay, rates, cancel, early };
}
const listed = (words: string) =>
  [
    ...(/First cancel (.*?)\. (?:Those|Then)/.exec(words)?.[1] ?? '').matchAll(
      /(JV-\d+) \(/g
    ),
  ].map(([, name]) => name);

test('a payment from another bank after the rates is on the list', async (t) => {
  const b = await start();
  const invoice = await b.bill(500, 24800);
  const first = await b.rates(25300);
  const paid = await b.pay(invoice, 1, '2026-09-07');
  const after = await b.into(1, '2026-09-15');
  const words = await b.early();
  t.deepEqual(
    listed(words),
    [after, paid, first],
    'also what came later on that bank, the newest first'
  );
  t.ok(
    words.includes(
      `Those that aren't on ${b.banks[0]} are there because another on the ` +
        "list couldn't be entered again while they stand."
    ),
    'and why'
  );
  for (const name of listed(words)) await b.cancel(name);
  t.ok(await b.into(0, '2026-08-05'), 'then the early one posts');
  t.ok(await b.rates(25300), 'the rates again');
  t.ok(await b.pay(invoice, 1, '2026-09-07'), 'the payment again');
  t.ok(await b.into(1, '2026-09-15'), 'and what came after it');
  t.end();
});

test('of an invoice posted since the rates, too', async (t) => {
  const b = await start();
  const first = await b.rates(25300);
  const invoice = await b.bill(500, 24800);
  const paid = await b.pay(invoice, 1, '2026-09-07');
  t.deepEqual(listed(await b.early()), [paid, first]);
  t.end();
});

test('not of an invoice that the rates leave as it is', async (t) => {
  const b = await start();
  const invoice = await b.bill(500, 25300);
  const first = await b.rates(25300);
  await b.pay(invoice, 1, '2026-09-07');
  t.deepEqual(listed(await b.early()), [first], 'its payment can stay');
  t.end();
});

test('a payment that takes rates back is no rates', async (t) => {
  const b = await start();
  const invoice = await b.bill(500, 24800);
  // Of the invoices alone: nothing on the banks.
  await b.rates(25300, { invoicesOnly: true });
  const paid = await b.pay(invoice, 0, '2026-08-20');
  t.deepEqual(listed(await b.early()), [paid], 'the rates can stay');
  await b.cancel(paid);
  t.ok(await b.into(0, '2026-08-05'), 'then the early one posts');
  t.ok(await b.pay(invoice, 0, '2026-08-20'), 'and the payment again');
  t.end();
});

test('a debit note after the rates: no list', async (t) => {
  const b = await start();
  // Posted since the rates: one that they restate can't have a note any more.
  await b.rates(25300);
  const invoice = await b.bill(500, 24800);
  const note = await invoice.getReturnDoc();
  await note.set('date', day('2026-09-10'));
  await note.set('returnReason', 'made up');
  await note.sync();
  await note.submit();
  const words = await b.early();
  t.deepEqual(listed(words), []);
  t.ok(
    words.endsWith(
      "Exchange rates of a period's end would have to be cancelled, and " +
        `couldn't be entered again while ${String(note.name)} (2026-09-10), ` +
        'a credit or debit note dated after them, stands. Cancel nothing, ' +
        'and ask the accountant.'
    ),
    words
  );
  // More than ten found, and the note among them: it goes first.
  for (let d = 11; d < 22; d++) await b.into(0, `2026-09-${d}`);
  t.ok(
    (await b.early()).includes(`while ${String(note.name)} (`),
    'also of more than ten'
  );
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
