/**
 * Task vn10 (#108, #110): the cash flow forms in the books' first year, when
 * a supplier was paid in advance before the books. The opening entry is dated
 * in that year, but the money was paid earlier: an entry that shows what it
 * was for is named, as it is in any later year.
 *
 * Each supplier had been paid 30 before the books (millions; all made up):
 * - SWITCHED: goods billed 30, taken as paid by it; a machine billed 30; the
 *   goods' 30 paid, linked. So the advance was for the machine: 21 −30 there;
 * - FREED: a machine billed 30, taken as paid by it (21 −30, in February);
 *   then the machine's 30 paid, linked. The advance was for something else.
 */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const M = 1000000;
const [SWITCHED, FREED] = ['Nhà cung cấp Đổi', 'Nhà cung cấp Trả'];

for (const type of ['tt133', 'tt99'] as const)
  test(`${type}: money paid before the books, put right in their first year`, async (t) => {
    const t99 = type === 'tt99';
    const [asset, goods, capital] = t99
      ? ['211', '6427', '41111']
      : ['2111', '6422', '4111'];
    const fyo = getTestFyo();
    t.teardown(() => fyo.close());
    let seq = 0;
    const tool = async (name: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, name, input)).result as Any;
    const draft = (name: string, input: Record<string, unknown>) =>
      tool(name, {
        idempotencyKey: `first-year-${++seq}`,
        agentId: 'cash-agent',
        reason: 'first year test',
        ...input,
      });
    const named = async (accountNumber: string) =>
      String(
        (
          await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountNumber },
          })
        )[0].name
      );
    const je = async (
      date: string,
      lines: [string, number, Record<string, unknown>?][],
      entryType = 'Journal Entry'
    ) => {
      const { name } = await draft('create_draft_journal_entry', {
        date,
        entryType,
        lines: lines.map(([account, v, more]) => ({
          account,
          [v > 0 ? 'debit' : 'credit']: String(Math.abs(v) * M),
          ...more,
        })),
      });
      await (await fyo.doc.getDoc('JournalEntry', name)).submit();
      return name as string;
    };
    const bill = async (date: string, party: string, account: string) => {
      const { name } = await draft('create_draft_purchase_invoice', {
        party,
        date,
        items: [
          {
            item: 'Hàng',
            quantity: 1,
            rate: String(30 * M),
            tax: 'Không thuế',
          },
        ],
      });
      const doc = (await fyo.doc.getDoc('PurchaseInvoice', name)) as Any;
      await doc.items[0].set('account', await named(account));
      await doc.sync();
      await doc.submit();
      return name as string;
    };
    const pays = (date: string, party: string, name: string) =>
      je(date, [
        [
          '331',
          30,
          { party, against: { schemaName: 'PurchaseInvoice', name } },
        ],
        ['1111', -30],
      ]);
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty Năm Đầu Mẫu',
        currency: 'VND',
        organizationType: type,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'Không thuế',
        details: [{ account: await named('1331'), rate: 0 }],
      })
      .sync();
    for (const name of [SWITCHED, FREED])
      await draft('create_party', { name, role: 'Supplier' });
    await draft('create_item', {
      name: 'Hàng',
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount: await named('5111'),
      expenseAccount: await named(goods),
      tax: 'Không thuế',
    });
    await je(
      '2026-01-01',
      [
        ['1111', 500],
        ['331', 30, { party: SWITCHED }],
        ['331', 30, { party: FREED }],
        [capital, -560],
      ],
      'Opening Entry'
    );
    const first = await bill('2026-02-01', SWITCHED, goods);
    const machine = await bill('2026-02-01', FREED, asset);
    await bill('2026-03-01', SWITCHED, asset);
    const switched = await pays('2026-06-01', SWITCHED, first);
    const freed = await pays('2026-06-02', FREED, machine);
    const out = await tool('get_statutory_form', {
      form: t99 ? 'VN-B03-DN' : 'VN-B03-DNN',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    t.equal(
      Number(out.lines.find((l: Any) => l.code === '21').amounts.current) / M,
      -60,
      'line 21: the two machines, once each'
    );
    t.deepEqual(
      out.warnings
        .filter((w: Any) => w.column === 'current')
        .flatMap((w: Any) =>
          w.entries.map((e: Any) => `${w.code} ${e.referenceName}`)
        )
        .sort(),
      [
        `CASH_LINES_correctedHere ${switched}`,
        `CASH_LINES_correctedHere ${freed}`,
        `CASH_LINES_paidInAdvance ${machine}`,
      ].sort(),
      'both entries that put it right are named'
    );
    t.ok(
      out.checks.every((c: Any) => c.ties),
      '50, 60 and 70 tie'
    );
  });
