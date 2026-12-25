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
import {
  clearPostedReadingCaches,
  Invoice,
} from 'models/baseModels/Invoice/Invoice';
import { agreementsInForce } from 'models/cooperative/agreements';
import { membersCapitalAccountOf } from 'models/cooperative/cooperative';
import {
  LINE_PURPOSE,
  marksInForce,
  postedLines,
  PURPOSES,
} from 'models/cooperative/linePurposes';
import { incomeDistribution } from 'models/cooperative/distribution';
import type { ValueKind } from 'models/cooperative/statementValues';
import { yearSides } from 'models/cooperative/yearSides';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { recordCooperativeMember, setCooperativeCharter } from '../cooperative';
import {
  CooperativeSplitRequest,
  MarkReads,
  purposesOffered,
  saveCooperativeSplit,
} from '../cooperativeSplit';
import { nameDistributionEntry } from '../distributionEntry';
import { incomeDistributionPage } from '../incomeDistributionPage';
import { invokeAgentTool } from '../invoke';
import { memberAgreementOf } from '../linePurpose';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-coop-sides-265';
const MEMBER = 'Thành viên A (synthetic)';
const SECOND = 'Thành viên B (synthetic)';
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

async function books(
  stock: boolean,
  useMeasure: 'sales' | 'purchases' = 'sales'
) {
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
    useMeasure,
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
    return post(
      buy ? 'PurchaseInvoice' : 'SalesInvoice',
      String(made.draft?.name ?? made.name)
    );
  };
  /** What the owner says, saved as the settings route saves it. */
  const say = (request: CooperativeSplitRequest) =>
    twice.run(fyo, Object.keys(request)[0], () =>
      saveCooperativeSplit(fyo, request, owner)
    );
  const agree = (began: string, ended?: string) =>
    say({ memberAgreement: { party: MEMBER, began, ended } });
  const state = (kind: ValueKind, given: Record<string, unknown> = {}) =>
    say({ cooperativeYear: { fiscalYear: '2026', kind, ...given } });
  const lineOf = async (
    documentType: string,
    document: string,
    at: number
  ) => ({
    documentType,
    document,
    line: (await postedLines(fyo, documentType, document))[at].line,
  });
  const mark = async (
    documentType: string,
    document: string,
    at: number,
    purpose: string,
    household?: string
  ) =>
    say({
      cooperativePurposes: [
        {
          ...(await lineOf(documentType, document, at)),
          purpose,
          ...(household ? { household } : {}),
        },
      ],
    });
  /** Why the owner's request is refused, or null when it is saved. */
  const refusal = async (request: CooperativeSplitRequest) => {
    try {
      await say(request);
      return null;
    } catch (e) {
      const { code, details } = e as Any;
      return String(details?.reason ?? code);
    }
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
  /** Each member's use in millions, or why the year isn't known. */
  const use = async () => {
    const d = await incomeDistribution(fyo, '2026').catch((e) => e as Any);
    return d.members
      ? Object.fromEntries(
          d.members
            .filter((m: Any) => m.use)
            .map((m: Any) => [m.party, Number(m.use) / M])
        )
      : [
          d.code,
          ...(d.more?.pending ?? []).map(
            (p: Any) => `${p.why} ${p.party} ${Number(p.amount) / M}`
          ),
        ];
  };
  /** A member besides MEMBER, from the year's first day. */
  const admit = async (party: string) => {
    await fyo.doc
      .getNewDoc('Party', {
        name: party,
        role: 'Both',
        defaultAccount: acc('131'),
      })
      .sync();
    await recordCooperativeMember(fyo, {
      action: 'admit',
      party,
      date: '2026-01-01',
      kind: 'official',
      ...owner,
    } as Any);
  };
  /** A return of all of it, on the day given. */
  const takeBack = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    name: string,
    date: string
  ) => {
    const back = (await (
      (await fyo.doc.getDoc(schemaName, name)) as Any
    ).getReturnDoc()) as Any;
    await back.set('returnReason', 'Trả hàng (synthetic)');
    await back.set('date', parseCalendarDate(date));
    await back.sync();
    return post(schemaName, String(back.name));
  };
  const fund = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
    })) as Any[]
  ).find((a) => String(a.name).includes('Quỹ chung không chia'))?.name;
  return {
    fyo,
    acc,
    invoice,
    post,
    journal,
    throughStock,
    say,
    refusal,
    agree,
    state,
    lineOf,
    mark,
    split,
    read,
    use,
    admit,
    takeBack,
    write,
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

test('a line said to be for members still needs the agreement on its day', async (t) => {
  const b = await books(false);
  const sale = (date: string, amount: number) =>
    b.invoice('SalesInvoice', MEMBER, INPUTS, amount, {
      purpose: 'member-goods',
      date,
    });
  await sale('2026-03-10', 10);
  await sale('2026-05-10', 100);
  t.deepEqual(
    await b.split(),
    ['agreement 10', 'agreement 100'],
    'none recorded: not known, whatever the line says'
  );
  await b.agree('2026-04-01');
  t.deepEqual(await b.split(), [100, 10, 0], 'the one before it: others');
  t.deepEqual(await b.use(), { [MEMBER]: 100 });
  t.end();
});

test('every line of a sale is in the member’s use, by its own share', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  const made = await b.write('create_draft_sales_invoice', {
    party: MEMBER,
    date: '2026-05-10',
    items: [
      { item: INPUTS, quantity: 1, rate: String(30 * M), tax: null },
      { item: OTHER, quantity: 1, rate: String(20 * M), tax: null },
    ],
  });
  const name = await b.post('SalesInvoice', String(made.name));
  t.deepEqual(await b.use(), { [MEMBER]: 50 }, 'both lines');
  await b.mark('SalesInvoice', name, 0, 'others');
  t.deepEqual(await b.use(), { [MEMBER]: 20 }, 'only the second is left');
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
  for (const number of ['711', '811', '632'])
    t.equal(
      await b.refusal({
        cooperativeYear: {
          fiscalYear: '2026',
          kind: 'cost-list',
          items: [{ account: b.acc(number), side: 'shared' }],
        },
      }),
      'NOT_SHARED',
      `${number} can’t be shared`
    );
  t.deepEqual(await b.split(), [20, 50, 10], 'a refusal saves nothing');
  await b.say({
    withdrawCooperativeYear: { fiscalYear: '2026', kind: 'cost-list' },
  });
  t.deepEqual(await b.split(), ['confirm 10'], 'withdrawn: asked again');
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
  };
  await b.state('management-basis', { basis });
  t.deepEqual(await b.split(), [17, 43, 0], '3 and 7');
  await b.journal(b.acc('6422'), b.acc('1121'), 5);
  t.deepEqual(await b.split(), ['basis-moved -15'], 'more costs since');
  await b.state('management-basis', { basis });
  t.deepEqual(await b.split(), [15.5, 39.5, 0], 'stated again on them');
  t.end();
});

test('income tax in the parts the owner states: they must add up to it', async (t) => {
  const b = await example();
  await b.journal(b.acc('821'), b.acc('1121'), 10);
  t.deepEqual(await b.split(), ['tax -10']);
  const parts = (members: number, others: number) => ({
    fiscalYear: '2026',
    kind: 'tax' as const,
    tax: {
      members: String(members * M),
      others: String(others * M),
      fund: '0',
    },
  });
  t.equal(
    await b.refusal({ cooperativeYear: parts(4, 7) }),
    'TAX_PARTS_DIFFER',
    '11, not 10'
  );
  await b.say({ cooperativeYear: parts(4, 6) });
  t.deepEqual(await b.split(), [16, 44, 0]);
  await b.say({ cooperativeYear: parts(12, -2) });
  t.deepEqual(await b.split(), [8, 52, 0], 'a part below zero');
  await b.journal(b.acc('821'), b.acc('1121'), 1);
  t.deepEqual(await b.split(), ['tax-moved -11'], 'more tax since');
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
  await b.state('not-separable');
  t.deepEqual(await b.split(), [0, 30, 0], 'all of it from others');
  t.end();
});

test('whose sales can be for members, and what the owner can’t say', async (t) => {
  const b = await example();
  const toBuyer = await b.invoice('SalesInvoice', BUYER, OTHER, 10);
  const own = await b.invoice('SalesInvoice', BUYER, OTHER, 1, {
    purpose: 'member-goods',
  });
  t.deepEqual(await b.split(), [20, 61, 0], 'its own field alone: others');
  const buyers = await b.lineOf('SalesInvoice', toBuyer, 0);
  const ask = (more: Record<string, string>) =>
    b.refusal({ cooperativePurposes: [{ ...buyers, ...more } as Any] });
  t.equal(await ask({ purpose: 'member-goods' }), 'PURPOSE_NOT_MEMBER');
  t.equal(
    await ask({ purpose: 'member-goods', household: SUPPLIER }),
    'PURPOSE_NOT_MEMBER',
    'nor the household of someone who isn’t a member'
  );
  await b.mark('SalesInvoice', toBuyer, 0, 'member-goods', MEMBER);
  t.deepEqual(await b.split(), [30, 51, 0], 'a member’s household');
  await b.mark('SalesInvoice', toBuyer, 0, 'member-brokering');
  t.deepEqual(await b.split(), [30, 51, 0], 'a brokering fee, from anyone');
  await b.say({ withdrawCooperativePurpose: buyers });
  t.deepEqual(
    await b.split(),
    [20, 61, 0],
    'withdrawn: the default, not the mark before it'
  );
  t.equal(
    await b.refusal({ withdrawCooperativePurpose: buyers }),
    'NOT_FOUND',
    'only once'
  );
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        { ...(await b.lineOf('SalesInvoice', own, 0)), purpose: 'others' },
        { ...buyers, line: 'no-such-line', purpose: 'others' },
      ],
    }),
    'NOT_FOUND'
  );
  t.equal(
    (await b.fyo.db.getAllRaw('CooperativeMark', {})).length,
    2,
    'all of a request or none: the first line isn’t marked either'
  );
  t.equal(
    await b.refusal({
      memberAgreement: { party: MEMBER, began: '2026-06-01' },
    }),
    'AGREEMENT_OVERLAPS'
  );
  t.equal(
    await b.refusal({ memberAgreement: { party: BUYER, began: '2026-01-01' } }),
    'AGREEMENT_NOT_MEMBER'
  );
  t.end();
});

test('a return: its original is marked, never the return', async (t) => {
  const b = await example();
  const sold = await b.invoice('SalesInvoice', BUYER, OTHER, 10);
  const sale = (await b.fyo.doc.getDoc('SalesInvoice', sold)) as Any;
  const back = await sale.getReturnDoc();
  await back.set('returnReason', 'Trả hàng (synthetic)');
  await back.set('date', parseCalendarDate('2026-05-20'));
  await back.sync();
  await b.post('SalesInvoice', String(back.name));
  t.deepEqual(await b.split(), [20, 50, 0], 'sold and taken back');
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        {
          ...(await b.lineOf('SalesInvoice', String(back.name), 0)),
          purpose: 'others',
        },
      ],
    }),
    'PURPOSE_ON_RETURN'
  );
  await b.mark('SalesInvoice', sold, 0, 'fund');
  t.deepEqual(await b.split(), [20, 50, 0], 'both on the original’s side');
  t.end();
});

test('use by purchases: only bills under the member’s written agreement', async (t) => {
  const b = await books(false, 'purchases');
  await b.admit(SECOND);
  await b.invoice('SalesInvoice', BUYER, OTHER, 500);
  const bill = (party: string, amount: number, date: string) =>
    b.invoice('PurchaseInvoice', party, OTHER, amount, {
      purpose: 'others',
      date,
    });
  const before = await bill(MEMBER, 40, '2026-03-10');
  const after = await bill(MEMBER, 60, '2026-05-10');
  await b.agree('2026-04-01');
  // Bought from members to resell: on the others' side, and still use.
  t.deepEqual(await b.split(), [0, 400, 0], 'the resale is with others');
  t.deepEqual(await b.use(), { [MEMBER]: 60 }, 'the bill after it began');
  const d = await incomeDistribution(b.fyo, '2026');
  t.deepEqual(
    d.outsideAgreement.map((n) => [
      n.party,
      n.invoices.map((i) => [i.name, Number(i.amount) / M]),
      n.agreements,
    ]),
    [[MEMBER, [[before, 40]], [{ began: '2026-04-01', ended: '' }]]],
    'the one before it is named, with the agreement’s days'
  );
  t.ok(d.fallbacks.some((f) => f.code === 'OUTSIDE_AGREEMENT'));
  t.deepEqual(d.notCounted, [], 'not as someone who wasn’t a member');

  await b.takeBack('PurchaseInvoice', before, '2026-06-01');
  t.deepEqual(
    await b.use(),
    { [MEMBER]: 60 },
    'a return follows its original: neither counts, whatever its own day'
  );
  await bill(MEMBER, 10, '2026-05-11');
  await b.takeBack('PurchaseInvoice', after, '2026-06-01');
  t.deepEqual(await b.use(), { [MEMBER]: 10 }, 'and here both do');

  await bill(SECOND, 30, '2026-05-12');
  t.deepEqual(
    await b.use(),
    ['DISTRIBUTION_NOT_KNOWN', `agreement ${SECOND} -30`],
    'no agreement recorded: not known, never left out quietly'
  );
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  t.deepEqual(await b.use(), { [MEMBER]: 10, [SECOND]: 30 });
  t.end();
});

test('use by sales waits for an agreement even when the year can’t be separated', async (t) => {
  const b = await books(false);
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.state('not-separable');
  t.deepEqual(await b.split(), [0, 100, 0], 'the split doesn’t need it');
  t.deepEqual(
    await b.use(),
    ['DISTRIBUTION_NOT_KNOWN', `agreement ${MEMBER} 100`],
    'sharing it out by use does'
  );
  await b.agree('2026-01-01');
  t.deepEqual(await b.use(), { [MEMBER]: 100 });
  t.end();
});

test('a sale to a member’s household: the member is named, and it is their use', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-05-10', '2026-05-10');
  const sold = await b.invoice('SalesInvoice', BUYER, INPUTS, 100);
  const early = await b.invoice('SalesInvoice', BUYER, INPUTS, 10, {
    date: '2026-04-10',
  });
  const own = await b.invoice('SalesInvoice', MEMBER, INPUTS, 7);
  const line = await b.lineOf('SalesInvoice', sold, 0);
  const ask = async (
    at: Awaited<ReturnType<typeof b.lineOf>>,
    purpose: string,
    household?: string
  ) =>
    b.refusal({
      cooperativePurposes: [
        { ...at, purpose, ...(household ? { household } : {}) } as Any,
      ],
    });
  for (const [purpose, household, what] of [
    ['member-goods', undefined, 'goods: no member named'],
    ['member-services', undefined, 'services: no member named'],
    ['member-goods', 'Không có (synthetic)', 'nobody of that name'],
    ['member-loan', undefined, 'loans are to official members only'],
  ] as const)
    t.equal(await ask(line, purpose, household), 'PURPOSE_NOT_MEMBER', what);
  for (const purpose of ['others', 'fund', 'member-loan', 'member-brokering'])
    t.ok(
      await ask(line, purpose, MEMBER),
      `${purpose}: a member who isn’t needed is refused`
    );
  t.ok(
    await ask(await b.lineOf('SalesInvoice', own, 0), 'member-goods', MEMBER),
    'the customer is a member: nobody else is named'
  );
  t.equal((await b.fyo.db.getAllRaw('CooperativeMark', {})).length, 0);

  await b.mark('SalesInvoice', sold, 0, 'member-goods', MEMBER);
  await b.mark('SalesInvoice', early, 0, 'member-goods', MEMBER);
  t.deepEqual(await b.split(), [107, 10, 0], 'before the agreement: others');
  t.deepEqual(await b.use(), { [MEMBER]: 107 }, 'in the named member’s use');

  await b.mark('SalesInvoice', sold, 0, 'member-goods', SECOND);
  t.deepEqual(
    await b.use(),
    ['DISTRIBUTION_NOT_KNOWN', `agreement ${SECOND} 100`],
    'another member named is another mark: that one has no agreement'
  );
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  t.deepEqual(await b.use(), { [MEMBER]: 7, [SECOND]: 100 });

  await b.takeBack('SalesInvoice', sold, '2026-07-01');
  t.deepEqual(await b.split(), [7, 10, 0], 'its return: the same side');
  t.deepEqual(await b.use(), { [MEMBER]: 7 }, 'and the same member');

  // Named while a member; the owner then records that they had left before.
  const late = await b.invoice('SalesInvoice', BUYER, INPUTS, 3, {
    date: '2026-06-20',
  });
  await b.mark('SalesInvoice', late, 0, 'member-goods', SECOND);
  t.deepEqual(await b.split(), [10, 10, 0]);
  await recordCooperativeMember(b.fyo, {
    action: 'leave',
    party: SECOND,
    date: '2026-05-31',
    approverKind: 'human',
    ...SAID,
  } as Any);
  t.deepEqual(
    await b.split(),
    [7, 13, 0],
    'the member named had left by the sale’s day: others'
  );
  t.deepEqual(await b.use(), { [MEMBER]: 7 });

  // Neither moves to others quietly: each is named by the member, not BUYER.
  const d = await incomeDistribution(b.fyo, '2026');
  const named = (of: { party: string; invoices: Any[] }[]) =>
    of.map((n) => [
      n.party,
      n.invoices.map((i) => [i.name, Number(i.amount) / M]),
    ]);
  t.deepEqual(named(d.notCounted), [[SECOND, [[late, 3]]]], 'who had left');
  t.deepEqual(d.notCounted[0].membership, [
    { kind: 'official', from: '2026-01-01' },
    { kind: 'left', from: '2026-05-31' },
  ]);
  t.deepEqual(
    named(d.outsideAgreement),
    [[MEMBER, [[early, 10]]]],
    'and whose agreement doesn’t cover the day'
  );
  t.deepEqual(
    d.fallbacks.map((f) => [f.code, Number(f.amount ?? 0) / M]),
    [
      ['NOT_MEMBER_THAT_DAY', 3],
      ['OUTSIDE_AGREEMENT', 10],
      // These books hold no members' capital.
      ['NO_CAPITAL', 0],
    ]
  );
  t.end();
});

test('an invoice whose customer had left, said to be for a member’s household: named no more', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  // The only sale to MEMBER is to a household, so no invoice is marked so.
  const other = await b.invoice('SalesInvoice', BUYER, INPUTS, 5);
  await b.mark('SalesInvoice', other, 0, 'member-goods', MEMBER);
  const sold = await b.invoice('SalesInvoice', SECOND, INPUTS, 100);
  await recordCooperativeMember(b.fyo, {
    action: 'leave',
    party: SECOND,
    date: '2026-04-30',
    approverKind: 'human',
    ...SAID,
  } as Any);
  const read = async () => {
    const d = await incomeDistribution(b.fyo, '2026');
    return [d.notCounted.map((n) => n.party), d.fallbacks.map((f) => f.code)];
  };
  t.deepEqual(await read(), [[SECOND], ['NOT_MEMBER_THAT_DAY', 'NO_CAPITAL']]);
  await b.mark('SalesInvoice', sold, 0, 'member-goods', MEMBER);
  t.deepEqual(await b.split(), [105, 0, 0]);
  t.deepEqual(
    await read(),
    [[], ['NO_CAPITAL']],
    'with members now: nothing says it isn’t, nor that no sale is'
  );
  t.end();
});

test('a resale of produce or a fee is in no member’s use', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 10);
  const resale = await b.invoice('SalesInvoice', BUYER, OTHER, 100);
  const fee = await b.invoice('SalesInvoice', BUYER, OTHER, 5);
  await b.mark('SalesInvoice', resale, 0, 'member-produce');
  await b.mark('SalesInvoice', fee, 0, 'member-brokering');
  t.deepEqual(await b.split(), [115, 0, 0]);
  t.deepEqual(await b.use(), { [MEMBER]: 10 });
  t.end();
});

test('an order shipped and billed in parts: each unit’s cost is on the side of the line that bills it', async (t) => {
  const b = await books(true);
  await b.agree('2026-01-01');
  const location = b.fyo.singles.InventorySettings!.defaultLocation;
  const got = await b.write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2026-05-01',
    items: [{ item: INPUTS, quantity: 10, rate: String(8 * M), location }],
  });
  await b.post('PurchaseReceipt', got.name);
  const order = await b.write('create_draft_sales_order', {
    party: MEMBER,
    date: '2026-05-02',
    items: [{ item: INPUTS, quantity: 10, rate: String(10 * M), tax: null }],
  });
  await b.write('confirm_order', { order: order.name });
  const { orderItem } = order.progress.lines[0];
  const from = (tool: string, date: string, quantity: number, more = {}) =>
    b.write(tool, {
      order: order.name,
      date,
      lines: [{ orderItem, quantity }],
      ...more,
    });
  const ship = async (date: string, quantity: number) => {
    const s = await from('draft_shipment_from_order', date, quantity, {
      location,
    });
    await b.post('Shipment', s.draft.name);
  };
  const bill = async (date: string, quantity: number) => {
    const i = await from('draft_invoice_from_order', date, quantity);
    return b.post('SalesInvoice', String(i.draft.name));
  };
  await ship('2026-05-10', 6);
  await ship('2026-05-20', 4);
  const first = await bill('2026-05-25', 5);
  t.deepEqual(
    await b.split(),
    ['sale -32', 'sale -8'],
    'shipped and not billed: 1 of the first six and the last four'
  );
  await b.mark('SalesInvoice', first, 0, 'others');
  await bill('2026-05-26', 5);
  t.deepEqual(
    await b.split(),
    [10, 10, 0],
    'five units each: 50 less 40, across both shipments'
  );
  t.end();
});

test('goods that come back: their cost goes where the sale it undoes went', async (t) => {
  const b = await books(true);
  await b.agree('2026-01-01');
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  const sold = await b.throughStock('sell', MEMBER, INPUTS, 100);
  await b.mark('SalesInvoice', sold, 0, 'others');
  t.deepEqual(await b.split(), [0, 20, 0], 'marked: sale and cost together');
  const note = await b.takeBack('SalesInvoice', sold, '2026-06-10');
  t.deepEqual(
    await b.split(),
    [0, -80, 0],
    'credited, and the goods are still out'
  );
  const back = await b.write('draft_stock_return_for_note', {
    invoiceType: 'SalesInvoice',
    note,
  });
  await b.post('Shipment', back.drafts[0].name);
  t.deepEqual(await b.split(), [0, 0, 0], 'and back in stock');
  t.end();
});

/** Two members with agreements, and discounts on; `off` posts a discount. */
async function discounting(useMeasure: 'sales' | 'purchases' = 'sales') {
  const b = await books(false, useMeasure);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  await b.fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: b.acc('811'),
  });
  const off = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    party: string,
    lines: {
      item: string;
      amount: number;
      percent?: number;
      purpose?: string;
      tax?: string;
    }[],
    more: { amount?: number; percent?: number; afterTax?: boolean } = {}
  ) => {
    const doc = b.fyo.doc.getNewDoc(schemaName, {
      party,
      account: b.acc(schemaName === 'SalesInvoice' ? '131' : '331'),
      date: parseCalendarDate('2026-05-10'),
      discountAfterTax: !!more.afterTax,
      items: lines.map((l) => ({
        item: l.item,
        rate: b.fyo.pesa(l.amount * M),
        quantity: 1,
        ...(l.tax ? { tax: l.tax } : {}),
        ...(l.percent ? { itemDiscountPercent: l.percent } : {}),
        ...(l.purpose ? { [LINE_PURPOSE]: l.purpose } : {}),
      })),
    } as DocValueMap);
    await doc.runFormulas();
    if (more.amount) {
      await doc.set('setDiscountAmount', true);
      await doc.set('discountAmount', b.fyo.pesa(more.amount * M));
    }
    if (more.percent) await doc.set('discountPercent', more.percent);
    await doc.sync();
    return b.post(schemaName, String(doc.name));
  };
  return { ...b, off };
}

test('a member’s use is what they were charged, after discounts', async (t) => {
  for (const [what, line, whole] of [
    ['off the invoice', {}, { amount: 10 }],
    ['off the line', { percent: 10 }, {}],
    ['off the invoice, in percent', {}, { percent: 10 }],
    ['off the invoice, after tax', {}, { amount: 10, afterTax: true }],
  ] as const) {
    const b = await discounting();
    const of = { item: INPUTS, amount: 100, ...line };
    const sold = await b.off('SalesInvoice', MEMBER, [of], whole);
    await b.off('SalesInvoice', SECOND, [{ item: INPUTS, amount: 90 }]);
    t.deepEqual(await b.split(), [180, 0, 0], `sales: ${what}`);
    t.deepEqual(await b.use(), { [MEMBER]: 90, [SECOND]: 90 }, what);
    if (whole.afterTax) continue;
    await b.takeBack('SalesInvoice', sold, '2026-06-10');
    t.deepEqual(await b.split(), [90, 0, 0], 'all of it back');
    t.deepEqual(await b.use(), { [SECOND]: 90 }, 'no use is left of it');
  }
  for (const [what, line, whole] of [
    ['off the invoice', {}, { amount: 10 }],
    ['off the line', { percent: 10 }, {}],
  ] as const) {
    const b = await discounting('purchases');
    await b.invoice('SalesInvoice', BUYER, OTHER, 500);
    const purpose = 'others';
    const of = { item: OTHER, amount: 100, purpose, ...line };
    await b.off('PurchaseInvoice', MEMBER, [of], whole);
    await b.off('PurchaseInvoice', SECOND, [
      { item: OTHER, amount: 90, purpose },
    ]);
    t.deepEqual(await b.split(), [0, 320, 0], `purchases: ${what}`);
    t.deepEqual(await b.use(), { [MEMBER]: 90, [SECOND]: 90 }, what);
  }
  t.end();
});

test('a discount on one line comes off that line’s side only', async (t) => {
  const mixed = [
    { item: INPUTS, amount: 100 },
    { item: OTHER, amount: 300, percent: 50, purpose: 'others' },
  ];
  const b = await discounting();
  const sold = await b.off('SalesInvoice', MEMBER, mixed);
  t.deepEqual(await b.split(), [100, 150, 0]);
  t.deepEqual(await b.use(), { [MEMBER]: 100 });
  await b.takeBack('SalesInvoice', sold, '2026-06-10');
  t.deepEqual(await b.split(), [0, 0, 0], 'and back');

  const both = await discounting();
  const twice = await both.off('SalesInvoice', MEMBER, mixed, { amount: 25 });
  t.deepEqual(await both.split(), [90, 135, 0], '25 more, over 100 and 150');
  t.deepEqual(await both.use(), { [MEMBER]: 90 });
  await both.takeBack('SalesInvoice', twice, '2026-06-10');
  t.deepEqual(await both.split(), [0, 0, 0], 'both discounts, and back');

  const after = await discounting();
  await after.off('SalesInvoice', MEMBER, mixed, { afterTax: true });
  t.deepEqual(
    await after.split(),
    [100, 150, 0],
    'after tax it posts to 811, and still comes off the line it was on'
  );
  const own = await discounting();
  await own.off(
    'SalesInvoice',
    MEMBER,
    [
      { item: INPUTS, amount: 100, percent: 50 },
      { item: OTHER, amount: 300, purpose: 'others' },
    ],
    { afterTax: true }
  );
  t.deepEqual(await own.split(), [50, 300, 0], 'the member’s line, too');
  t.end();
});

test('an invoice from before its discount was shared over the lines (issue 122) counts the same', async (t) => {
  const b = await discounting();
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const now = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.submitted && !this._submitting ? await now.call(this) : 'old';
  };
  let name = '';
  try {
    name = await b.off(
      'SalesInvoice',
      MEMBER,
      [
        { item: INPUTS, amount: 100, tax: 'VAT-10-OUT' },
        { item: OTHER, amount: 300, tax: 'VAT-10-OUT', purpose: 'others' },
      ],
      { amount: 40 }
    );
  } finally {
    proto.taxBaseWay = now;
    clearPostedReadingCaches();
  }
  const sold = (await b.fyo.doc.getDoc('SalesInvoice', name, {
    skipDocumentCache: true,
  })) as Invoice;
  t.equal(await sold.taxBaseWay(), 'old', 'it reads as it posted');
  t.deepEqual(await b.split(), [90, 270, 0], 'the discount’s own row, too');
  t.deepEqual(await b.use(), { [MEMBER]: 90 });
  t.end();
});

test('a charter that counts one item group counts its lines after discounts', async (t) => {
  for (const measure of ['sales', 'purchases'] as const) {
    const b = await discounting(measure);
    const group = 'Vật tư (synthetic)';
    await b.fyo.doc.getNewDoc('ItemGroup', { name: group }).sync();
    await (
      await b.fyo.doc.getDoc('Item', INPUTS)
    ).setAndSync({ itemGroup: group });
    await setCooperativeCharter(b.fyo, {
      date: '2026-01-02',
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
      useMeasure: measure,
      useMeasureItemGroup: group,
      approverKind: 'human',
      ...SAID,
    } as Any);
    const buys = measure === 'purchases';
    if (buys) await b.invoice('SalesInvoice', BUYER, OTHER, 500);
    const purpose = buys ? { purpose: 'others' } : {};
    await b.off(
      buys ? 'PurchaseInvoice' : 'SalesInvoice',
      MEMBER,
      [
        { item: INPUTS, amount: 100, ...purpose },
        { item: OTHER, amount: 300, ...purpose },
      ],
      { amount: 40 }
    );
    t.deepEqual(await b.use(), { [MEMBER]: 90 }, `${measure}: 100 less 10`);
  }
  t.end();
});

test('a discount off the whole invoice is shared by its lines', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  await b.fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: b.acc('5111'),
  });
  const made = await b.write('create_draft_sales_invoice', {
    party: MEMBER,
    date: '2026-05-10',
    items: [
      { item: INPUTS, quantity: 1, rate: String(100 * M), tax: null },
      {
        item: OTHER,
        quantity: 1,
        rate: String(300 * M),
        tax: null,
        cooperativePurpose: 'others',
      },
    ],
    discountAmount: String(40 * M),
  });
  await b.post('SalesInvoice', String(made.name));
  t.deepEqual(await b.split(), [90, 270, 0], '10 and 30 off');
  t.deepEqual(await b.use(), { [MEMBER]: 90 }, 'and the use is after it');
  t.end();
});

test('an indivisible asset sold: a gain is the fund’s, a loss waits, depreciation still due is a cost of its own', async (t) => {
  for (const [proceeds, want] of [
    // 120 over 60 months from January: 2 a month, sold on the last of March.
    [150, ['basis -6']],
    [100, ['basis -6', 'loss -14']],
  ] as const) {
    const b = await books(false);
    await b.write('create_fixed_asset', {
      code: 'TS-1',
      name: 'Nhà kho (synthetic)',
      inServiceDate: '2026-01-01',
      cost: String(120 * M),
      usefulLifeMonths: 60,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
      indivisible: true,
      fundingSource: 'state-support',
    });
    const sold = await b.write('create_draft_asset_disposal', {
      asset: 'TS-1',
      date: '2026-03-31',
      proceeds: String(proceeds * M),
      proceedsAccount: '1121',
      gainAccount: '711',
      lossAccount: '811',
    });
    const name = sold.journalEntry?.name ?? sold.drafts?.[0]?.name ?? sold.name;
    await b.post('JournalEntry', String(name));
    t.deepEqual(await b.split(), want, `sold for ${proceeds}`);
    await b.state('management-basis', {
      basis: { numerator: '0', denominator: '1', words: 'thử (synthetic)' },
    });
    t.deepEqual(
      await b.split(),
      proceeds === 150 ? [0, -6, 36] : ['loss -14'],
      'the basis stated: a gain of 36 to the fund, whole'
    );
  }
  t.end();
});

test('a return can’t be marked With members by hand when its sale wasn’t', async (t) => {
  const b = await books(false);
  const sold = await b.invoice('SalesInvoice', BUYER, OTHER, 10);
  const sale = (await b.fyo.doc.getDoc('SalesInvoice', sold)) as Any;
  const back = await sale.getReturnDoc();
  await back.set('returnReason', 'Trả hàng (synthetic)');
  await back.sync();
  t.equal(back.memberTransaction, 'external');
  await back.set('memberTransaction', 'internal');
  const code = await back.sync().then(
    () => 'saved',
    (e: Any) => String(e.code ?? e.more?.code)
  );
  t.equal(code, 'MEMBER_TRANSACTION_NOT_MEMBER');
  t.end();
});

test('a duplicated draft keeps what each line is for, to be seen and signed again', async (t) => {
  const b = await books(false);
  const bill = await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80, {
    purpose: 'member-goods',
  });
  const copy = (
    await b.fyo.doc.getDoc('PurchaseInvoice', bill)
  ).duplicate() as Any;
  t.equal(copy.items[0].get(LINE_PURPOSE), 'member-goods');
  t.notOk(copy.submitted, 'a draft: nothing is posted by it');
  t.end();
});

test('an account on the owner’s list of costs isn’t renamed under it', async (t) => {
  const b = await books(false);
  const made = await b.write('create_account', {
    name: '627 - Chi phí thử (synthetic)',
    parentAccount: String(
      await b.fyo.getValue('Account', b.acc('811'), 'parentAccount')
    ),
    accountNumber: '627',
    isGroup: false,
  });
  const account = String(made.account.name);
  await b.state('cost-list', { items: [{ account, side: 'others' }] });
  const rename = () =>
    b.write('rename_account', {
      account,
      newName: '627 - Chi phí khác (synthetic)',
    });
  const refused = await rename().then(
    () => null,
    (e: Any) => e
  );
  t.equal(refused?.details?.accountCode, 'ACCOUNT_IN_USE');
  t.ok(/list of costs/.test(refused?.message), refused?.message);
  await b.say({
    withdrawCooperativeYear: { fiscalYear: '2026', kind: 'cost-list' },
  });
  t.ok((await rename()).changed, 'withdrawn: it can be');
  t.end();
});

test('an answer that would change nothing is refused, and says what decides it', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  const got = await b.journal(b.acc('1121'), b.acc('515'), 3);
  const list = (account: string) =>
    b
      .state('cost-list', { items: [{ account, side: 'others' }] })
      .then(() => ['saved', ''])
      .catch((e: Any) => [e.details?.reason, e.message]);
  for (const [number, says] of [
    ['515', /what each of its lines was for/],
    ['632', /what each of its lines was for/],
    ['5111', /what each of its lines was for/],
    ['6422', /basis for management costs/],
    ['821', /parts of the year's income tax/],
  ] as const) {
    const [reason, message] = await list(b.acc(number));
    t.equal(reason, 'LIST_NOT_READ', number);
    t.ok(says.test(message), message);
  }
  const group = String(
    await b.fyo.getValue('Account', b.acc('811'), 'parentAccount')
  );
  t.equal((await list(group))[0], 'LIST_ACCOUNT_GROUP');
  t.equal((await list(b.acc('811')))[0], 'saved', 'one the list decides');
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        { ...(await b.lineOf('JournalEntry', got, 0)), purpose: 'fund' },
      ],
    }),
    'PURPOSE_NOT_SPLIT',
    'the bank’s line of the entry: nothing of it is split'
  );
  t.end();
});

test('interest said to be on the fund’s savings: not known until a line says which', async (t) => {
  const b = await example();
  await b.state('fund-interest', { answer: 'yes' });
  t.deepEqual(await b.split(), [20, 50, 0], 'no interest: nothing to ask');
  const got = await b.journal(b.acc('1121'), b.acc('515'), 10);
  await b.journal(b.acc('1121'), b.acc('515'), 4);
  t.deepEqual(await b.split(), ['interest 14']);
  await b.state('not-separable');
  t.deepEqual(await b.split(), ['interest 14'], 'what is the fund’s still is');
  await b.say({
    withdrawCooperativeYear: { fiscalYear: '2026', kind: 'not-separable' },
  });
  await b.mark('JournalEntry', got, 1, 'others');
  t.deepEqual(await b.split(), ['interest 14'], 'marked, but not the fund’s');
  await b.mark('JournalEntry', got, 1, 'fund');
  t.deepEqual(
    await b.split(),
    [20, 54, 10],
    'one line is: the rest is others’'
  );
  await b.say({
    withdrawCooperativePurpose: await b.lineOf('JournalEntry', got, 1),
  });
  await b.state('fund-interest', { answer: 'no' });
  t.deepEqual(await b.split(), [20, 64, 0]);
  t.end();
});

test('goods written off, or shipped on no invoice: the owner gives their cost a side', async (t) => {
  const b = await books(true);
  const location = b.fyo.singles.InventorySettings!.defaultLocation;
  await b.agree('2026-01-01');
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  await b.throughStock('buy', SUPPLIER, OTHER, 50);
  await b.throughStock('buy', SUPPLIER, OTHER, 50);
  await b.throughStock('sell', MEMBER, INPUTS, 100);
  const issue = b.fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialIssue',
    date: parseCalendarDate('2026-07-01'),
  } as DocValueMap);
  await issue.append('items', {
    item: OTHER,
    fromLocation: location,
    quantity: 1,
    rate: b.fyo.pesa(50 * M),
    account: b.acc('632'),
  } as Any);
  await issue.sync();
  const lost = await b.post('StockMovement', String(issue.name));
  const sent = await b.write('create_draft_shipment', {
    party: BUYER,
    date: '2026-08-01',
    items: [{ item: OTHER, quantity: 1, rate: '0', location }],
  });
  await b.post('Shipment', sent.name);
  t.deepEqual(await b.split(), ['mark -50', 'sale -50']);
  const { pending } = await b.read();
  t.deepEqual(
    pending.map((p) => [p.document, p.line]).sort(),
    [
      [lost, b.acc('632')],
      [sent.name, b.acc('632')],
    ].sort(),
    'each names what to mark: the account of the document'
  );
  await b.mark('StockMovement', lost, 0, 'others');
  t.deepEqual(await b.split(), ['sale -50']);
  await b.mark('Shipment', sent.name, 0, 'member-services');
  t.deepEqual(await b.split(), [-30, -50, 0]);
  // Back in stock: as the shipment it returns, which is what is marked.
  const back = (await (
    (await b.fyo.doc.getDoc('Shipment', sent.name)) as Any
  ).getReturnDoc()) as Any;
  await back.set('date', parseCalendarDate('2026-08-05'));
  await back.sync();
  await b.post('Shipment', String(back.name));
  t.deepEqual(await b.split(), [20, -50, 0]);
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        {
          ...(await b.lineOf('Shipment', String(back.name), 0)),
          purpose: 'others',
        },
      ],
    }),
    'PURPOSE_ON_RETURN'
  );
  await b.say({
    withdrawCooperativePurpose: await b.lineOf('StockMovement', lost, 0),
  });
  t.deepEqual(await b.split(), ['mark -50'], 'taken back: asked again');
  t.end();
});

test('a marked shipment billed later follows its sale, and one that is billed isn’t marked', async (t) => {
  const b = await books(true);
  const location = b.fyo.singles.InventorySettings!.defaultLocation;
  await b.agree('2026-01-01');
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  const sent = await b.write('create_draft_shipment', {
    party: MEMBER,
    date: '2026-05-10',
    items: [{ item: INPUTS, quantity: 1, rate: String(100 * M), location }],
  });
  await b.post('Shipment', sent.name);
  await b.mark('Shipment', sent.name, 0, 'others');
  t.deepEqual(await b.split(), [0, -80, 0]);
  const bill = await b.write('draft_invoice_from_shipment', {
    shipment: sent.name,
  });
  await b.post('SalesInvoice', String(bill.draft?.name ?? bill.name));
  t.deepEqual(await b.split(), [20, 0, 0], 'the sale says, not the mark');
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        { ...(await b.lineOf('Shipment', sent.name, 0)), purpose: 'fund' },
      ],
    }),
    'PURPOSE_FOLLOWS_SALE'
  );
  t.end();
});

test('in a year that can’t be separated, what may be the fund’s still waits', async (t) => {
  const b = await example();
  await b.state('not-separable');
  t.deepEqual(await b.split(), [0, 70, 0]);
  await b.journal(b.acc('1121'), b.acc('711'), 10);
  t.deepEqual(await b.split(), ['confirm 10'], 'a gift may be the fund’s');
  t.end();
});

test('income of the indivisible fund, and no such fund in the charter', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  const got = await b.journal(b.acc('1121'), b.acc('515'), 10);
  await b.mark('JournalEntry', got, 1, 'fund');
  t.deepEqual(await b.use(), { [MEMBER]: 100 });
  // The charter's own check asks for one, so only an odd file has none.
  const [row] = (await b.fyo.db.getAllRaw('CooperativeFund', {
    fields: ['name', 'parent'],
  })) as Any[];
  await b.fyo.db.update('CooperativeFund', {
    name: row.name,
    indivisible: false,
  });
  b.fyo.doc.removeFromCache('CooperativeCharter', String(row.parent));
  t.equal((await b.use())[0], 'DISTRIBUTION_NO_FUND');
  t.end();
});

test('the approver of a credit note reads the agreement on its sale’s day, as the split does', async (t) => {
  for (const [began, ended, split] of [
    ['2026-06-01', undefined, [0, 100, 0]],
    ['2026-05-01', '2026-05-31', [100, 0, 0]],
  ] as const) {
    const b = await books(false);
    await b.agree(began, ended);
    const sold = await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
    t.deepEqual(await b.split(), split);
    const back = (await (
      (await b.fyo.doc.getDoc('SalesInvoice', sold)) as Any
    ).getReturnDoc()) as Any;
    await back.set('returnReason', 'Trả hàng (synthetic)');
    await back.set('date', parseCalendarDate('2026-06-10'));
    await back.sync();
    t.deepEqual(
      await memberAgreementOf(back),
      {
        party: MEMBER,
        date: '2026-05-10',
        original: sold,
        agreement: ended ? { began, ended } : null,
      },
      `an agreement from ${began}`
    );
    await b.mark('SalesInvoice', sold, 0, 'others');
    t.equal(await memberAgreementOf(back), null, 'its sale is for others');
    await b.post('SalesInvoice', String(back.name));
    t.deepEqual(await b.split(), [0, 0, 0]);
  }
  t.end();
});

test('a sale marked With members whose lines are all for others: no agreement is named', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  const draft = async (...purposes: string[]) => {
    const doc = b.fyo.doc.getNewDoc('SalesInvoice', {
      party: MEMBER,
      account: b.acc('131'),
      date: parseCalendarDate('2026-05-10'),
      items: purposes.map((p) => ({
        item: INPUTS,
        rate: b.fyo.pesa(M),
        quantity: 1,
        ...(p ? { [LINE_PURPOSE]: p } : {}),
      })),
    } as DocValueMap);
    await doc.runFormulas();
    await doc.sync();
    t.equal(doc.get('memberTransaction'), 'internal');
    return !!(await memberAgreementOf(doc));
  };
  t.equal(await draft('others', 'fund'), false);
  t.equal(await draft('others', ''), true, 'a line with none: as the sale');
  t.equal(await draft('others', 'member-goods'), true);
  t.end();
});

test('a credit note for part of a sale: only the lines it takes back say whether it is for a member', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  const doc = b.fyo.doc.getNewDoc('SalesInvoice', {
    party: MEMBER,
    account: b.acc('131'),
    date: parseCalendarDate('2026-05-10'),
    items: [
      { item: INPUTS, rate: b.fyo.pesa(M), quantity: 1 },
      {
        item: OTHER,
        rate: b.fyo.pesa(M),
        quantity: 1,
        [LINE_PURPOSE]: 'others',
      },
    ],
  } as DocValueMap);
  await doc.runFormulas();
  await doc.sync();
  const sold = await b.post('SalesInvoice', String(doc.name));
  for (const [item, shown] of [
    [INPUTS, true],
    [OTHER, false],
  ] as const) {
    const back = (await (
      (await b.fyo.doc.getDoc('SalesInvoice', sold)) as Any
    ).getReturnDoc()) as Any;
    await back.remove('items', item === INPUTS ? 1 : 0);
    t.equal(back.items.length, 1);
    t.equal(!!(await memberAgreementOf(back)), shown, item);
  }
  t.end();
});

test('a stock document’s amounts on one account are one line, without what was taken back', async (t) => {
  const b = await books(true);
  const location = b.fyo.singles.InventorySettings!.defaultLocation;
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  await b.throughStock('buy', SUPPLIER, OTHER, 50);
  const issue = b.fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialIssue',
    date: parseCalendarDate('2026-07-01'),
  } as DocValueMap);
  // Each on a cost centre of its own, so the ledger keeps two rows on 632.
  for (const [item, rate, costCenter] of [
    [INPUTS, 80, 'Kho A (synthetic)'],
    [OTHER, 50, 'Kho B (synthetic)'],
  ] as const) {
    await b.fyo.doc.getNewDoc('CostCenter', { name: costCenter }).sync();
    await issue.append('items', {
      item,
      fromLocation: location,
      quantity: 1,
      rate: b.fyo.pesa(rate * M),
      account: b.acc('632'),
      costCenter,
    } as Any);
  }
  await issue.sync();
  const lost = await b.post('StockMovement', String(issue.name));
  const lines = async () =>
    (await postedLines(b.fyo, 'StockMovement', lost)).map((l) => [
      l.line,
      Number(l.amount) / M,
    ]);
  const rows = await b.fyo.db.getAllRaw('AccountingLedgerEntry', {
    filters: { referenceName: lost, account: b.acc('632') },
  });
  t.equal(rows.length, 2, 'two posted rows');
  t.deepEqual(await lines(), [[b.acc('632'), 130]]);
  await b.mark('StockMovement', lost, 0, 'others');
  t.deepEqual(await b.split(), [0, -130, 0]);
  const that = { schemaName: 'StockMovement', name: lost };
  const asked = await b.write('request_approval', {
    ...that,
    action: 'cancel',
  });
  await decideApproval(
    b.fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await b.write('cancel_document', that);
  t.deepEqual(await lines(), [], 'cancelled: its rows no longer count');
  const y = await b.read();
  t.deepEqual(
    y.marks.map((m) => m.why),
    ['line'],
    'and the year says its mark finds nothing'
  );
  t.end();
});

test('a shipment whose invoice leaves out an item, or whose goods have no value, can be marked', async (t) => {
  const b = await books(true);
  const location = b.fyo.singles.InventorySettings!.defaultLocation;
  await b.agree('2026-01-01');
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  await b.throughStock('buy', SUPPLIER, OTHER, 50);
  const sent = await b.write('create_draft_shipment', {
    party: MEMBER,
    date: '2026-05-10',
    items: [INPUTS, OTHER].map((item) => ({
      item,
      quantity: 1,
      rate: String(100 * M),
      location,
    })),
  });
  await b.post('Shipment', sent.name);
  const bill = await b.write('draft_invoice_from_shipment', {
    shipment: sent.name,
  });
  const invoice = (await b.fyo.doc.getDoc(
    'SalesInvoice',
    String(bill.draft?.name ?? bill.name)
  )) as Any;
  await invoice.remove('items', 1);
  await invoice.sync();
  await b.post('SalesInvoice', String(invoice.name));
  t.deepEqual(await b.split(), ['sale -50']);
  await b.mark('Shipment', sent.name, 0, 'others');
  t.deepEqual(await b.split(), [20, -50, 0], 'the item on no invoice only');

  for (const row of (await b.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: sent.name },
  })) as Any[])
    await b.fyo.db.update('StockLedgerEntry', { name: row.name, rate: '0' });
  t.deepEqual(
    await b.split(),
    [100, -130, 0],
    'no value to share the cost by: all of it goes where the mark says'
  );
  t.end();
});

/** An entry of 20 on 5111, with whom it names, and what the line is for. */
async function income(
  b: Awaited<ReturnType<typeof books>>,
  purpose: string,
  debits: [party: string, amount: number, account?: string][] = [['', 20]],
  date = '2026-06-10'
) {
  const total = debits.reduce((s, [, n]) => s + n, 0);
  const made = await b.write('create_draft_journal_entry', {
    date,
    lines: [
      ...debits.map(([party, n, account]) => ({
        account: b.acc(account ?? (party ? '131' : '1121')),
        debit: String(n * M),
        ...(party ? { party } : {}),
      })),
      {
        account: b.acc('5111'),
        credit: String(total * M),
        ...(purpose ? { cooperativePurpose: purpose } : {}),
      },
    ],
  });
  return String(made.name);
}

test('an entry’s income for members, naming nobody: it waits until the owner names the member', async (t) => {
  const b = await books(false);
  const name = await income(b, 'member-services');
  t.deepEqual(
    await memberAgreementOf(await b.fyo.doc.getDoc('JournalEntry', name)),
    { party: '', date: '2026-06-10', income: 'nobody', agreement: null }
  );
  await b.post('JournalEntry', name);
  t.deepEqual(await b.split(), ['nobody 20']);
  const line = await b.lineOf('JournalEntry', name, 1);
  const { pending } = await b.read();
  t.equal(pending[0].line, line.line, 'and says which line');
  const ask = (more: Any) =>
    b.refusal({
      cooperativePurposes: [{ ...line, purpose: 'member-services', ...more }],
    });
  t.equal(await ask({}), 'PURPOSE_NAMES_NOBODY');
  t.equal(await ask({ member: BUYER }), 'PURPOSE_NOT_MEMBER');
  t.equal(await ask({ household: BUYER }), 'PURPOSE_NOT_MEMBER');
  t.equal(
    await ask({ member: MEMBER, household: MEMBER }),
    'VALIDATION_ERROR',
    'the member, or a household: one of them'
  );
  t.equal(
    await ask({ household: MEMBER, purpose: 'member-loan' }),
    'VALIDATION_ERROR',
    'a loan is the member’s own'
  );
  t.equal(
    await ask({ member: MEMBER, purpose: 'others' }),
    'VALIDATION_ERROR',
    'with others names nobody'
  );
  t.equal(await ask({ member: MEMBER }), null);
  t.deepEqual(await b.split(), ['agreement 20'], 'named: an agreement next');
  t.equal((await b.read()).pending[0].party, MEMBER);
  t.deepEqual(
    await whom(b),
    [[MEMBER, '2026', '2026-06-10 2026-06-10', 20, [[name, '']]]],
    'the question names the entry’s day'
  );
  await b.agree('2026-06-01');
  t.deepEqual(await b.split(), [20, 0, 0]);
  const [first] = await marksInForce(b.fyo);
  t.deepEqual([first.member, first.ofHousehold], [MEMBER, false]);
  t.equal(await ask({ household: MEMBER }), null, 'the same, of a household');
  const [then] = await marksInForce(b.fyo);
  t.deepEqual([then.member, then.ofHousehold], [MEMBER, true]);
  t.deepEqual(await b.split(), [20, 0, 0], 'the same result');
  t.end();
});

test('an entry’s income for members goes by the only party it names, as an invoice does', async (t) => {
  for (const [began, ended, split, shown] of [
    ['2026-06-01', undefined, [20, 0, 0], { began: '2026-06-01', ended: null }],
    ['2026-07-01', undefined, [0, 20, 0], null],
  ] as const) {
    const b = await books(false);
    const name = await income(b, 'member-services', [[MEMBER, 20]]);
    const doc = await b.fyo.doc.getDoc('JournalEntry', name);
    const none = { party: MEMBER, date: '2026-06-10', income: 'party' };
    t.deepEqual(await memberAgreementOf(doc), { ...none, agreement: null });
    await b.agree(began, ended);
    t.deepEqual(await memberAgreementOf(doc), { ...none, agreement: shown });
    await b.post('JournalEntry', name);
    t.deepEqual(await b.split(), split, `an agreement from ${began}`);
    t.deepEqual(
      (await b.read()).entriesLeftOut.outside.map((e) => [e.party, e.name]),
      shown ? [] : [[MEMBER, name]]
    );
  }

  // Somebody who is no member: services count with others, a fee doesn't.
  const b = await books(false);
  await b.agree('2026-01-01');
  const refused = await income(b, 'member-services', [[BUYER, 20]]).then(
    () => null,
    (e: Any) => JSON.stringify(e.details ?? e.message)
  );
  t.ok(refused?.includes('PURPOSE_NOT_MEMBER'), 'the agent can’t draft it so');
  const produce = await income(b, 'member-produce', [[BUYER, 20]]).then(
    () => null,
    (e: Any) => JSON.stringify(e.details ?? e.message)
  );
  t.ok(
    produce?.includes('PURPOSE_NOT_MEMBER'),
    'nor produce resold: only the owner may say so'
  );
  const plain = await income(b, '', [[BUYER, 20]]);
  await b.post('JournalEntry', plain);
  t.equal(
    await b.refusal({
      cooperativePurposes: [
        {
          ...(await b.lineOf('JournalEntry', plain, 1)),
          purpose: 'member-services',
        },
      ],
    }),
    'PURPOSE_NOT_MEMBER'
  );
  await b.mark('JournalEntry', plain, 1, 'member-services', MEMBER);
  t.deepEqual(await b.split(), [20, 0, 0], 'for a member’s household');
  await b.mark('JournalEntry', plain, 1, 'member-produce');
  t.deepEqual(await b.split(), [20, 0, 0], 'produce resold, the owner says');
  await b.mark('JournalEntry', plain, 1, 'others');
  const fee = await income(b, 'member-brokering', [[BUYER, 20]]);
  t.equal(
    await memberAgreementOf(await b.fyo.doc.getDoc('JournalEntry', fee)),
    null,
    'a buyer needs no agreement'
  );
  await b.post('JournalEntry', fee);
  t.deepEqual(await b.split(), [20, 20, 0]);
  t.deepEqual((await b.read()).entriesNotInUse, [], 'nor is it a member’s');
  t.end();
});

test('interest on an internal loan, received at the bank: the owner names the member', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  const got = await b.journal(b.acc('1121'), b.acc('515'), 5);
  t.deepEqual(await b.split(), [0, 5, 0], 'marked by nobody: with others');
  await b.say({
    cooperativePurposes: [
      {
        ...(await b.lineOf('JournalEntry', got, 1)),
        purpose: 'member-loan',
        member: MEMBER,
      },
    ],
  });
  t.deepEqual(await b.split(), [5, 0, 0]);
  await b.state('fund-interest', { answer: 'yes' });
  t.deepEqual(await b.split(), ['interest 5'], 'nor is it the fund’s');
  t.end();
});

test('an entry’s income for members, with several parties', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  const both = await income(b, 'member-services', [
    [MEMBER, 15],
    [SECOND, 5],
  ]);
  await b.post('JournalEntry', both);
  t.deepEqual(await b.split(), ['agreement 20']);
  t.equal((await b.read()).pending[0].party, SECOND, 'whose is missing');
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  t.deepEqual(await b.split(), [20, 0, 0], 'both under an agreement');

  const mixed = await income(b, 'member-services', [
    [MEMBER, 15],
    [BUYER, 5],
  ]);
  t.deepEqual(
    await memberAgreementOf(await b.fyo.doc.getDoc('JournalEntry', mixed)),
    {
      party: `${MEMBER}, ${BUYER}`,
      date: '2026-06-10',
      income: 'several',
      agreement: null,
    }
  );
  await b.post('JournalEntry', mixed);
  t.deepEqual(await b.split(), ['several 20']);
  const line = await b.lineOf('JournalEntry', mixed, 2);
  t.equal(
    await b.refusal({
      cooperativePurposes: [{ ...line, purpose: 'member-services' }],
    }),
    'PURPOSE_SEVERAL_PARTIES'
  );
  for (const name of ['member', 'household'])
    t.equal(
      await b.refusal({
        cooperativePurposes: [
          { ...line, purpose: 'member-services', [name]: MEMBER },
        ],
      }),
      'PURPOSE_SEVERAL_PARTIES',
      `one ${name} can't be named for all of it`
    );
  t.deepEqual(await b.split(), ['several 20'], 'nothing saved');
  await b.mark('JournalEntry', mixed, 2, 'others');
  t.deepEqual(await b.split(), [20, 20, 0]);

  // One outside their agreement, one with none recorded: no agreement to
  // record puts both on one side.
  const c = await books(false);
  await c.admit(SECOND);
  await c.agree('2025-01-01', '2025-12-31');
  const apart = await income(c, 'member-services', [
    [MEMBER, 15],
    [SECOND, 5],
  ]);
  await c.post('JournalEntry', apart);
  t.deepEqual(await c.split(), ['several 20']);
  t.end();
});

test('a named member doesn’t replace the customer the entry names', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  const refused = async (entry: string, at: number, named: Any) =>
    b.refusal({
      cooperativePurposes: [
        {
          ...(await b.lineOf('JournalEntry', entry, at)),
          purpose: 'member-services',
          ...named,
        },
      ],
    });
  const sold = await income(b, '', [[BUYER, 50]]);
  await b.post('JournalEntry', sold);
  t.equal(await refused(sold, 1, { member: MEMBER }), 'PURPOSE_NOT_MEMBER');
  t.equal(
    await refused(sold, 1, { member: MEMBER, purpose: 'member-loan' }),
    'PURPOSE_NOT_MEMBER'
  );
  t.deepEqual(await marksInForce(b.fyo), [], 'nothing saved');

  const theirs = await income(b, '', [[SECOND, 50]]);
  await b.post('JournalEntry', theirs);
  for (const named of [
    { member: MEMBER },
    { household: MEMBER },
    { household: SECOND },
  ])
    t.equal(await refused(theirs, 1, named), 'PURPOSE_NAMES_ANOTHER');
  t.equal(await refused(theirs, 1, { member: SECOND }), null, 'that member');
  t.deepEqual(await b.split(), ['agreement 50'], 'by their own agreement');
  t.end();
});

test('who an entry’s income is with: customers and suppliers on its other side only', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  // An employee's advance took the money: nobody is named yet.
  const cash = await income(b, 'member-services', [[BUYER, 20, '141']]);
  t.equal(
    (await memberAgreementOf(await b.fyo.doc.getDoc('JournalEntry', cash)))
      ?.income,
    'nobody'
  );
  await b.post('JournalEntry', cash);
  t.deepEqual(await b.split(), ['nobody 20']);
  await b.say({
    cooperativePurposes: [
      {
        ...(await b.lineOf('JournalEntry', cash, 1)),
        purpose: 'member-services',
        member: MEMBER,
      },
    ],
  });
  t.deepEqual(await b.split(), [20, 0, 0], 'the owner names the member');

  // A fee set off against what the member is owed.
  const setOff = await income(b, 'member-services', [[MEMBER, 10, '331']]);
  await b.post('JournalEntry', setOff);
  t.deepEqual(await b.split(), [30, 0, 0], 'by the supplier it names');

  // Somebody else on the income's own side says nothing about it.
  const mixed = await b.write('create_draft_journal_entry', {
    date: '2026-06-10',
    lines: [
      { account: b.acc('131'), debit: String(25 * M), party: MEMBER },
      { account: b.acc('331'), credit: String(20 * M), party: BUYER },
      {
        account: b.acc('5111'),
        credit: String(5 * M),
        cooperativePurpose: 'member-services',
      },
    ],
  });
  await b.post('JournalEntry', String(mixed.name));
  t.deepEqual(await b.split(), [35, 0, 0]);

  // Income lowered: the credit side, here the member who is owed it back.
  const less = await b.write('create_draft_journal_entry', {
    date: '2026-06-10',
    lines: [
      {
        account: b.acc('5111'),
        debit: String(5 * M),
        cooperativePurpose: 'member-services',
      },
      { account: b.acc('131'), credit: String(5 * M), party: MEMBER },
    ],
  });
  await b.post('JournalEntry', String(less.name));
  t.deepEqual(await b.split(), [30, 0, 0]);
  t.end();
});

test('the agent is told when a draft’s income for members doesn’t say whose', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  const draft = async (lines: Any[]) =>
    ((
      await b.write('create_draft_journal_entry', { date: '2026-06-10', lines })
    ).warnings ?? []) as string[];
  const for20 = {
    account: b.acc('5111'),
    credit: String(20 * M),
    cooperativePurpose: 'member-services',
  };
  const on = (party: string, n: number) => ({
    account: b.acc(party ? '131' : '1121'),
    debit: String(n * M),
    ...(party ? { party } : {}),
  });
  t.ok(/names a customer/.test((await draft([on('', 20), for20]))[0]));
  t.ok(
    (await draft([on(MEMBER, 15), on(BUYER, 5), for20]))[0].includes(
      `${MEMBER}, ${BUYER}`
    )
  );
  t.deepEqual(await draft([on(MEMBER, 20), for20]), [], 'one member: nothing');
  t.end();
});

test('nothing in writing with a member for a year: with others, and no agreement anywhere', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  await b.invoice('SalesInvoice', SECOND, INPUTS, 10);
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  t.deepEqual(await b.split(), ['agreement 100'], 'nobody has said');
  const none = { noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } };
  t.equal(
    await b.refusal({
      noMemberAgreement: { party: BUYER, fiscalYear: '2026' },
    }),
    'AGREEMENT_NOT_MEMBER'
  );
  const { noMemberAgreement: said } = (await b.say(none)) as Any;
  t.deepEqual(await b.split(), [10, 100, 0]);
  t.deepEqual(await b.use(), { [SECOND]: 10 }, 'nor in their use');
  t.equal(
    ((await b.say(none)) as Any).noMemberAgreement.changed,
    false,
    'said twice: nothing changes'
  );
  const { written, nothing } = await agreementsInForce(b.fyo);
  t.deepEqual(
    written.map((a) => a.party),
    [SECOND]
  );
  t.deepEqual(
    nothing.map((a) => [a.party, a.began, a.ended]),
    [[MEMBER, '2026-01-01', '2026-12-31']],
    'that fiscal year, no more'
  );
  const d = await incomeDistribution(b.fyo, '2026');
  t.deepEqual(
    d.outsideAgreement.map((n) => [n.party, n.agreements, n.nothingIn]),
    [[MEMBER, [], ['2026']]],
    'named as what it is'
  );

  // The approver of the next sale sees that, not an agreement.
  const next = await income(b, 'member-services', [[MEMBER, 20]]);
  t.deepEqual(
    await memberAgreementOf(await b.fyo.doc.getDoc('JournalEntry', next)),
    {
      party: MEMBER,
      date: '2026-06-10',
      income: 'party',
      agreement: null,
      nothingIn: '2026',
    }
  );

  // An agreement for part of the year, or the same days, takes it back first.
  for (const ended of [undefined, '2026-12-31'])
    t.equal(
      await b.refusal({
        memberAgreement: { party: MEMBER, began: '2026-01-01', ended },
      }),
      'AGREEMENT_OVERLAPS'
    );
  await b.say({ withdrawMemberAgreement: { change: said.actionId } });
  t.deepEqual(await b.split(), ['agreement 100'], 'taken back: asked again');
  await b.agree('2026-01-01', '2026-12-31');
  t.deepEqual(await b.split(), [110, 0, 0]);
  t.equal(await b.refusal(none), 'AGREEMENT_OVERLAPS', 'nor the other way');
  t.end();
});

test('income lowered by an entry follows the same rule; a cost stays as marked', async (t) => {
  const b = await books(false);
  await b.agree('2026-01-01');
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  const less = await b.journal(b.acc('5111'), b.acc('1121'), 10);
  await b.say({
    cooperativePurposes: [
      {
        ...(await b.lineOf('JournalEntry', less, 0)),
        purpose: 'member-goods',
        member: MEMBER,
      },
    ],
  });
  t.deepEqual(await b.split(), [90, 0, 0]);
  const cost = await b.journal(b.acc('632'), b.acc('1121'), 30);
  await b.mark('JournalEntry', cost, 0, 'member-goods');
  t.deepEqual(await b.split(), [60, 0, 0], 'a cost names nobody');
  t.end();
});

test('income from a member by entry is named beside the distribution: it is in nobody’s use', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  await b.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  await b.invoice('SalesInvoice', SECOND, INPUTS, 100);
  const services = await income(b, 'member-services', [[MEMBER, 50]]);
  await b.post('JournalEntry', services);
  t.deepEqual(await b.split(), [150, 0, 0]);
  t.deepEqual(await b.use(), { [SECOND]: 100 });
  const d = await incomeDistribution(b.fyo, '2026');
  t.deepEqual(
    d.entriesNotInUse.map((n) => [
      n.party,
      n.invoices.map((i) => [i.name, i.date, Number(i.amount) / M]),
    ]),
    [[MEMBER, [[services, '2026-06-10', 50]]]]
  );
  t.ok(
    d.notes.some((n) => n.includes(services) && /not in their use/.test(n)),
    'and the agent is told'
  );
  await b.state('not-separable');
  t.deepEqual((await b.read()).entriesNotInUse, [], 'all counts with others');

  // Use by purchases: no sale is in it, by invoice either.
  const p = await books(false, 'purchases');
  await p.admit(SECOND);
  await p.agree('2026-01-01');
  await p.say({ memberAgreement: { party: SECOND, began: '2026-01-01' } });
  await p.invoice('SalesInvoice', SECOND, INPUTS, 100);
  await p.invoice('PurchaseInvoice', SECOND, OTHER, 10, {
    purpose: 'member-produce',
  });
  const more = await income(p, 'member-services', [[MEMBER, 50]]);
  await p.post('JournalEntry', more);
  t.deepEqual(await p.use(), { [SECOND]: 10 });
  t.deepEqual((await incomeDistribution(p.fyo, '2026')).entriesNotInUse, []);
  t.end();
});

/** The accountant's own entry for 2026, named by the owner. */
async function nameAccountants(
  b: Awaited<ReturnType<typeof books>>,
  fiscalYear = '2026'
) {
  const made = await b.write('create_draft_journal_entry', {
    date: `${Number(fiscalYear) + 1}-02-01`,
    lines: [
      { account: b.acc('4211'), debit: String(M) },
      { account: b.acc('3388'), credit: String(M) },
    ],
  });
  const entry = await b.post('JournalEntry', String(made.name));
  await twice.run(b.fyo, 'distributionEntry', () =>
    nameDistributionEntry(b.fyo, {
      fiscalYear,
      entry,
      ...SAID,
      approverKind: 'human',
    })
  );
  return entry;
}

/** What each answer of the request says, and the years it names. */
async function told(
  b: Awaited<ReturnType<typeof books>>,
  request: CooperativeSplitRequest
) {
  const [answer] = Object.values((await b.say(request)) ?? {});
  return {
    words: answer.words,
    changed: answer.changed,
    years: (answer.reaches ?? []).map((y) => [y.fiscalYear, y.state, y.entry]),
  };
}

test('an answer for a year with a distribution: a draft is named; once posted, the year’s own answers are refused', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  const sale = await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.agree('2026-01-01');
  const drafted = await b.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const entry = String(drafted.name ?? drafted.draft?.name);
  const line = await b.lineOf('SalesInvoice', sale, 0);
  const whole = { fiscalYear: '2026', kind: 'not-separable' as const };
  const forGoods = { cooperativePurposes: [{ ...line, purpose: 'others' }] };

  const all = async (state: string, own: boolean) => {
    const again = (await agreementsInForce(b.fyo)).written[0].change;
    const kinds: [string, CooperativeSplitRequest][] = [
      ...(own
        ? ([
            ['stated', { cooperativeYear: whole }],
            ['taken back', { withdrawCooperativeYear: whole }],
          ] as [string, CooperativeSplitRequest][])
        : []),
      ['marked', forGoods],
      ['mark taken back', { withdrawCooperativePurpose: line }],
      ['agreement taken back', { withdrawMemberAgreement: { change: again } }],
      ['nothing', { noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } }],
    ];
    for (const [what, request] of kinds) {
      const { words, years } = await told(b, request);
      t.deepEqual(years, [['2026', state, entry]], `${state}, ${what}`);
      t.ok(
        words.includes(
          state === 'draft'
            ? `If 2026's draft ${entry} no longer matches`
            : `already posted (${entry})`
        ),
        words
      );
      t.notOk(/cancel|take back that/i.test(words), 'never to cancel it');
    }
    const [none] = (await agreementsInForce(b.fyo)).nothing;
    await b.say({ withdrawMemberAgreement: { change: none.change } });
    const { years } = await told(b, {
      memberAgreement: { party: MEMBER, began: '2026-01-01' },
    });
    t.deepEqual(years, [['2026', state, entry]], `${state}, agreement`);
  };
  await all('draft', true);
  t.deepEqual(
    (await told(b, { memberAgreement: { party: SECOND, began: '2026-01-01' } }))
      .years,
    [],
    'a member with no business there: no year to name'
  );
  t.deepEqual(
    await told(b, { memberAgreement: { party: MEMBER, began: '2026-01-01' } }),
    {
      words: `Nothing changed: that agreement with ${MEMBER} is already recorded.`,
      changed: false,
      years: [],
    }
  );

  await b.post('JournalEntry', entry);
  for (const request of [
    { cooperativeYear: whole },
    { withdrawCooperativeYear: whole },
  ]) {
    const e = await b.say(request).then(
      () => null,
      (x: Any) => x
    );
    t.equal(e?.details?.reason, 'DISTRIBUTION_POSTED');
    t.ok(String(e?.message).includes(`already posted (${entry})`));
    t.notOk(/cancel|take back/i.test(String(e?.message)), String(e?.message));
  }
  await all('posted', false);
  t.equal(
    await b.refusal({
      cooperativeYear: { fiscalYear: '2027', kind: 'not-separable' },
    }),
    null,
    'another year is open'
  );
  t.end();
});

test('a year whose distribution the owner named: refused in its own words, and a later return still gets its side', async (t) => {
  const b = await books(false);
  const bill = await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80);
  const entry = await nameAccountants(b);
  for (const request of [
    { cooperativeYear: { fiscalYear: '2026', kind: 'not-separable' as const } },
    {
      withdrawCooperativeYear: {
        fiscalYear: '2026',
        kind: 'not-separable' as const,
      },
    },
  ]) {
    const e = await b.say(request).then(
      () => null,
      (x: Any) => x
    );
    t.equal(e?.details?.reason, 'DISTRIBUTION_NAMED');
    t.ok(String(e?.message).includes(`named ${entry} as 2026's distribution`));
    t.notOk(/cancel/i.test(String(e?.message)));
  }
  await b.takeBack('PurchaseInvoice', bill, '2027-02-10');
  const next = async () => {
    const y = await yearSides(
      b.fyo,
      { fiscalYear: '2027', fromDate: '2027-01-01', toDate: '2027-12-31' },
      (v) => BigInt(b.fyo.pesa(String(v ?? 0) || '0').round(0))
    );
    return y.sides ? Number(y.sides.members) / M : y.pending.map((p) => p.why);
  };
  t.deepEqual(await next(), ['mark'], '2027 waits for what 2026 bought');
  const { years } = await told(b, {
    cooperativePurposes: [
      {
        ...(await b.lineOf('PurchaseInvoice', bill, 0)),
        purpose: 'member-goods',
      },
    ],
  });
  t.deepEqual(years, [['2026', 'named', entry]]);
  t.equal(await next(), 80, 'marked: 2027 gets its split');
  t.end();
});

test('a mark on a sale reaches the year its goods were shipped in; an agreement, a member’s earlier business', async (t) => {
  const b = await books(true);
  await b.throughStock('buy', SUPPLIER, INPUTS, 60);
  const shipped = await b.write('create_draft_shipment', {
    party: MEMBER,
    date: '2026-12-30',
    items: [
      {
        item: INPUTS,
        quantity: 1,
        rate: String(100 * M),
        location: b.fyo.singles.InventorySettings!.defaultLocation,
      },
    ],
  });
  await b.post('Shipment', shipped.name);
  const made = await b.write('draft_invoice_from_shipment', {
    shipment: shipped.name,
  });
  const name = String(made.draft?.name ?? made.name);
  const doc = await b.fyo.doc.getDoc('SalesInvoice', name);
  await doc.setAndSync('date', parseCalendarDate('2027-01-05'));
  await b.post('SalesInvoice', name);
  const entry = await nameAccountants(b);
  t.deepEqual(
    (
      await told(b, {
        cooperativePurposes: [
          { ...(await b.lineOf('SalesInvoice', name, 0)), purpose: 'others' },
        ],
      })
    ).years,
    [['2026', 'named', entry]],
    'the sale is of 2027, its cost of 2026'
  );

  const early = await books(false);
  await early.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  const first = await nameAccountants(early);
  t.deepEqual(
    (
      await told(early, {
        memberAgreement: { party: MEMBER, began: '2027-01-01' },
      })
    ).years,
    [['2026', 'named', first]],
    'from 2027 on: 2026’s sale is then outside it'
  );
  t.end();
});

test('an answer reaches only the years it counts in, and the page says which before it is taken back', async (t) => {
  // A return in 2027 of what 2026 bought: 2027 has the distribution.
  const b = await books(false);
  const bill = await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80);
  const kept = await b.invoice('PurchaseInvoice', SUPPLIER, OTHER, 5);
  await b.takeBack('PurchaseInvoice', bill, '2027-02-10');
  const later = await nameAccountants(b, '2027');
  const named = [{ fiscalYear: '2027', state: 'named', entry: later }];
  const mark = async (name: string) =>
    (
      await told(b, {
        cooperativePurposes: [
          {
            ...(await b.lineOf('PurchaseInvoice', name, 0)),
            purpose: 'others',
          },
        ],
      })
    ).years;
  t.deepEqual(await mark(bill), [['2027', 'named', later]], 'by its return');
  t.deepEqual(await mark(kept), [], 'and 2026’s own has none');
  await b.agree('2025-01-01', '2025-12-31');
  const marks = async (year: string) =>
    (await incomeDistributionPage(b.fyo, year)).answers.map((a) =>
      a.what === 'mark' ? [a.document, a.reaches] : a.what
    );
  t.deepEqual(
    await marks('2026'),
    [
      [bill, named],
      [kept, []],
    ],
    '2026: both marks, and no agreement that ended before it'
  );
  t.deepEqual(await marks('2027'), [[bill, named]], '2027: the one returned');

  // An agreement reaches a year only where it changes the member's business.
  const c = await books(false);
  await c.admit(SECOND);
  const own = await c.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await c.agree('2026-01-01', '2026-12-31');
  const house = await c.invoice('SalesInvoice', BUYER, INPUTS, 10);
  await c.mark('SalesInvoice', house, 0, 'member-goods', SECOND);
  const entry = await nameAccountants(c);
  const reached = [['2026', 'named', entry]];
  t.deepEqual(
    (await told(c, { memberAgreement: { party: MEMBER, began: '2027-01-01' } }))
      .years,
    [],
    'one from 2027 on leaves 2026 as it was'
  );
  t.deepEqual(
    (await told(c, { memberAgreement: { party: SECOND, began: '2026-01-01' } }))
      .years,
    reached,
    'the member whose household a sale was for'
  );
  const { answers } = await incomeDistributionPage(c.fyo, '2026');
  t.deepEqual(
    answers.map((a) =>
      a.what === 'statement'
        ? a.kind
        : [
            a.what === 'mark' ? a.document : a.party,
            a.reaches.map((y) => [y.fiscalYear, y.state, y.entry]),
          ]
    ),
    [
      [MEMBER, reached],
      [SECOND, reached],
      [house, reached],
    ],
    `the page: ${own} and ${house} are in 2026`
  );

  // A member only a journal entry names.
  const e = await books(false);
  const fee = await income(e, 'member-services', [[MEMBER, 20]]);
  await e.post('JournalEntry', fee);
  const first = await nameAccountants(e);
  t.deepEqual(
    (await told(e, { memberAgreement: { party: MEMBER, began: '2026-01-01' } }))
      .years,
    [['2026', 'named', first]]
  );

  // A draft isn't there yet for good: the page doesn't warn.
  const d = await books(false);
  await d.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await d.agree('2026-01-01');
  await d.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const [agreed] = (await incomeDistributionPage(d.fyo, '2026')).answers;
  t.deepEqual(agreed.what === 'agreement' && agreed.reaches, []);
  t.end();
});

/** The page's questions for 2026, amounts in millions. */
async function asked(b: Awaited<ReturnType<typeof books>>) {
  const page = await incomeDistributionPage(b.fyo, '2026');
  const { questions: q } = page;
  const m = (v: string) => Number(v) / M;
  return {
    page,
    open: q?.open ?? null,
    agreements: q?.agreements.map((a) => [
      a.party,
      m(a.amount),
      a.documents.length,
    ]),
    lines: q?.lines.map((l) => [l.why, l.document, m(l.amount)]),
    management: q?.management && [m(q.management.amount), q.management.moved],
    tax: q?.tax && [m(q.tax.amount), q.tax.moved],
  };
}

test('the page asks what the split waits for, and answered through it, gives the figures', async (t) => {
  const b = await books(false);
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.invoice('SalesInvoice', BUYER, OTHER, 200);
  const bill = await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 80);
  await b.journal(b.acc('6422'), b.acc('1121'), 30);
  await b.journal(b.acc('821'), b.acc('3334'), 20);
  await b.journal(b.acc('1121'), b.acc('515'), 5);
  const first = await asked(b);
  t.deepEqual(first.open, ['agreements', 'lines', 'management', 'tax']);
  t.deepEqual(first.agreements, [[MEMBER, 100, 1]]);
  t.deepEqual(first.lines, [['mark', bill, -80]]);
  t.equal(
    first.page.questions?.lines[0].party,
    SUPPLIER,
    'a bill is shown with its supplier'
  );
  t.deepEqual(first.management, [30, false]);
  t.deepEqual(first.tax, [20, false]);
  t.equal(Number(first.page.interest?.amount) / M, 5, 'interest is asked too');
  t.deepEqual(first.page.answers, []);
  t.equal(first.page.refusal?.code, 'DISTRIBUTION_NOT_KNOWN');

  await b.agree('2026-01-01');
  t.deepEqual((await asked(b)).open, ['lines', 'management', 'tax']);
  const [line] = (await asked(b)).page.questions!.lines;
  await b.say({
    cooperativePurposes: line.lines.map((l) => ({
      documentType: line.documentType,
      document: line.document,
      line: l,
      purpose: 'member-goods',
    })),
  });
  t.deepEqual((await asked(b)).open, ['management', 'tax']);
  await b.state('management-basis', {
    basis: { numerator: '1', denominator: '3', words: 'theo doanh thu' },
  });
  await b.state('tax', {
    tax: {
      members: String(2 * M),
      others: String(18 * M),
      fund: '0',
    },
  });
  await b.state('fund-interest', { answer: 'no' });
  const done = await asked(b);
  t.equal(done.open, null);
  t.equal(done.page.interest, null, 'answered');
  t.equal(done.page.refusal, null);
  const d = await incomeDistribution(b.fyo, '2026');
  t.equal(
    Number(done.page.distribution?.fromMembers),
    Number(d.internal),
    'the same figures as get_income_distribution'
  );
  t.deepEqual(
    done.page.answers.map((a) => [
      a.what,
      a.what === 'statement' ? a.kind : a.what === 'mark' ? a.document : '',
    ]),
    [
      ['statement', 'tax'],
      ['statement', 'management-basis'],
      ['statement', 'fund-interest'],
      ['agreement', ''],
      ['mark', bill],
    ]
  );
  t.ok(
    done.page.answers.every((a) => a.by === SAID.approverId && a.at),
    'who and when'
  );

  // The books move: both come back, with the earlier answer.
  await b.journal(b.acc('6422'), b.acc('1121'), 3);
  await b.journal(b.acc('821'), b.acc('3334'), 1);
  const moved = await asked(b);
  t.deepEqual(moved.open, ['management', 'tax']);
  t.deepEqual(
    [moved.management, moved.tax],
    [
      [33, true],
      [21, true],
    ]
  );
  t.deepEqual(
    moved.page.answers.flatMap((a) =>
      a.what === 'statement' && a.moved ? [a.kind] : []
    ),
    ['tax', 'management-basis']
  );

  // Each answer taken back by its own key brings its question back.
  for (const a of moved.page.answers) await b.say(a.takeBack as Any);
  t.deepEqual(
    (await asked(b)).open,
    ['agreements', 'lines', 'management', 'tax'],
    'all taken back'
  );
  t.deepEqual((await asked(b)).page.answers, []);
  t.end();
});

/**
 * Goods of 80 shipped to `party` on a day, each sold for 100 on an invoice
 * of its own day: made from the shipment, or from their order when there is
 * more than one. And 500 from others, so the year has something to share.
 */
async function shipped(
  b: Awaited<ReturnType<typeof books>>,
  party: string,
  date: string,
  invoiced: string[]
) {
  const location = String(b.fyo.singles.InventorySettings!.defaultLocation);
  await b.journal(b.acc('1121'), b.acc('5111'), 500);
  const items = [INPUTS, OTHER].slice(0, invoiced.length);
  for (const item of items) await b.throughStock('buy', SUPPLIER, item, 80);
  const goods = items.map((item) => ({
    item,
    quantity: 1,
    rate: String(100 * M),
  }));
  const nameOf = (made: Any) => String(made.draft?.name ?? made.name);
  let order = '';
  if (items.length > 1) {
    order = nameOf(
      await b.write('create_draft_sales_order', {
        party,
        date,
        items: goods.map((g) => ({ ...g, tax: null })),
      })
    );
    await b.write('confirm_order', { order });
  }
  const shipment = nameOf(
    order
      ? await b.write('draft_shipment_from_order', { order, date, location })
      : await b.write('create_draft_shipment', {
          party,
          date,
          items: goods.map((g) => ({ ...g, location })),
        })
  );
  await b.post('Shipment', shipment);
  const invoices: string[] = [];
  for (const [i, on] of invoiced.entries()) {
    const name = nameOf(
      order
        ? await b.write('draft_invoice_from_order', { order, date: on })
        : await b.write('draft_invoice_from_shipment', { shipment })
    );
    const doc = (await b.fyo.doc.getDoc('SalesInvoice', name)) as Any;
    if (i + 1 < invoiced.length) await doc.remove('items', 1);
    await doc.set('date', parseCalendarDate(on));
    await doc.sync();
    invoices.push(await b.post('SalesInvoice', name));
  }
  return { shipment, invoices };
}

/** Whom the page asks about, for which year, over which days, by what. */
const whom = async (b: Awaited<ReturnType<typeof books>>, year = '2026') =>
  ((await incomeDistributionPage(b.fyo, year)).questions?.agreements ?? []).map(
    (a) => [
      a.party,
      a.fiscalYear,
      `${a.first} ${a.last}`,
      Number(a.amount) / M,
      a.documents.map((d) => [d.name, d.by?.name ?? '']),
    ]
  );

test('a member’s goods through stock: one question, about that member, and it can be answered', async (t) => {
  const b = await books(true);
  const one = await shipped(b, MEMBER, '2026-05-10', ['2026-05-10']);
  t.deepEqual(await b.split(), ['agreement -80', 'agreement 100']);
  t.deepEqual(
    (await b.read()).pending
      .map((p) => [p.documentType, p.party, p.agreedOn, p.invoice])
      .sort(([x], [y]) => String(x).localeCompare(String(y))),
    [
      ['SalesInvoice', MEMBER, '2026-05-10', undefined],
      ['Shipment', MEMBER, '2026-05-10', one.invoices[0]],
    ],
    'the cost is its sale’s member’s'
  );
  t.deepEqual(await whom(b), [
    [MEMBER, '2026', '2026-05-10 2026-05-10', 100, [[one.invoices[0], '']]],
  ]);
  await b.agree('2026-01-01');
  t.deepEqual(await b.split(), [20, 500, 0]);
  t.end();
});

test('shipped in December, invoiced in January: the member is asked about the invoice’s year', async (t) => {
  for (const written of [true, false]) {
    const b = await books(true);
    const late = await shipped(b, MEMBER, '2026-12-30', ['2027-01-05']);
    const day = '2027-01-05 2027-01-05';
    const asks = [
      [MEMBER, '2027', day, -80, [[late.shipment, late.invoices[0]]]],
    ];
    t.deepEqual(await whom(b), asks);
    if (written) await b.agree('2027-01-01');
    else {
      await b.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } });
      t.deepEqual(await whom(b), asks, '2026 isn’t the year of that sale');
      await b.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2027' } });
    }
    t.deepEqual(await whom(b), [], 'answered');
    t.deepEqual(
      await b.split(),
      written ? [-80, 500, 0] : [0, 420, 0],
      written ? 'a member’s cost' : 'with others'
    );
  }
  t.end();
});

test('goods of one shipment on two invoices: each goes by its own day', async (t) => {
  const b = await books(true);
  const { shipment, invoices } = await shipped(b, MEMBER, '2026-12-30', [
    '2026-12-31',
    '2027-01-05',
  ]);
  t.deepEqual(await whom(b), [
    [MEMBER, '2026', '2026-12-31 2026-12-31', 100, [[invoices[0], '']]],
    [MEMBER, '2027', '2027-01-05 2027-01-05', -80, [[shipment, invoices[1]]]],
  ]);
  await b.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } });
  t.deepEqual((await whom(b)).length, 1);
  await b.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2027' } });
  t.deepEqual(await b.split(), [0, 440, 0], '500 and 100, less 160');
  t.end();
});

test('goods shipped for a sale of last year are listed beside another sale’s return', async (t) => {
  const b = await books(true);
  await b.throughStock('buy', SUPPLIER, INPUTS, 80);
  const sold = await b.invoice('SalesInvoice', MEMBER, INPUTS, 100, {
    date: '2026-12-20',
  });
  const other = await b.invoice('SalesInvoice', MEMBER, OTHER, 30, {
    date: '2026-12-21',
  });
  await b.invoice('SalesInvoice', BUYER, INPUTS, 500, { date: '2027-01-03' });
  const doc = (await b.fyo.doc.getDoc('SalesInvoice', sold)) as Any;
  const goods = (await doc.getStockTransfer()) as Any;
  await goods.set('date', parseCalendarDate('2027-01-08'));
  await goods.sync();
  const shipment = await b.post('Shipment', String(goods.name));
  const back = await b.takeBack('SalesInvoice', other, '2027-01-10');
  // Its own invoice isn't in the list, so the shipment is all there is of it.
  t.deepEqual(await whom(b, '2027'), [
    [
      MEMBER,
      '2026',
      '2026-12-20 2026-12-21',
      -110,
      [
        [shipment, sold],
        [back, other],
      ],
    ],
  ]);
  t.end();
});

test('a household’s goods through stock: the member the owner named is asked about', async (t) => {
  const b = await books(true);
  const { invoices } = await shipped(b, BUYER, '2026-12-30', ['2027-01-05']);
  await b.mark('SalesInvoice', invoices[0], 0, 'member-goods', MEMBER);
  t.deepEqual(
    (await whom(b)).map(([party, year]) => [party, year]),
    [[MEMBER, '2027']]
  );
  // The customer turns out to be a member too: then it is their own sale.
  await recordCooperativeMember(b.fyo, {
    action: 'admit',
    party: BUYER,
    date: '2026-01-01',
    kind: 'official',
    ...SAID,
    approverKind: 'human',
  } as Any);
  t.deepEqual(
    (await whom(b)).map(([party, year]) => [party, year]),
    [[BUYER, '2027']]
  );
  t.end();
});

test('a return of last year’s sale: the member is asked about the sale’s year', async (t) => {
  const b = await books(false);
  const sale = await b.invoice('SalesInvoice', MEMBER, INPUTS, 100, {
    date: '2026-12-20',
  });
  await b.invoice('SalesInvoice', BUYER, INPUTS, 500, { date: '2027-01-03' });
  const back = await b.takeBack('SalesInvoice', sale, '2027-01-10');
  t.deepEqual(await whom(b, '2027'), [
    [MEMBER, '2026', '2026-12-20 2026-12-20', -100, [[back, sale]]],
  ]);
  await b.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } });
  t.deepEqual(await whom(b, '2027'), []);

  // The same for a bill, where use is counted by purchases.
  const p = await books(false, 'purchases');
  const bill = await p.invoice('PurchaseInvoice', MEMBER, INPUTS, 50, {
    date: '2026-12-20',
    purpose: 'others',
  });
  await p.invoice('SalesInvoice', BUYER, INPUTS, 500, { date: '2027-01-03' });
  const sent = await p.takeBack('PurchaseInvoice', bill, '2027-01-10');
  t.deepEqual(await whom(p, '2027'), [
    [MEMBER, '2026', '2026-12-20 2026-12-20', -50, [[sent, bill]]],
  ]);
  await p.say({ noMemberAgreement: { party: MEMBER, fiscalYear: '2026' } });
  t.deepEqual(await whom(p, '2027'), []);
  t.end();
});

test('members’ use that decides nothing asks for no agreement', async (t) => {
  for (const apart of [true, false]) {
    const b = await books(false, 'purchases');
    await setCooperativeCharter(b.fyo, {
      date: '2026-01-02',
      kind: 'cooperative',
      funds: [
        {
          name: 'Quỹ chung không chia (synthetic)',
          fromMembersPercent: '5',
          fromOthersPercent: '5',
          indivisible: true,
        },
      ],
      useSharePercent: '60',
      externalBasis: 'capital',
      useMeasure: 'purchases',
      approverKind: 'human',
      ...SAID,
    } as Any);
    const paid = await b.write('create_draft_journal_entry', {
      date: '2026-01-05',
      lines: [
        { account: b.acc('1121'), debit: String(10 * M) },
        {
          account: await membersCapitalAccountOf(b.fyo),
          credit: String(10 * M),
          party: MEMBER,
        },
      ],
    });
    await b.post('JournalEntry', String(paid.name));
    await b.invoice('SalesInvoice', BUYER, INPUTS, 500);
    await b.invoice('PurchaseInvoice', MEMBER, INPUTS, 50, {
      purpose: 'others',
    });
    await b.journal(b.acc('821'), b.acc('3334'), 20);
    if (!apart) await b.state('not-separable');
    t.deepEqual(
      (await asked(b)).open,
      apart ? ['agreements', 'tax'] : ['tax'],
      apart
        ? '60% of members’ income goes by use'
        : 'all of it is from others, which goes by capital'
    );
  }
  t.end();
});

test('a year with a distribution isn’t asked, whatever its state', async (t) => {
  const b = await books(false);
  await b.invoice('SalesInvoice', MEMBER, INPUTS, 100);
  await b.agree('2026-01-01');
  const drafted = await b.write('draft_income_distribution', {
    fiscalYear: '2026',
    date: '2027-01-15',
  });
  const name = String(drafted.name ?? drafted.draft?.name);
  // The books move, so the split isn't known any more.
  await b.invoice('PurchaseInvoice', SUPPLIER, INPUTS, 10);
  const draft = await asked(b);
  t.equal(draft.page.refusal?.code, 'DISTRIBUTION_NOT_KNOWN');
  t.equal(draft.open, null, 'drafted');
  await b.write('discard_draft', { schemaName: 'JournalEntry', name });
  t.deepEqual((await asked(b)).open, ['lines'], 'discarded: asked again');
  await nameAccountants(b);
  const named = await asked(b);
  t.deepEqual([named.open, named.page.interest], [null, null], 'named');
  t.equal(named.page.answers.length, 1, 'what was said still shows');
  t.end();
});

test('a year that can’t be separated: agreements are still asked while use decides', async (t) => {
  for (const measure of ['sales', 'purchases'] as const) {
    const b = await books(false, measure);
    await b.invoice('SalesInvoice', BUYER, OTHER, 200);
    const name = await b.invoice(
      measure === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice',
      MEMBER,
      INPUTS,
      50,
      { purpose: measure === 'sales' ? 'member-goods' : 'member-produce' }
    );
    await b.journal(b.acc('6422'), b.acc('1121'), 30);
    await b.journal(b.acc('821'), b.acc('3334'), 20);
    await b.state('not-separable');
    const q = await asked(b);
    t.deepEqual(q.open, ['agreements', 'tax'], `${measure}: no basis asked`);
    t.deepEqual(q.agreements, [[MEMBER, 50, 1]]);
    t.equal(q.page.questions?.agreements[0].documents[0].name, name);
    await b.say({
      noMemberAgreement: { party: MEMBER, fiscalYear: '2026' },
    });
    t.deepEqual((await asked(b)).open, ['tax'], 'nothing in writing: said');
  }
  t.end();
});

test('the members register’s view carries the same agreements', async (t) => {
  const b = await books(false);
  await b.admit(SECOND);
  const view = async () => {
    const r = (await handleViewRequest(
      {
        method: 'GET',
        route: 'coop-members',
        params: {},
        query: {},
        headers: {
          authorization: `Bearer ${process.env.PACIOLI_APPROVER_TOKEN ?? ''}`,
        },
      },
      { getFyo: () => b.fyo }
    )) as { status: number; payload: Any };
    t.equal(r.status, 200);
    return r.payload.agreements;
  };
  t.deepEqual(await view(), [], 'none recorded');
  await b.agree('2026-04-01');
  await b.say({ noMemberAgreement: { party: SECOND, fiscalYear: '2026' } });
  t.deepEqual(await view(), [
    {
      party: SECOND,
      began: '2026-01-01',
      ended: '2026-12-31',
      nothingIn: '2026',
    },
    { party: MEMBER, began: '2026-04-01', ended: null, nothingIn: null },
  ]);
  t.end();
});

test('every purpose offered for a line is taken by the save, every other is refused', async (t) => {
  const b = await books(true);
  await b.admit(SECOND);
  await b.agree('2026-01-01');
  await b.throughStock('buy', SUPPLIER, INPUTS, 60);
  const shipped = await b.write('create_draft_shipment', {
    party: BUYER,
    date: '2026-05-10',
    items: [
      {
        item: INPUTS,
        quantity: 1,
        rate: String(100 * M),
        location: b.fyo.singles.InventorySettings!.defaultLocation,
      },
    ],
  });
  await b.post('Shipment', shipped.name);
  const post = async (purpose: string, debits: Any) => {
    const name = await income(b, purpose, debits);
    await b.post('JournalEntry', name);
    return name;
  };
  const cost = await b.journal(b.acc('632'), b.acc('1121'), 7);
  const targets: [string, string, number][] = [
    ['Shipment', shipped.name, 0],
    ['JournalEntry', await post('', [['', 20]]), 1],
    ['JournalEntry', await post('', [[BUYER, 20]]), 1],
    ['JournalEntry', await post('', [[MEMBER, 20]]), 1],
    [
      'JournalEntry',
      await post('', [
        [MEMBER, 10],
        [BUYER, 10],
      ]),
      2,
    ],
    ['JournalEntry', cost, 0],
  ];
  const offers: string[] = [];
  for (const [type, name, at] of targets) {
    const line = await b.lineOf(type, name, at);
    const offered = await purposesOffered(new MarkReads(b.fyo), line);
    offers.push(offered.map((o) => `${o.purpose}:${o.names}`).join(' '));
    for (const purpose of PURPOSES)
      for (const who of ['', 'member', 'household'] as const) {
        const o = offered.find((x) => x.purpose === purpose);
        const want = !!o && (who ? o.names.includes(who) : !o.names.length);
        const refused = await b.refusal({
          cooperativePurposes: [
            { ...line, purpose, ...(who ? { [who]: MEMBER } : {}) },
          ],
        });
        // The entry's own member may be named too: nothing new to offer.
        if (!want && who === 'member' && name === targets[3][1]) continue;
        if (!refused !== want)
          t.fail(`${type} ${name}, ${purpose} ${who}: ${String(refused)}`);
      }
  }
  t.ok(offers[1].includes('member-services:member,household'), offers[1]);
  t.ok(offers[2].includes('member-services:household'), offers[2]);
  t.ok(offers[3].includes('member-services: '), offers[3]);
  t.equal(offers[4], 'others: fund:', 'several parties');
  t.end();
});

test('360: each can be confirmed with a passkey', (t) => {
  twice.all(t, [
    'cooperativeYear',
    'cooperativePurposes',
    'memberAgreement',
    'withdrawCooperativeYear',
    'withdrawCooperativePurpose',
    'withdrawMemberAgreement',
    'distributionEntry',
  ]);
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
