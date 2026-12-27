/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 413 (core-dev's C6): the entry that corrects the total of a note is
 * linked to it, and those that read such links elsewhere pass it over: the
 * lists of VAT posted wrongly, and what paid a note back. Each list is shown to
 * see an entry of its own kind first.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { refundChecks, refundsOf } from '../refunds';
import { changed, shop, tax } from './linesShop384';
import { Any, closeAll, Company, JE, LINE, make, PI } from './vatCompany287';

pinClock('2026-12-14T10:00:00+07:00');
const SI = 'SalesInvoice';
const S = { item: 'Dịch vụ', quantity: 2, rate: '1000000', tax: 'VAT-10-OUT' };

/** Two of a service, one of them returned. */
async function returned(c: Company, schemaName: string) {
  const sale = schemaName === SI;
  const invoice = sale
    ? await c.write('create_draft_sales_invoice', {
        ...{ party: 'KH', date: '2026-08-05', items: [S] },
      })
    : await c.bill({ items: [{ ...LINE, quantity: 2 }] });
  await c.post(schemaName, invoice.name);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: schemaName,
    invoice: invoice.name,
    date: '2026-08-20',
    returnReason: 'Trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  await c.post(schemaName, note.name);
  return String(note.name);
}

/** As get_note_totals gives it: the party against the round-off account. */
async function correction(c: Company, schemaName: string, note: string) {
  const sale = schemaName === SI;
  const roundOff = c.fyo.singles.AccountingSettings!.roundOffAccount as string;
  const party = {
    account: c.acc(sale ? '131' : '331'),
    party: sale ? 'KH' : 'NCC',
  };
  const amount = '30000';
  return String(
    (
      await c.write('create_draft_journal_entry', {
        date: '2026-09-05',
        links: [{ schemaName, name: note }],
        lines: [
          { ...party, ...(sale ? { credit: amount } : { debit: amount }) },
          {
            account: roundOff,
            ...(sale ? { debit: amount } : { credit: amount }),
          },
        ],
      })
    ).name
  );
}

const direct = { vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' } };

test('413: the correction of a credit note is no VAT given back, and no refund', async (t) => {
  const c = await make('tt133', direct);
  const note = await returned(c, SI);
  const check = () => c.read('get_sales_vat_check') as Promise<Any>;
  const before = await check();
  t.equal(before.rows.length, 1, 'the sale is on the list of VAT');
  const entry = await correction(c, SI, note);
  t.deepEqual(
    await refundChecks(c.fyo, { schemaName: JE, name: entry }),
    [],
    'the draft is no refund'
  );
  await c.post(JE, entry);
  t.deepEqual(await check(), before, 'the list of VAT stays the same');
  t.deepEqual(await refundsOf(c.fyo, SI, note), [], 'and nothing is paid back');

  // The same link with an entry of the list's own kind.
  const own = await c.write('create_draft_journal_entry', {
    date: '2026-09-06',
    links: [{ schemaName: SI, name: note }],
    lines: [
      { account: c.acc('33311'), debit: '40000' },
      { account: c.acc('5113'), credit: '40000' },
    ],
  });
  await c.post(JE, own.name);
  t.notDeepEqual(await check(), before, 'an entry on the VAT changes it');
  t.end();
});

test('413: the correction of a debit note likewise', async (t) => {
  const c = await make('tt133', direct);
  // Posted to 133 while the method wasn't known yet would be another case.
  const note = await returned(c, PI);
  const check = () => c.read('get_purchase_vat_check') as Promise<Any>;
  const own = await c.write('create_draft_journal_entry', {
    date: '2026-08-08',
    lines: [
      { account: c.acc('6422'), debit: '500000' },
      { account: c.acc('1331'), debit: '50000' },
      { account: c.acc('1111'), credit: '550000' },
    ],
  });
  await c.post(JE, own.name);
  const before = await check();
  t.ok(before.toCost.rows.length, 'the list of VAT has a row');
  const entry = await correction(c, PI, note);
  t.deepEqual(
    await refundChecks(c.fyo, { schemaName: JE, name: entry }),
    [],
    'the draft is no refund'
  );
  await c.post(JE, entry);
  t.deepEqual(await check(), before, 'the list of VAT stays the same');
  t.deepEqual(await refundsOf(c.fyo, PI, note), [], 'and nothing is paid back');
  t.end();
});

// 339177b3: in ordinary books such an entry is a wrong try to put VAT right.
test('413: linked to a return made here, the same entry is still named', async (t) => {
  const s = await shop();
  const its = { name: 'a sale', rows: [{}], change: tax('VAT-10-OUT') };
  const c = await changed(s, its as Any, true);
  await c.putBack();
  const { roundOffAccount } = s.fyo.singles.AccountingSettings!;
  const { name } = await s.write('create_draft_journal_entry', {
    date: '2026-12-08',
    lines: [
      { account: s.acc('131'), party: 'KH', debit: '10000' },
      { account: roundOffAccount, credit: '10000' },
    ],
    links: [{ schemaName: SI, name: c.notes[0] }],
  });
  await s.post(JE, name);
  const words = await s.refusal(s.note(c.invoice));
  t.ok(words.includes(`${String(name)} isn't counted`), 'it is named');

  // As after the repair at a first opening here.
  await s.fyo.doc
    .getNewDoc('AuditRecord', {
      name: 'test-413#1',
      run: 'test-413',
      source: 'repairReturnPostings',
      kind: 'LedgerEntryChanged',
      referenceType: SI,
      referenceName: c.notes[0],
    })
    .sync();
  t.notOk(
    (await s.refusal(s.note(c.invoice))).includes(String(name)),
    'linked to a note from Frappe Books, it puts that right'
  );
  t.end();
});

test('close', closeAll);
