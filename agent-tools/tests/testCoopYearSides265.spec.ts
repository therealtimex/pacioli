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
import { LINE_PURPOSE, postedLines } from 'models/cooperative/linePurposes';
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
  saveCooperativeSplit,
} from '../cooperativeSplit';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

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
    await post(
      buy ? 'PurchaseInvoice' : 'SalesInvoice',
      made.draft?.name ?? made.name
    );
  };
  /** What the owner says, saved as the settings route saves it. */
  const say = (request: CooperativeSplitRequest) =>
    saveCooperativeSplit(fyo, request, owner);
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

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
