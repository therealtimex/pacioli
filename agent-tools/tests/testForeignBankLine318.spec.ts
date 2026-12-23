/**
 * Issue 318: a bank line on an account in another currency. Its related
 * record gives its own amount and currency (it read "total 0"); the link
 * search finds it by that amount; and a payment asked from it is refused
 * with what to draft instead, for a party in any currency. Two made-up
 * companies: books in USD with a đồng account, books in đồng with a USD
 * account.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import type { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { linkCandidates, relatedRecordsOf } from '../relatedRecords';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BANK_LINE = 'BankStatementLine';

for (const c of [
  {
    books: 'USD',
    other: 'VND',
    amount: '-254000000',
    total: '-254000000.00',
    rate: { vndRate: '25400' },
    says: 'vndRate, the đồng for one USD as the bank prints it',
    posted: '10000.00',
  },
  {
    books: 'VND',
    other: 'USD',
    amount: '-400.25',
    total: '-400.25',
    rate: { exchangeRate: '25400' },
    says: 'exchangeRate, the VND for one USD as the bank prints it',
    posted: '10166350.00',
  },
]) {
  const fyo = getTestFyo();
  setupVnTestFyo(fyo, `${__filename}-${c.books}`, {
    fiscalYear: 2026,
    currency: c.books,
  });

  test(`#318, books in ${c.books}: a ${c.other} bank line`, async (t) => {
    let seq = 0;
    const run = async (tool: string, input: Any): Promise<Any> =>
      (
        await invokeAgentTool(fyo, tool, {
          idempotencyKey: `line318-${c.books}-${++seq}`,
          agentId: 'bank-agent',
          reason: 'made-up company',
          ...input,
        })
      ).result;
    const statement = (account: string, rows: string[]) =>
      run('import_bank_statement', {
        account,
        content: ['Date,Amount,Description', ...rows].join('\n'),
        mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
      });
    const bank = (
      await createSubAccount(fyo, {
        code: '1121-88',
        parent: '1121',
        name: `Bank ${c.other}`,
        currency: c.other,
      })
    ).name as string;
    const own = accountName('1121-02');
    await statement(bank, [`2026-07-05,${c.amount},Rent`]);
    await statement(own, ['2026-07-06,-300,Fee']);
    const lineOf = async (account: string) =>
      (
        (
          await invokeAgentTool(fyo, 'list_unreconciled_bank_lines', {
            account,
          })
        ).result as Any
      ).lines[0].name as string;
    const [line, ordinary] = [await lineOf(bank), await lineOf(own)];

    const find = async (q: string) =>
      (await linkCandidates(fyo, BANK_LINE, q, 20, 'en')).map((r) => [
        r.name,
        r.total,
        r.currency,
      ]);
    const foreign = [line, c.total, c.other];
    const plain = [ordinary, '-300.00', c.books];
    const figure = c.amount.replace('-', '');
    t.deepEqual(await find(c.amount), [foreign], 'found by its amount');
    t.deepEqual(await find(figure), [foreign], 'and without the sign');
    t.deepEqual(await find('300'), [plain], 'an ordinary line as before');
    t.deepEqual(await find('0.00'), [], 'no line by 0');

    for (const currency of [c.other, c.books]) {
      const party = `Supplier ${currency}`;
      await run('create_party', { name: party, role: 'Supplier', currency });
      const error = await run('create_draft_from_bank_line', {
        line,
        type: 'Payment',
        party,
      }).then(
        () => null,
        (e: AgentToolError) => e
      );
      t.equal(
        (error?.details as Any)?.bankCode,
        'BANK_FOREIGN_LINE_NEEDS_JOURNAL',
        `a payment to a party in ${currency}: refused for the line`
      );
      t.ok(
        error?.message.includes('Draft type JournalEntry with account and') &&
          error.message.includes(c.says),
        `the refusal names the rate to give: ${String(error?.message)}`
      );
    }
    if (c.books === 'USD') {
      const error = await run('create_draft_from_bank_line', {
        line: ordinary,
        type: 'Payment',
        party: 'Supplier VND',
      }).then(
        () => null,
        (e: AgentToolError) => e
      );
      t.equal(
        (error?.details as Any)?.field,
        'party',
        'an ordinary line keeps the check of the party’s currency'
      );
    }

    // What the refusal says to draft, as it says it.
    const { draft } = await run('create_draft_from_bank_line', {
      line,
      type: 'JournalEntry',
      account: accountName('64227'),
      ...c.rate,
    });
    const row = draft.accounts.find((a: Any) => a.account === bank);
    t.equal(row.credit, c.posted, 'the entry it advises is drafted');
    const doc = await fyo.doc.getDoc('JournalEntry', draft.name);
    const related = await relatedRecordsOf(
      fyo,
      'JournalEntry',
      draft.name,
      doc
    );
    t.deepEqual(
      related.map((r) => [r.how, r.name, r.total, r.currency]),
      [['bankLine', ...foreign]],
      'the entry shows the line with its own amount and currency'
    );
  });
  closeTestFyo(fyo, __filename);
}
