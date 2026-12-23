/**
 * Issue 318: an approval gives a journal entry's lines in another currency:
 * the amount, the rate and what they give, worked out from what it signed,
 * as the core posts them. Made-up companies; every entry is drafted with the
 * tools and read back with get_approval or get_batch_approval. The shapes no
 * tool drafts any more are read from a snapshot alone.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { foreignLinesOf } from '../foreignLines';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-lines318-0123456789';
const JE = 'JournalEntry';

for (const books of ['VND', 'USD']) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-${books}`, {
    fiscalYear: 2026,
    currency: books,
  });

  let seq = 0;
  const run = async (tool: string, input: Any = {}): Promise<Any> =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `lines318-${books}-${++seq}`,
        agentId: 'books-agent',
        reason: 'made-up company',
        ...input,
      })
    ).result;
  const read = async (tool: string, input: Any): Promise<Any> =>
    (await invokeAgentTool(fyo, tool, input)).result;
  const accounts: Record<string, string> = {};
  const account = async (key: string, currency: string, parent = '1121') => {
    accounts[key] = (
      await createSubAccount(fyo, {
        code: `${parent}-7${Object.keys(accounts).length}`,
        parent,
        name: `${key} account`,
        currency,
      })
    ).name;
  };
  const draft = async (date: string, ...lines: Any[]) =>
    (
      await run('create_draft_journal_entry', {
        date,
        entryType: 'Journal Entry',
        userRemark: 'made up',
        lines,
      })
    ).name as string;
  const ask = async (name: string, action = 'submit', schemaName = JE) =>
    (await run('request_approval', { schemaName, name, action })).approval;
  const post = async (name: string, schemaName = JE) => {
    const { id } = await ask(name, 'submit', schemaName);
    await decideApproval(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    await run('submit_document', { schemaName, name });
    return id as string;
  };
  /** What the approval of a new draft gives, as the agent and page read it. */
  const shown = async (name: string) =>
    (await read('get_approval', { id: (await ask(name)).id })).foreignLines;
  const cost = (key: 'debit' | 'credit', amount: string) => ({
    account: accountName('64227'),
    [key]: amount,
  });

  if (books === 'VND') {
    test('#318, books in VND: money in and out, two lines, a loan, no rate', async (t) => {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
      for (const c of ['USD', 'EUR']) await account(c, c);
      await account('loan', 'USD', '3411');
      const usd = (side: 'Debit' | 'Credit', n: string, rate?: string) => ({
        account: accounts.USD,
        [`foreign${side}`]: n,
        ...(rate ? { exchangeRate: rate } : {}),
      });
      const eur = (side: 'Debit' | 'Credit', n: string, rate: string) => ({
        account: accounts.EUR,
        [`foreign${side}`]: n,
        exchangeRate: rate,
      });
      const line = (currency: string, amount: string, perOne: string) => ({
        account: accounts[currency],
        currency,
        amount,
        rate: { perOne, in: 'VND', of: currency },
      });

      const opened = await draft(
        '2026-07-01',
        usd('Debit', '1000', '25400'),
        eur('Debit', '1000', '28000'),
        cost('credit', '53400000')
      );
      t.deepEqual(
        await shown(opened),
        {
          lines: [
            { ...line('USD', '1000.00', '25400'), worked: '25400000.00' },
            { ...line('EUR', '1000.00', '28000'), worked: '28000000.00' },
          ],
          exchange: null,
        },
        'money in: two lines, each with its rate; nothing posted apart'
      );
      const openedId = await post(opened);

      const out = await draft(
        '2026-07-02',
        usd('Credit', '400', '25900'),
        cost('debit', '10360000')
      );
      const outLines = {
        lines: [
          {
            ...line('USD', '-400.00', '25900'),
            worked: '10360000.00',
            posted: '10160000.00',
          },
        ],
        exchange: { kind: 'gain', amount: '200000.00' },
      };
      t.deepEqual(await shown(out), outLines, 'the issue: money out, a gain');

      t.deepEqual(
        await shown(
          await draft(
            '2026-07-02',
            usd('Credit', '100', '25700'),
            eur('Credit', '100', '27800'),
            cost('debit', '5350000')
          )
        ),
        {
          lines: [
            {
              ...line('USD', '-100.00', '25700'),
              worked: '2570000.00',
              posted: '2540000.00',
            },
            {
              ...line('EUR', '-100.00', '27800'),
              worked: '2780000.00',
              posted: '2800000.00',
            },
          ],
          exchange: { kind: 'gain', amount: '10000.00' },
        },
        '+30,000 and -20,000: one gain, of the entry’s own exchange line'
      );
      const even = await shown(
        await draft(
          '2026-07-02',
          usd('Credit', '100', '25600'),
          eur('Credit', '100', '27800'),
          cost('debit', '5340000')
        )
      );
      t.deepEqual(
        [even.lines.map((l: Any) => l.posted), even.exchange],
        [['2540000.00', '2800000.00'], null],
        '+20,000 and -20,000: no exchange line, so no gain and no loss'
      );
      const loss = await shown(
        await draft(
          '2026-07-02',
          usd('Credit', '100', '25100'),
          cost('debit', '2510000')
        )
      );
      t.deepEqual(
        [loss.lines[0].worked, loss.lines[0].posted, loss.exchange],
        ['2510000.00', '2540000.00', { kind: 'loss', amount: '30000.00' }],
        'money out below the rate in the books: a loss'
      );

      const over = await shown(
        await draft(
          '2026-07-02',
          usd('Credit', '1500', '26000'),
          cost('debit', '39000000')
        )
      );
      t.deepEqual(
        [over.lines[0].worked, over.lines[0].posted, over.exchange],
        ['39000000.00', '38400000.00', { kind: 'gain', amount: '600000.00' }],
        'more goes out than the account holds'
      );

      t.deepEqual(
        await shown(
          await draft(
            '2026-07-02',
            { ...usd('Credit', '10'), credit: '260000' },
            cost('debit', '260000')
          )
        ),
        {
          lines: [
            {
              account: accounts.USD,
              currency: 'USD',
              amount: '-10.00',
              rate: null,
              entered: '260000.00',
              posted: '254000.00',
            },
          ],
          exchange: { kind: 'gain', amount: '6000.00' },
        },
        'no rate: what was entered, and what posts'
      );

      await post(
        await draft(
          '2026-07-03',
          {
            account: accounts.loan,
            foreignCredit: '500',
            exchangeRate: '25400',
          },
          cost('debit', '12700000')
        )
      );
      const repaid = await shown(
        await draft(
          '2026-07-04',
          {
            account: accounts.loan,
            foreignDebit: '100',
            exchangeRate: '25000',
          },
          cost('credit', '2500000')
        )
      );
      t.deepEqual(
        [repaid.lines[0].amount, repaid.lines[0].posted, repaid.exchange],
        ['100.00', '2540000.00', { kind: 'gain', amount: '40000.00' }],
        'a loan paid back above its worked amount is a gain'
      );

      const batch = await run('request_batch_approval', {
        documents: [{ schemaName: JE, name: out }],
      });
      // What the pages read: the approval, and each shown item of a batch.
      const page = async (id: string, query = {}): Promise<Any> => {
        const answer: Any = await handleApprovalsRequest(
          {
            method: 'GET',
            id,
            headers: { authorization: `Bearer ${TOKEN}` },
            query,
          } as Any,
          { getFyo: () => fyo } as Any
        );
        return answer.payload;
      };
      const single = await page((await ask(out)).id);
      t.deepEqual(
        single.approval.foreignLines,
        outLines,
        'the approval’s page reads the same'
      );
      const whole = await page(batch.batch.id, { items: '1' });
      t.deepEqual(
        (whole.batch ?? whole.approval)?.items[0].foreignLines,
        outLines,
        'and a batch’s page'
      );
      const { items } = await read('get_batch_approval', {
        id: batch.batch.id,
        includeItems: true,
      });
      t.deepEqual(items[0].foreignLines, outLines, 'a batch item has the same');

      const plain = await ask(
        await draft('2026-07-05', cost('debit', '1000'), {
          account: accountName('1121-02'),
          credit: '1000',
        })
      );
      t.notOk('foreignLines' in plain, 'an entry in one currency: nothing new');

      // The draft changes after the request: what was signed stays shown.
      const { id } = await ask(out);
      const doc = (await fyo.doc.getDoc(JE, out)) as Any;
      doc.accounts[0].exchangeRate = 25800;
      doc.accounts.find((a: Any) => a.account === accountName('64227')).debit =
        fyo.pesa(10320000);
      await doc.sync();
      const stale = await read('get_approval', { id });
      t.equal(stale.effectiveStatus, 'stale', 'the rate changed: stale');
      t.deepEqual(stale.foreignLines, outLines, 'and the signed rate shown');
      t.notOk(
        JSON.stringify(stale.snapshot).includes('foreignLines'),
        'nothing added to what is signed'
      );

      const done = await read('get_approval', { id: openedId });
      t.equal(done.foreignLines.lines.length, 2, 'a posted one shows them too');
      const cancel = await ask(opened, 'cancel');
      t.deepEqual(
        cancel.foreignLines,
        done.foreignLines,
        'a request to cancel it: what it posted'
      );
    });

    test('#318: an invoice in dollars paid into a đồng account', async (t) => {
      const receivableAccount = accountName('131');
      await run('create_party', {
        name: 'Harbor',
        role: 'Customer',
        currency: 'USD',
      });
      await run('create_item', {
        name: 'Work',
        for: 'Both',
        itemType: 'Service',
        incomeAccount: accountName('5113-05'),
        expenseAccount: accountName('64227'),
        tax: null,
      });
      const { name } = await run('create_draft_sales_invoice', {
        party: 'Harbor',
        receivableAccount,
        date: '2026-07-02',
        exchangeRate: '25400',
        items: [{ item: 'Work', quantity: 1, rate: '1000', tax: null }],
      });
      await post(name, 'SalesInvoice');
      const { journalEntry } = await run('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: name,
        amount: '1000',
        date: '2026-07-10',
        exchangeRate: '25600',
        cashAccount: accountName('1121-02'),
        paymentMethod: 'Cash',
      });
      t.deepEqual(
        await shown(journalEntry.name),
        {
          lines: [
            {
              account: receivableAccount,
              currency: 'USD',
              amount: '-1000.00',
              rate: { perOne: '25600', in: 'VND', of: 'USD' },
              worked: '25600000.00',
              posted: '25400000.00',
            },
          ],
          exchange: { kind: 'gain', amount: '200000.00' },
        },
        'the customer’s line, in the invoice’s currency, on a đồng account'
      );
    });

    test('#318: shapes read from a snapshot alone', (t) => {
      const of = (...rows: Any[]) =>
        foreignLinesOf(fyo, JE, { accounts: rows });
      const row = (more: Any) => ({
        account: 'A',
        debit: '0.00',
        credit: '0.00',
        currency: 'USD',
        foreignDebit: '0',
        foreignCredit: '0',
        exchangeRate: '25400',
        fxAdjustment: false,
        isExchangeDifference: false,
        ...more,
      });
      t.equal(
        of(row({ fxAdjustment: true, debit: '500.00', exchangeRate: '0' })),
        null,
        'a revaluation’s line has no foreign amount'
      );
      for (const flag of ['fxAdjustment', 'isExchangeDifference'])
        t.equal(
          of(row({ [flag]: true, foreignDebit: '100', debit: '2540000.00' })),
          null,
          `${flag}: the core’s flag decides, whatever the amounts`
        );
      const kwd = of(
        row({
          currency: 'KWD',
          foreignCredit: '1.2345',
          exchangeRate: '80000',
          credit: '98800.00',
        })
      );
      t.deepEqual(
        [kwd?.lines[0].amount, kwd?.lines[0].worked, kwd?.lines[0].posted],
        ['-1.235', '98800.00', undefined],
        'three decimals: rounded to the currency first, as the core posts it'
      );
      const rounding = of(
        row({ foreignDebit: '100', debit: '2540000.00' }),
        { account: 'B', debit: '0.00', credit: '2539999.00' },
        row({
          currency: null,
          isExchangeDifference: true,
          exchangeRate: '0',
          credit: '1.00',
        })
      );
      t.deepEqual(
        [rounding?.lines[0].posted, rounding?.exchange],
        [undefined, { kind: 'rounding', amount: '1.00' }],
        'an exchange line that only takes a rounding is no gain'
      );
      const evenButOne = of(
        row({ foreignCredit: '100', credit: '2530000.00' }),
        row({ account: 'C', foreignCredit: '100', credit: '2550000.00' }),
        { account: 'B', debit: '5080001.00', credit: '0.00' },
        row({
          currency: null,
          isExchangeDifference: true,
          exchangeRate: '0',
          credit: '1.00',
        })
      );
      t.deepEqual(
        [evenButOne?.lines.map((l) => l.posted), evenButOne?.exchange],
        [['2530000.00', '2550000.00'], { kind: 'rounding', amount: '1.00' }],
        'nor is one left when the lines’ differences cancel out'
      );
      const loanPaid = of(
        row({
          account: 'Loan',
          foreignDebit: '100',
          exchangeRate: '25000',
          debit: '2540000.00',
        }),
        row({
          foreignCredit: '100',
          exchangeRate: '25000',
          credit: '2540000.00',
        }),
        { account: 'B', debit: '1.00', credit: '0.00' },
        row({
          currency: null,
          isExchangeDifference: true,
          exchangeRate: '0',
          credit: '1.00',
        })
      );
      t.deepEqual(
        [loanPaid?.lines.map((l) => l.posted), loanPaid?.exchange],
        [['2540000.00', '2540000.00'], { kind: 'rounding', amount: '1.00' }],
        'nor when a loan is paid from the bank at one book rate'
      );
      const cents = of(
        row({ foreignCredit: '1.23', exchangeRate: '25400.333' })
      );
      t.equal(
        cents?.lines[0].worked,
        '31242.00',
        'worked out to the books’ own decimals'
      );
      t.equal(
        foreignLinesOf(fyo, 'SalesInvoice', {
          accounts: [row({ foreignDebit: '100', debit: '2540000.00' })],
        }),
        null,
        'no other document'
      );
      t.end();
    });
  } else {
    test('#318, books in USD: a đồng account at the bank’s rate', async (t) => {
      await account('VND', 'VND');
      const exchangeRate = 1 / 25400;
      const snapshot = (rate: number, credit: string) => ({
        accounts: [
          {
            account: accounts.VND,
            currency: 'VND',
            debit: '0.00',
            credit,
            foreignDebit: '0',
            foreignCredit: '254000000',
            exchangeRate: String(rate),
            fxAdjustment: false,
            isExchangeDifference: false,
          },
        ],
      });
      t.deepEqual(
        foreignLinesOf(fyo, JE, snapshot(exchangeRate, '10000.00')),
        {
          lines: [
            {
              account: accounts.VND,
              currency: 'VND',
              amount: '-254000000.00',
              rate: { perOne: '25400', in: 'VND', of: 'USD' },
              worked: '10000.00',
            },
          ],
          exchange: null,
        },
        'the issue’s example: 25400 VND for 1 USD gives 10,000.00'
      );
      const old = foreignLinesOf(fyo, JE, snapshot(0.000039, '9906.00'));
      t.deepEqual(
        [old?.lines[0].rate, old?.lines[0].worked, old?.lines[0].posted],
        [{ perOne: '0.000039', in: 'USD', of: 'VND' }, '9906.00', undefined],
        'an old rate that no printed one gives: the dollars for one đồng'
      );
      const kept = foreignLinesOf(fyo, JE, snapshot(exchangeRate, '10000.03'));
      t.deepEqual(
        [kept?.lines[0].worked, kept?.lines[0].posted, kept?.exchange],
        ['10000.00', '10000.03', null],
        'a draft that keeps its earlier figure (#276): said, no gain or loss'
      );

      await run('import_bank_statement', {
        account: accounts.VND,
        content: 'Date,Amount,Description\n2026-07-05,-254000000,Rent',
        mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
      });
      const [line] = (
        await read('list_unreconciled_bank_lines', { account: accounts.VND })
      ).lines;
      const drafted = await run('create_draft_from_bank_line', {
        line: line.name,
        type: JE,
        account: accountName('64227'),
        vndRate: '25400',
      });
      t.deepEqual(
        (await shown(drafted.draft.name)).lines[0],
        {
          account: accounts.VND,
          currency: 'VND',
          amount: '-254000000.00',
          rate: { perOne: '25400', in: 'VND', of: 'USD' },
          worked: '10000.00',
        },
        'the same, drafted from the bank line'
      );
    });
  }
  closeTestFyo(fyo, __filename);
}
