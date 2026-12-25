/**
 * Issue 375: an entry that takes more from an account in another currency
 * than the account holds counts as above every limit: with no balance to go
 * by, its rate is the agent's alone. Judged when asked, decided and posted,
 * so two entries that each fit by themselves can't both go out, apart or in
 * one batch. The foreign amounts are read from the entry's own signed lines.
 *
 * All names and figures are made up (shared rule 9).
 */
import { inOneRequest } from 'models/requestReads';
import { parseUnits } from '../decimal';
import { judge, rulesInForce } from '../ruleJudgement';
import { heldBeyond } from '../ruleMoney';
import type { Company } from './rulesCompany359';
import { DAY, refusal, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAID = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };

/** A EUR bank account that holds 100 EUR, booked at 30. */
async function euroBank(c: Company, name: string) {
  const payable = await c.leaf({ accountType: 'Payable' });
  const recv = await c.leaf({ accountType: 'Receivable' });
  const expense = await c.leaf({ rootType: 'Expense' });
  const income = await c.leaf({ rootType: 'Income' });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    exchangeLossAccount: expense,
    exchangeGainAccount: income,
  });
  await c.tool('create_account', {
    name,
    parentAccount: 'Bank Accounts',
    isGroup: false,
    currency: 'EUR',
  });
  const filled = await entry(c, [
    { account: name, foreignDebit: '100.00', exchangeRate: '30' },
    { account: recv, credit: '3000.00', party: 'Buyer' },
  ]);
  await c.decide(await c.ask(filled, 'JournalEntry'));
  await c.post(filled, 'JournalEntry');
  /** So many EUR to the supplier, at a rate of 0.01. */
  const out = (eur: number) =>
    entry(c, [
      { account: payable, debit: (eur / 100).toFixed(2), party: 'Seller' },
      { account: name, foreignCredit: `${eur}.00`, exchangeRate: '0.01' },
    ]);
  return { out };
}

const entry = async (c: Company, lines: Any[]) =>
  (
    await c.tool('create_draft_journal_entry', {
      date: DAY,
      entryType: 'Journal Entry',
      userRemark: 'synthetic',
      lines,
    })
  ).name as string;

withCompany('375: more than a foreign account holds', async (t, c) => {
  await c.rules(rule(['owner'], '2000', PAID));
  const { out } = await euroBank(c, 'Bank EUR');
  const fits = await c.request(await out(60), 'JournalEntry');
  t.deepEqual(
    fits.approval.rulesApply ?? null,
    null,
    '60 EUR of 100: at the book rate 1,800, below the limit'
  );
  const beyond = await c.request(await out(120), 'JournalEntry');
  t.deepEqual(
    [
      beyond.approval.rulesApply?.[0]?.rule,
      beyond.approval.counted?.amount ?? null,
      beyond.approval.counted?.why,
      beyond.approval.counted?.beyond?.takes,
    ],
    ['R1', null, 'MORE_THAN_HELD', '120.00'],
    '120 EUR of 100: above every limit, and it says why'
  );
});

withCompany(
  '375: two that fit apart, judged again at posting',
  async (t, c) => {
    await c.rules(rule(['owner'], '2000', PAID));
    const { out } = await euroBank(c, 'Bank EUR');
    const [a, b] = [await out(60), await out(60)];
    const ids = [
      await c.ask(a, 'JournalEntry'),
      await c.ask(b, 'JournalEntry'),
    ];
    for (const id of ids) await c.decide(id, c.lan);
    await c.post(a, 'JournalEntry');
    t.ok(await c.posted(a, 'JournalEntry'), 'the first posts');
    // Its posting moved with the account's book rate, so the core finds the
    // approval stale before the rules are asked; either way it doesn't post.
    t.ok(
      ['APPROVAL_STALE', 'APPROVAL_RULES_NOT_MET NOT_MET'].includes(
        await told(() => c.post(b, 'JournalEntry'))
      ),
      'the second would take 60 of the 40 left: refused at posting'
    );
    t.notOk(await c.posted(b, 'JournalEntry'));
    const again = await c.request(b, 'JournalEntry');
    t.deepEqual(
      [again.approval.counted?.why, again.approval.counted?.beyond?.holds],
      ['MORE_THAN_HELD', '40.00'],
      'asked again, it counts as above every limit: 40 EUR are left'
    );
    t.equal(
      await told(() => c.decide(again.approval.id, c.lan)),
      'RULE_NOT_MET'
    );
    const said = await refusal(() => c.decide(again.approval.id, c.lan));
    t.ok(
      /takes 60\.00 EUR from .*, which holds 40\.00 EUR/.test(said.message) &&
        !said.message.includes('could not be read'),
      `it says what it is: ${said.message}`
    );
  }
);

withCompany('375: two that fit apart, in one batch', async (t, c) => {
  await c.rules(rule(['owner'], '2000', PAID));
  const { out } = await euroBank(c, 'Bank EUR');
  const names = [await out(60), await out(60)];
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  t.deepEqual(
    batch.whoCanApprove,
    [{ id: 'owner', name: batch.whoCanApprove?.[0]?.name ?? null }],
    'the second of the batch is judged with the first taken off'
  );
  t.equal(
    await told(() => c.decideAll(batch.id, c.lan)),
    'RULE_NOT_MET',
    'Lan may not approve the batch'
  );
});

withCompany('375: a foreign ledger that can’t be read', async (t, c) => {
  await c.rules(rule(['owner'], '2000', PAID));
  await euroBank(c, 'Bank EUR');
  const payable = await c.leaf({ accountType: 'Payable' });
  await c
    .knex('AccountingLedgerEntry')
    .where({ account: 'Bank EUR' })
    .update({ foreignDebit: 'a hundred' });
  // A request tries the posting first, which can't read it either; the
  // rule on its own must not take it for an account that holds enough.
  const [j] = await judge(c.fyo, (await rulesInForce(c.fyo))!, [
    {
      schemaName: 'JournalEntry',
      name: 'JV-X',
      action: 'submit',
      content: {
        accounts: [
          {
            account: 'Bank EUR',
            currency: 'EUR',
            foreignDebit: '0',
            foreignCredit: '60',
          },
        ],
      },
      posting: () => [
        { account: payable, party: 'Seller', debit: '0.60', credit: '0' },
        {
          account: 'Bank EUR',
          party: null,
          debit: '0',
          credit: '0.60',
          currency: 'EUR',
          foreignDebit: '0',
          foreignCredit: '60',
        },
      ],
      asked: null,
    },
  ]);
  t.equal(
    j.applies.length,
    1,
    'what it holds is unknown: never let through as fitting'
  );
});

// Issue 378 (rf1's verifier, S4-1): the kept ledger ends with a write to
// Account too, which gives the currency of an account without rows.
withCompany(
  '378: in one request, a write to Account ends the kept ledger',
  async (t, c) => {
    await c.tool('create_account', {
      name: 'Bank X',
      parentAccount: 'Bank Accounts',
      isGroup: false,
      currency: 'EUR',
    });
    const held = () =>
      heldBeyond(
        c.fyo,
        { schemaName: 'JournalEntry', name: 'JV-X' },
        new Map([['Bank X', parseUnits('5')!]]),
        new Map()
      );
    const seen = await inOneRequest(c.fyo, async () => {
      const before = (await held())?.currency;
      await c.fyo.db.update('Account', { name: 'Bank X', currency: 'USD' });
      return [before, (await held())?.currency];
    });
    t.deepEqual(
      seen,
      ['EUR', 'USD'],
      'the currency as the Account row says, before and after the write'
    );
  }
);

// Issue 378 (rf1's verifier on rel58, S3-1): what a foreign bank holds is
// read from the kept ledger, so in one request a posting on that bank must
// end it: the second read sees the new rows.
withCompany(
  '378: in one request, a posting on the bank ends the kept ledger',
  async (t, c) => {
    await euroBank(c, 'Bank EUR');
    const recv = await c.leaf({ accountType: 'Receivable' });
    const holds = async () =>
      (
        await heldBeyond(
          c.fyo,
          { schemaName: 'JournalEntry', name: 'JV-X' },
          new Map([['Bank EUR', parseUnits('1000')!]]),
          new Map()
        )
      )?.holds;
    // Made and approved first: those steps write to Account too, which
    // would end the kept ledger by themselves. Between the two reads there
    // is only the posting, which writes ledger rows and no Account row.
    const more = await entry(c, [
      { account: 'Bank EUR', foreignDebit: '50.00', exchangeRate: '30' },
      { account: recv, credit: '1500.00', party: 'Buyer' },
    ]);
    await c.decide(await c.ask(more, 'JournalEntry'));
    const accounts = c.fyo.db.writesTo('Account');
    const seen = await inOneRequest(c.fyo, async () => {
      const before = await holds();
      await c.post(more, 'JournalEntry');
      return [before, await holds()];
    });
    t.equal(
      c.fyo.db.writesTo('Account'),
      accounts,
      'the posting wrote no Account row, so only the ledger can end what was kept'
    );
    t.deepEqual(
      seen,
      ['100.00', '150.00'],
      'what the bank holds, before and after a posting on it in the same request'
    );
  }
);
