/**
 * Issues 201 and 273: a company with a loyalty program, its points sales and
 * their returns, and their approvals through the real gate. Synthetic.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { redeemableLoyaltyPoints } from 'models/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { allowAllPostingGateForTests, getTestFyo } from 'tests/helpers';
import {
  decideApproval,
  documentContentOf,
  requestApproval,
} from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { decideBatch, requestBatchApproval } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closedAtEnd } from './returnsWithin';
import type { Any } from './returnsWithin';
import { approvedEarlier } from './approvedEarlier';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
let seq = 0;

/** Open for the set-up; `gated` on, it posts only what was approved. */
let gated = false;
export const gateOfTests = {
  ...approvalsPostingGate,
  check: (...a: Any[]) =>
    ((gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any).check(
      ...a
    ),
  confirmed: (...a: Any[]) =>
    gated ? (approvalsPostingGate as Any).confirmed(...a) : Promise.resolve(),
} as typeof approvalsPostingGate;

export async function books(country: string, dbPath = ':memory:') {
  const us = country !== 'Vietnam';
  const k = us ? 1 : 1000;
  const fyo = closedAtEnd(getTestFyo({ postingGate: gateOfTests }));
  await setupInstance(
    dbPath,
    await resolveSetupWizardOptions(fyo, {
      country,
      companyName: 'Points Co',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const account = async (name: string, like: string, rootType: string) => {
    const [found] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, name: ['like', like] },
    })) as Any[];
    if (found) return found.name as string;
    const [parent] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, rootType },
    })) as Any[];
    const doc = fyo.doc.getNewDoc('Account', {
      name,
      rootType,
      parentAccount: parent.name,
    } as Any);
    await doc.sync();
    return doc.name as string;
  };
  const income = await account('Sales', us ? 'Sales' : '5111%', 'Income');
  const debtors = us ? 'Debtors' : '131 - Phải thu của khách hàng';
  const expense = await account(
    'Points given',
    us ? 'Points given' : '6421%',
    'Expense'
  );
  const other = await account(
    'Other cost',
    us ? 'Other cost' : '6422%',
    'Expense'
  );
  const tax = await account(
    'Tax owed',
    us ? 'Tax owed' : '33311%',
    'Liability'
  );
  const discount = await account(
    'Discounts',
    us ? 'Discounts' : '521%',
    'Income'
  );
  for (const rate of [10, 5, 7.25])
    await fyo.doc
      .getNewDoc('Tax', {
        name: `T${rate}`,
        details: [{ account: tax, rate }],
      } as Any)
      .sync();
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: discount,
  } as Any);
  for (const name of ['A', 'B', 'C', 'D'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100 * k),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: income,
      } as Any)
      .sync();
  const write = async (tool: string, input: Any) =>
    (
      (await invokeAgentTool(fyo, tool, {
        idempotencyKey: `points-return-${++seq}`,
        agentId: 'p',
        reason: 'test',
        ...input,
      })) as Any
    ).result;
  const club = async (name: string, extra: Any = {}) =>
    await write('create_loyalty_program', {
      name,
      fromDate: '2020-01-01',
      toDate: '2099-12-31',
      tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
      pointValue: k,
      expiryDays: 30,
      expenseAccount: expense,
      ...extra,
    });
  await club('Club');

  const make = async (party: string, extra: Any, date: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party,
      account: debtors,
      date: new Date(date),
      ...extra,
    }) as Any;
    await doc.sync();
    return doc;
  };
  let customers = 0;
  /** A customer who earned `earned` points (000s in VND) on 1 March. */
  const customer = async (earned: number, program = 'Club') => {
    const name = `Customer ${++customers}`;
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Customer',
        loyaltyProgram: program,
        defaultAccount: debtors,
      } as Any)
      .sync();
    const sale = await make(
      name,
      {
        loyaltyProgram: program,
        items: [
          { item: 'A', quantity: 1, rate: fyo.pesa(earned), account: income },
        ],
      },
      '2026-03-01'
    );
    await sale.submit();
    return name;
  };
  const line = (quantity: number, extra: Any = {}) => ({
    item: 'A',
    quantity,
    rate: fyo.pesa(100 * k),
    account: income,
    ...extra,
  });
  const draftSale = async (
    party: string,
    points: number,
    items: Any[] = [line(2, { tax: 'T10' })],
    { date = '2026-03-10', program = 'Club', ...extra }: Any = {}
  ) => {
    return await make(
      party,
      {
        loyaltyProgram: program,
        redeemLoyaltyPoints: true,
        loyaltyPoints: points,
        items,
        ...extra,
      },
      date
    );
  };
  const sell = async (...of: Parameters<typeof draftSale>) => {
    const sale = await draftSale(...of);
    await sale.submit();
    return sale;
  };
  /** A draft return of `quantities`, by line (0 leaves it out). */
  const draft = async (
    sale: Any,
    quantities?: number[],
    date = '2026-03-20'
  ) => {
    const ret = (await sale.getReturnDoc())!;
    ret.date = new Date(date);
    ret.returnReason = 'test';
    if (quantities) {
      const by = new Map<string, number>(
        sale.items.map((row: Any, i: number) => [row.item, quantities[i] ?? 0])
      );
      ret.items = ret.items.filter((row: Any) => by.get(row.item));
      for (const row of ret.items)
        await row.set('quantity', -by.get(row.item)!);
      await ret.runFormulas();
    }
    await ret.sync();
    return ret;
  };
  const ledger = async (names: string[]) => {
    const net = new Map<string, number>();
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names] },
    })) as Any[])
      net.set(
        r.account,
        Math.round(
          ((net.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)) * 100
        ) / 100
      );
    return net;
  };
  const program = async (name = 'Club') => {
    const doc = (await fyo.doc.getDoc('LoyaltyProgram', name)) as Any;
    await doc.load();
    return doc;
  };
  const can = async (party: string, on: string) =>
    await redeemableLoyaltyPoints(fyo, party, on);
  return {
    fyo,
    write,
    k,
    us,
    accounts: { income, debtors, expense, other, tax, discount },
    customer,
    club,
    line,
    sell,
    draftSale,
    draft,
    ledger,
    program,
    can,
  };
}
export type Books = Awaited<ReturnType<typeof books>>;

export const why = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return '';
  } catch (err) {
    return (err as Error).message;
  }
};

export const TOKEN = 'synthetic-approver-token-201';

/** Through the real gate: asked for, decided and posted. */
export function gate(
  b: Pick<Books, 'fyo' | 'write'>,
  schemaName: 'SalesInvoice' | 'PurchaseInvoice' = 'SalesInvoice'
) {
  const withGate = async <T>(fn: () => Promise<T>) => {
    const was = process.env.PACIOLI_APPROVER_TOKEN;
    gated = true;
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    try {
      return await fn();
    } finally {
      gated = false;
      if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
      else process.env.PACIOLI_APPROVER_TOKEN = was;
    }
  };
  const decision = (verb: 'approve' | 'reject') =>
    ({
      decision: verb,
      approverId: 'Owner',
      approverKind: 'human',
      reason: 'read',
    } as Any);
  return {
    withGate,
    ask: async (
      name: string,
      action: 'submit' | 'cancel' = 'submit',
      /** A person's own draft, asked for and posted on the approval page. */
      draftedBy: string | null = null
    ) => {
      const r = (await requestApproval(b.fyo, {
        schemaName,
        name,
        action,
        agentId: 'p',
        reason: 'test',
        draftedBy,
      } as Any)) as Any;
      return (r.record ?? r).id as string;
    },
    /** Drafted by a person, who posts it too; null: by an agent. */
    askBatch: async (names: string[], draftedBy: string | null = 'Dee') =>
      (
        await requestBatchApproval(b.fyo, {
          documents: names.map((name) => ({
            schemaName,
            name,
          })) as Any,
          agentId: 'p',
          reason: 'test',
          key: `points-batch-${++seq}`,
          draftedBy,
        })
      ).batch.id,
    decide: (id: string, verb: 'approve' | 'reject' = 'approve') =>
      withGate(() => decideApproval(b.fyo, id, decision(verb), TOKEN)),
    decideBatch: (id: string) =>
      withGate(() => decideBatch(b.fyo, id, decision('approve'), TOKEN)),
    post: (name: string) =>
      withGate(() => b.write('submit_document', { schemaName, name })),
    postBatch: (id: string) =>
      withGate(() => postUiBatch(b.fyo, id, 'Dee')) as Promise<Any>,
    /** [money, points, value], as stored; and whether it has posted. */
    figures: async (name: string) => {
      const doc = (await b.fyo.doc.getDoc(schemaName, name, {
        skipDocumentCache: true,
      })) as Any;
      return {
        posted: !!doc.submitted,
        of: [
          doc.grandTotal.float,
          Number(doc.loyaltyPoints),
          Number(doc.postedLoyaltyValue),
        ],
      };
    },
  };
}
export const signed = (snapshot: Any) => {
  const of = documentContentOf(snapshot) as Any;
  return [
    Number(of.grandTotal),
    Number(of.loyaltyPoints),
    Number(of.returnedPointsValue),
  ];
};

/**
 * Issue 273: a sale of 3 at 7.77 (7,770 in VND) with 2 points, no tax, and
 * drafts of one unit each. The second to post gives back no point, and points
 * worth 0.66, not the 0.67 its draft holds.
 */
export async function threeUnits(b: Books, drafts = 2) {
  const sale = await b.sell(await b.customer(300 * b.k), 2, [
    b.line(3, { rate: b.fyo.pesa(7.77 * b.k) }),
  ]);
  const names: string[] = [];
  for (let i = 0; i < drafts; i++) {
    const ret = await b.draft(sale, [1]);
    b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
    names.push(ret.name as string);
  }
  return { sale, names };
}
/** [money, points, value] of threeUnits' returns, in the order they post. */
export const inOrder = (b: Books) =>
  b.us
    ? [
        [-7.1, 1, 0.67],
        [-7.11, 0, 0.66],
        [-7.1, 1, 0.67],
      ]
    : [
        [-7103, 1, 667],
        [-7104, 0, 666],
        [-7103, 1, 667],
      ];

/** The approval pages' own requests, as the owner or a Delegate. */
export function pages(b: Pick<Books, 'fyo' | 'write'>) {
  const g = gate(b);
  const ask = async (extra: Any) =>
    (await g.withGate(() =>
      handleApprovalsRequest(
        { headers: { authorization: `Bearer ${TOKEN}` }, body: {}, ...extra },
        { getFyo: () => b.fyo }
      )
    )) as { status: number; payload: Any };
  return {
    open: async (id: string) =>
      (
        await ask({
          method: 'GET',
          id,
          query: { items: '1', snapshots: '1' },
        })
      ).payload,
    list: async () =>
      (await ask({ method: 'GET', query: { kind: 'batch' } })).payload,
    decide: (id: string, approverKind = 'human', decision = 'approve') =>
      ask({
        method: 'POST',
        id,
        action: 'decide',
        body: { decision, approverId: 'Owner', approverKind, reason: 'read' },
      }),
    post: (id: string) =>
      ask({ method: 'POST', id, action: 'post', body: { postedBy: 'Dee' } }),
  };
}

/** Every stored row of these documents, as the database holds them. */
export async function storedRows(b: Books, names: string[]) {
  const out: Any = {};
  for (const [table, key] of [
    ['SalesInvoice', 'name'],
    ['SalesInvoiceItem', 'parent'],
    ['TaxSummary', 'parent'],
  ])
    out[table] = await b.fyo.db.getAllRaw(table, {
      filters: { [key]: ['in', names] },
      orderBy: 'name',
      order: 'asc',
    } as Any);
  return JSON.stringify(out);
}

/** As v0.4.42 asked for approval: worth and batch order not looked at. */
export async function asBefore273<T>(run: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as Any;
  const own = proto.keepReturnedPointsValue;
  proto.keepReturnedPointsValue = () => Promise.resolve();
  Object.defineProperty(proto, '_plannedBefore', {
    configurable: true,
    get: () => undefined,
    set: () => undefined,
  });
  try {
    return await approvedEarlier(run);
  } finally {
    proto.keepReturnedPointsValue = own;
    delete proto._plannedBefore;
  }
}
