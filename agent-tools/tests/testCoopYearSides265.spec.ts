/**
 * Issue 265 (task co1 round 2 step 4): a cooperative's year split by the
 * decree (models/cooperative/yearSides.ts), on posted books. The finance
 * architect's example: inputs bought for 80 and sold to a member for 100,
 * goods bought for 50 and sold to others for 100: 20 from members and 50
 * from others, whether the goods go straight to expense or through stock.
 * What isn't known is listed, and then there is no split.
 * Figures in millions of đồng. Synthetic company only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { COOPERATIVE_AGREEMENT } from 'models/cooperative/agreements';
import {
  COOPERATIVE_MARK,
  LINE_PURPOSE,
  postedLines,
} from 'models/cooperative/linePurposes';
import {
  StatementValues,
  ValueKind,
  writeStatementValue,
} from 'models/cooperative/statementValues';
import { yearSides } from 'models/cooperative/yearSides';
import { COOP_YEAR_STATEMENT } from 'models/cooperative/yearStatements';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { recordCooperativeMember, setCooperativeCharter } from '../cooperative';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-coop-sides-265';
const MEMBER = 'Thành viên A (synthetic)';
const BUYER = 'Khách X (synthetic)';
const SUPPLIER = 'Nhà cung cấp S (synthetic)';
const INPUTS = 'Phân bón (synthetic)';
const OTHER = 'Gạo (synthetic)';
const M = 1_000_000;
const YEAR = {
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
};
const SAID = {
  approverId: 'Chủ nhiệm (synthetic)',
  reason: 'Đã kiểm tra với kế toán (synthetic)',
};
const opened: Fyo[] = [];

async function books(stock: boolean) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: `HTX Tách Bên ${opened.length} (synthetic)`,
      bankName: 'NH Mẫu',
      country: 'Vietnam',
      organizationType: 'cooperative',
      fiscalYearStart: '2026-01-01',
    } as NewCompanyOptions),
    fyo
  );
  opened.push(fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[];
  const acc = (n: string) =>
    String(accounts.find((a) => a.accountNumber === n)?.name);
  for (const name of [MEMBER, BUYER, SUPPLIER])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Both',
        defaultAccount: acc(name === SUPPLIER ? '331' : '131'),
      })
      .sync();
  const owner = { ...SAID, approverKind: 'human' as const };
  await setCooperativeCharter(fyo, {
    date: '2026-01-01',
    kind: 'cooperative',
    funds: [
      {
        name: 'Quỹ chung không chia (synthetic)',
        fromMembersPercent: '5',
        fromOthersPercent: '5',
        indivisible: true,
      },
    ],
    useSharePercent: '100',
    externalBasis: 'use',
    useMeasure: 'sales',
    ...owner,
  } as Any);
  await recordCooperativeMember(fyo, {
    action: 'admit',
    party: MEMBER,
    date: '2026-01-01',
    kind: 'official',
    ...owner,
  } as Any);
  for (const name of [INPUTS, OTHER])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        for: 'Both',
        itemType: 'Product',
        unit: 'Unit',
        trackItem: stock,
        incomeAccount: acc('5111'),
        ...(stock ? {} : { expenseAccount: acc('632') }),
      })
      .sync();

  let seq = 0;
  const id = opened.length;
  const write = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `coop-sides-${id}-${++seq}`,
        agentId: 'coop-agent',
        reason: 'issue 265 example',
        ...input,
      })
    ).result as Any;
  const post = async (schemaName: string, name: string) => {
    const asked = await write('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      asked.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    await write('submit_document', { schemaName, name });
    return name;
  };
  const invoice = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    party: string,
    item: string,
    amount: number,
    more: { purpose?: string; date?: string; account?: string } = {}
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      account: acc(schemaName === 'SalesInvoice' ? '131' : '331'),
      date: parseCalendarDate(more.date ?? '2026-05-10'),
      items: [
        {
          item,
          rate: fyo.pesa(amount * M),
          quantity: 1,
          ...(more.purpose ? { [LINE_PURPOSE]: more.purpose } : {}),
        },
      ],
    } as DocValueMap);
    await doc.runFormulas();
    if (more.account)
      await (doc.items as Doc[])[0].set('account', acc(more.account));
    await doc.sync();
    return post(schemaName, String(doc.name));
  };
  const journal = async (debit: string, credit: string, amount: number) => {
    const made = await write('create_draft_journal_entry', {
      date: '2026-06-10',
      lines: [
        { account: debit, debit: String(amount * M) },
        { account: credit, credit: String(amount * M) },
      ],
    });
    return post('JournalEntry', String(made.name));
  };
  const throughStock = async (
    side: 'buy' | 'sell',
    party: string,
    item: string,
    amount: number
  ) => {
    const buy = side === 'buy';
    const moved = await write(
      buy ? 'create_draft_purchase_receipt' : 'create_draft_shipment',
      {
        party,
        date: buy ? '2026-05-01' : '2026-05-10',
        items: [
          {
            item,
            quantity: 1,
            rate: String(amount * M),
            location: fyo.singles.InventorySettings!.defaultLocation,
          },
        ],
      }
    );
    await post(buy ? 'PurchaseReceipt' : 'Shipment', moved.name);
    const made = await write(
      buy ? 'draft_invoice_from_receipt' : 'draft_invoice_from_shipment',
      { [buy ? 'receipt' : 'shipment']: moved.name }
    );
    await post(
      buy ? 'PurchaseInvoice' : 'SalesInvoice',
      made.draft?.name ?? made.name
    );
  };
  const agree = (began: string, ended?: string) =>
    fyo.doc
      .getNewDoc(COOPERATIVE_AGREEMENT, {
        party: MEMBER,
        began: parseCalendarDate(began),
        ...(ended ? { ended: parseCalendarDate(ended) } : {}),
        ...SAID,
      } as DocValueMap)
      .sync();
  const state = <K extends ValueKind>(kind: K, value: StatementValues[K]) =>
    fyo.doc
      .getNewDoc(COOP_YEAR_STATEMENT, {
        fiscalYear: '2026',
        kind,
        value: writeStatementValue(kind, value),
        ...SAID,
      })
      .sync();
  const mark = async (
    documentType: string,
    document: string,
    at: number,
    purpose: string
  ) => {
    const l = (await postedLines(fyo, documentType, document))[at];
    await fyo.doc
      .getNewDoc(COOPERATIVE_MARK, {
        documentType,
        document,
        line: l.line,
        account: l.account,
        amount: l.amount,
        item: l.item,
        purpose,
        ...SAID,
      } as DocValueMap)
      .sync();
  };
  const units = (v: unknown) =>
    BigInt(fyo.pesa(String(v ?? 0) || '0').round(0));
  /** The split in millions: [members, others, fund], or what is missing. */
  const split = async () => {
    const y = await yearSides(fyo, YEAR, units);
    const s = y.sides;
    return s
      ? [s.members, s.others, s.fund].map((v) => Number(v) / M)
      : y.pending
          .map((p) => `${p.why} ${Number(p.amount) / M}`)
          .sort((a, b) => a.localeCompare(b));
  };
  const read = () => yearSides(fyo, YEAR, units);
  const fund = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
    })) as Any[]
  ).find((a) => String(a.name).includes('Quỹ chung không chia'))?.name;
  return {
    fyo,
    acc,
    invoice,
    journal,
    throughStock,
    agree,
    state,
    mark,
    split,
    read,
    fund: String(fund),
  };
}

/** The example, straight to expense, with each bill's purpose marked. */
async function example() {
  const b = await books(false);
  await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80, {
    purpose: 'member-goods',
  });
  await b.invoice('PurchaseInvoice', SUPPLIER, OTHER, 50, {
    purpose: 'others',
  });
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.invoice('SalesInvoice', BUYER, OTHER, 100);
  await b.agree('2026-01-01');
  return b;
}

test('setup', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});

test('straight to expense: 20 and 50 once marked; until then, what is missing', async (t) => {
  const b = await books(false);
  const inputs = await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80);
  const goods = await b.invoice('PurchaseInvoice', SUPPLIER, OTHER, 50);
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.invoice('SalesInvoice', BUYER, OTHER, 100);
  t.deepEqual(await b.split(), ['agreement 100', 'mark -50', 'mark -80']);
  await b.agree('2026-01-01');
  t.deepEqual(await b.split(), ['mark -50', 'mark -80'], 'the agreement');
  await b.mark('PurchaseInvoice', inputs, 0, 'member-goods');
  await b.mark('PurchaseInvoice', goods, 0, 'others');
  t.deepEqual(await b.split(), [20, 50, 0]);
  t.end();
});

test('through stock: 20 and 50, each cost on the side of its own sale', async (t) => {
  const b = await books(true);
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  await b.throughStock('buy', SUPPLIER, OTHER, 50);
  await b.throughStock('sell', MEMBER, INPUTS, 100);
  await b.throughStock('sell', BUYER, OTHER, 100);
  t.deepEqual(
    await b.split(),
    ['agreement -80', 'agreement 100'],
    'the sale and its cost wait together'
  );
  await b.agree('2026-01-01');
  t.deepEqual(await b.split(), [20, 50, 0], 'nothing to mark');
  t.end();
});

test('the agreement’s days: a sale before it is with others', async (t) => {
  for (const [began, ended, want] of [
    ['2026-05-10', '2026-05-10', [20, 50, 0]],
    ['2026-05-11', undefined, [-80, 150, 0]],
    ['2026-01-01', '2026-05-09', [-80, 150, 0]],
  ] as const) {
    const b = await books(false);
    await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80, {
      purpose: 'member-goods',
    });
    await b.invoice('PurchaseInvoice', SUPPLIER, OTHER, 50, {
      purpose: 'others',
    });
    await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
    await b.invoice('SalesInvoice', BUYER, OTHER, 100);
    await b.agree(began, ended);
    t.deepEqual(await b.split(), want, `${began} to ${ended ?? 'today'}`);
  }
  t.end();
});

test('a gift for the fund is the fund’s, whole, once the owner says so', async (t) => {
  const b = await example();
  const gift = await b.journal(b.acc('1121'), b.acc('711'), 10);
  t.deepEqual(await b.split(), ['confirm 10']);
  await b.state('cost-list', {
    items: [
      { account: b.acc('711'), entry: '', side: 'others' },
      { account: b.acc('711'), entry: gift, side: 'fund' },
    ],
  });
  t.deepEqual(await b.split(), [20, 50, 10], 'the entry before the account');
  await b.state('cost-list', {
    items: [{ account: b.acc('711'), entry: '', side: 'shared' }],
  });
  t.deepEqual(await b.split(), ['confirm 10'], '711 can’t be shared');
  t.end();
});

test('interest on the fund’s savings, then corrected: never paid to it twice', async (t) => {
  const b = await example();
  const got = await b.journal(b.acc('1121'), b.acc('515'), 10);
  t.deepEqual(await b.split(), [20, 60, 0], 'unmarked interest is from others');
  await b.mark('JournalEntry', got, 1, 'fund');
  t.deepEqual(await b.split(), [20, 50, 10], 'marked');
  await b.journal(b.acc('515'), b.fund, 10);
  t.deepEqual(await b.split(), [20, 50, 0], 'moved to the fund: once');
  t.end();
});

test('management costs wait for the owner’s basis, and for books that still fit it', async (t) => {
  const b = await example();
  await b.journal(b.acc('6422'), b.acc('1121'), 10);
  t.deepEqual(await b.split(), ['basis -10']);
  const basis = {
    numerator: '3',
    denominator: '10',
    words: 'theo doanh thu (synthetic)',
    revenue: String(200 * M),
    management: String(10 * M),
  };
  await b.state('management-basis', basis);
  t.deepEqual(await b.split(), [17, 43, 0], '3 and 7');
  await b.journal(b.acc('6422'), b.acc('1121'), 5);
  t.deepEqual(await b.split(), ['basis-moved -15'], 'more costs since');
  t.end();
});

test('income tax in the parts the owner states: they must add up to it', async (t) => {
  const b = await example();
  await b.journal(b.acc('8211'), b.acc('1121'), 10);
  t.deepEqual(await b.split(), ['tax -10']);
  await b.state('tax', {
    members: String(4 * M),
    others: String(7 * M),
    fund: '0',
  });
  t.deepEqual(await b.split(), ['tax-moved -10'], '11, not 10');
  await b.state('tax', {
    members: String(4 * M),
    others: String(6 * M),
    fund: '0',
  });
  t.deepEqual(await b.split(), [16, 44, 0]);
  t.end();
});

test('a side below zero, and what can’t be separated', async (t) => {
  const b = await example();
  await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 40, {
    purpose: 'member-goods',
  });
  const y = await b.read();
  t.deepEqual(await b.split(), [-20, 50, 0]);
  t.deepEqual(
    [y.paid!.members, y.paid!.others, y.paid!.fund].map((v) => Number(v) / M),
    [0, 30, 0],
    'never more than the income: others bear it'
  );
  await b.state('not-separable', {});
  t.deepEqual(await b.split(), [0, 30, 0], 'all of it from others');
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
