/**
 * Issue 317: books kept in USD, a credit note paid back from a đồng bank
 * account and a debit note got back into it (vndRate, issue 276): one
 * journal entry is the refund itself. Synthetic (rule 9).
 */
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import test from 'tape';
import { closeTestFyo } from 'tests/helpers';
import { Any, codes, refundRig, Ref, SIDES } from './refunds317';

const rig = refundRig();
const { fyo, run, ask, detail, post, view } = rig;
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
let bank = '';

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'test-approver-token-refunds-0123456789';
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  bank = (
    await run('create_account', {
      name: 'Bank VND',
      parentAccount: accountName('1121'),
      isGroup: false,
      accountNumber: '1121-09',
      currency: 'VND',
    })
  ).account.name;
  await run('create_item', {
    name: 'Work',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  t.ok(bank, 'a đồng account on books in USD');
});

for (const side of SIDES) {
  const sales = side === 'SalesInvoice';
  const s = sales ? 'credit note' : 'debit note';
  test(`${s}: refunded through a đồng account`, async (t) => {
    const own = accountName(sales ? '131' : '331');
    const name = await rig.party(side, 'dong');
    const inv = await run(
      sales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party: name,
        date: '2026-06-01',
        [sales ? 'receivableAccount' : 'payableAccount']: own,
        items: [{ item: 'Work', quantity: 1, rate: '100', tax: null }],
      }
    );
    const ref: Ref = { schemaName: side, name: inv.name };
    await post(ref);
    const paid = await rig.payment(ref, '100.00', {
      cashAccount: accountName('1111'),
    });
    await post({ schemaName: 'Payment', name: paid.payment.name });
    const n = await rig.draftReturn(ref);
    await post(n);

    const d = await rig.refund(n, '100.00', {
      cashAccount: bank,
      vndRate: '25000',
    });
    t.deepEqual(codes(d), [], 'no other refund: nothing to say');
    const entry: Ref = {
      schemaName: 'JournalEntry',
      name: d.journalEntry.name,
    };
    const page = await detail(await ask(entry));
    t.deepEqual(
      page.settles.map((x: Any) => [
        x.ties,
        x.outstandingNow,
        x.thisPayment,
        x.outstandingAfter,
        x.overpayment,
      ]),
      [[undefined, '100.00', '100.00', '0.00', null]],
      'the approver sees the refund, in USD'
    );
    await rig.approve(page.id);
    await rig.submit(entry);
    t.equal((await view(n)).status, 'Refunded', 'the note is refunded');
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: entry.name, referenceType: 'JournalEntry' },
    })) as Any[];
    t.deepEqual(
      rows
        .map((r) => [r.account, Number(r.debit) - Number(r.credit)])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
      sales
        ? [
            [bank, -100],
            [own, 100],
          ]
        : [
            [own, -100],
            [bank, 100],
          ],
      sales ? 'money out of the bank' : 'money into the bank'
    );
  });
}

closeTestFyo(fyo, __filename);
