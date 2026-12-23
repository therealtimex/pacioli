/**
 * Issue 317: a bank line that is a credit or debit note's refund
 * (create_draft_from_bank_line): drafted against the note, refused where it
 * can't be, and told when it names no note. Each case runs for a customer
 * (money out) and a supplier (money in).
 */
import test from 'tape';
import { closeTestFyo, setupTestFyo } from 'tests/helpers';
import { Any, codes, pay, Ref, refundRig, SIDES, TOTAL } from './refunds317';

const rig = refundRig();
const { fyo, run, post, view, note, refund, refused } = rig;
setupTestFyo(fyo, __filename);

let bank = '';
let seq = 0;

/** One line on a statement of its own. */
async function bankLine(amount: string): Promise<string> {
  const n = ++seq;
  const imported = await run('import_bank_statement', {
    account: bank,
    content: `Date,Description,Reference,Amount\n2026-06-14,Transfer ${n},RF-${n},${amount}`,
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const [line] = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    filters: { statement: imported.statement },
  })) as { name: string }[];
  return line.name;
}

test('setup', async (t) => {
  await rig.setup();
  await rig.partial(true);
  const [account] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  bank = account.name;
  t.ok(bank, 'a bank account');
});

for (const side of SIDES) {
  const s = side === 'SalesInvoice' ? 'credit note' : 'debit note';
  const back = (amount: string) =>
    side === 'SalesInvoice' ? `-${amount}` : amount;
  const other = (amount: string) =>
    side === 'SalesInvoice' ? amount : `-${amount}`;
  const draft = (line: string, party: string, of?: Ref, more: Any = {}) =>
    run('create_draft_from_bank_line', {
      line,
      type: 'Payment',
      party,
      paymentMethod: 'Bank',
      ...(of ? { invoiceType: of.schemaName, invoice: of.name } : {}),
      ...more,
    });

  test(`${s}: a bank line names it`, async (t) => {
    const name = await rig.party(side, 'line');
    const n = await note(side, name);
    const line = await bankLine(back(TOTAL));
    const d = await draft(line, name, n);
    const p = pay(d.draft);
    t.deepEqual(codes(d), [], 'nothing to say');
    await post(p);
    t.equal((await view(n)).status, 'Refunded', 'posted: refunded');
    await run('reconcile_bank_line', { line, payment: p.name });
    t.equal(await rig.ledger(name), 0, 'the account at 0');
  });

  test(`${s}: a bank line that can't`, async (t) => {
    const name = await rig.party(side, 'line refused');
    const n = await note(side, name);
    const inv = { schemaName: side, name: n.original };
    const cases: [string, string, RegExp, string, Ref][] = [
      [
        'the other way',
        'NOTE_WRONG_DIRECTION',
        /money (in|out), and a/,
        other(TOTAL),
        n,
      ],
      ['an invoice', 'NOT_A_NOTE', /is an invoice/, back(TOTAL), inv],
      [
        'too much',
        'NOTE_AMOUNT_TOO_HIGH',
        /more than the 590\.00/,
        back('600.00'),
        n,
      ],
    ];
    for (const [what, code, words, amount, of] of cases) {
      const line = await bankLine(amount);
      await refused(t, what, code, words, () => draft(line, name, of));
    }
    await rig.partial(false);
    const part = await bankLine(back('100.00'));
    await refused(t, 'a part', 'NOTE_PART_NOT_ALLOWED', /only part of/, () =>
      draft(part, name, n)
    );
    await rig.partial(true);
    await post(pay(await refund(n)));
    const late = await bankLine(back(TOTAL));
    await refused(t, 'refunded', 'NOTE_NOTHING_LEFT', /refunded by PAY-/, () =>
      draft(late, name, n)
    );
  });

  test(`${s}: a line on account, then against the note`, async (t) => {
    const name = await rig.party(side, 'line twice');
    const n = await note(side, name);
    const line = await bankLine(back(TOTAL));
    const first = await draft(line, name);
    t.deepEqual(codes(first), ['NOTES_TO_REFUND'], 'told of the note');
    t.match(first.warnings[0].message, new RegExp(n.name), 'by its number');
    const p = pay(first.draft);

    const err = await rig.fails(() => draft(line, name, n));
    t.match(
      String(err?.message),
      new RegExp(`names no credit or debit note.*discard_draft .*${p.name}`),
      'asked again with the note: not the old draft, and what to do'
    );
    await run('discard_draft', { ...p });
    const again = await draft(line, name, n);
    const [row] = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['referenceType', 'referenceName'],
      filters: { parent: pay(again.draft).name },
    })) as Any[];
    t.deepEqual(
      [row.referenceType, row.referenceName],
      [side, n.name],
      'then drafted against it'
    );
  });

  test(`${s}: a line whose refund is posted already`, async (t) => {
    const name = await rig.party(side, 'line posted');
    const n = await note(side, name);
    const p = pay(await refund(n));
    await post(p);
    const line = await bankLine(back(TOTAL));
    const d = await draft(line, name);
    t.ok(
      codes(d).includes('LINE_MAY_BE_POSTED_REFUND'),
      `told: ${codes(d).join(', ')}`
    );
    t.match(
      d.warnings.find((w: Any) => w.code === 'LINE_MAY_BE_POSTED_REFUND')
        ?.message,
      new RegExp(`reconcile_bank_line .*payment: "${p.name}"`),
      'and the call that matches them'
    );
    t.notOk(
      codes(await draft(await bankLine(back('77.00')), name)).includes(
        'LINE_MAY_BE_POSTED_REFUND'
      ),
      'another amount: not told'
    );
  });
}

closeTestFyo(fyo, __filename);
