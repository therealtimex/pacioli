/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325's specs: a made-up Vietnamese shop with a till, through the till's
 * and the approver's own routes, and rules, coupons and a loyalty program that
 * somebody changes with the agent's tools. An item costs 100,000.
 */
import {
  companyTodayDate,
  companyTodaySync,
  setupToday,
} from 'models/companyTimeZone';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { aYearFromToday, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

export type Any = any;
export const CUSTOMER = 'Khách Giá';
export const TOKEN = 'test-approver-token-till-prices-325';
const TILL = 'Quầy Giá';
const auth = { authorization: `Bearer ${TOKEN}` };

export function shop(file: string) {
  const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, file, {
    fiscalYear: Number(setupToday('Vietnam').slice(0, 4)),
  });
  const env = {
    PACIOLI_APPROVER_TOKEN: process.env.PACIOLI_APPROVER_TOKEN,
    PACIOLI_AGENT_TOOL_TOKEN: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  };
  let seq = 0;
  let drawer = 0;
  const key = () => `till-prices-325-${++seq}-abcdefgh`;
  const tool = async (name: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, name, input)).result as Any;
  const write = (name: string, input: Record<string, unknown>) =>
    tool(name, {
      idempotencyKey: key(),
      agentId: 'shop-agent',
      reason: 'a test of prices',
      ...input,
    });
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const approvals = (
    id: string,
    action: 'decide' | 'post',
    body: Record<string, unknown>
  ) =>
    handleApprovalsRequest(
      { method: 'POST', id, action, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const ok = ({ status, payload }: { status: number; payload: Any }) => {
    if (status !== 200) throw new Error(JSON.stringify(payload));
    return payload;
  };
  const cash = (amount: number) =>
    amount ? [{ denomination: '1000', count: amount / 1000 }] : [];

  async function setup() {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await fyo.doc.getNewDoc('Location', { name: 'Kho Giá' }).sync();
    await fyo.doc
      .getNewDoc('POSProfile', { name: TILL, inventory: 'Kho Giá' })
      .sync();
    await write('update_accounting_settings', {
      enablePricingRule: true,
      enableCouponCode: true,
      enableDiscounting: true,
      discountAccount: accountName('5111'),
    });
    const program = fyo.doc.getNewDoc('LoyaltyProgram', {
      name: 'Điểm Giá',
      isEnabled: true,
      fromDate: parseCalendarDate('2020-01-01'),
      toDate: parseCalendarDate('2099-12-31'),
      expiryDuration: 36500,
      conversionFactor: 1000,
      expenseAccount: accountName('6421'),
    });
    await program.append('collectionRules', {
      tierName: 'Một',
      collectionFactor: 10000,
      minimumTotalSpent: 0,
    });
    await program.sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: CUSTOMER,
        role: 'Customer',
        defaultAccount: accountName('131'),
        loyaltyProgram: 'Điểm Giá',
      } as DocValueMap)
      .sync();
  }
  async function cleanup() {
    for (const [name, value] of Object.entries(env))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    await fyo.close();
  }

  let n = 0;
  async function item(rate = 100000): Promise<string> {
    const name = `Món ${++n}`;
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(rate),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: accountName('5111'),
      })
      .sync();
    return name;
  }
  /** Goods received, or taken out of the shop, by a document of their own. */
  async function moveGoods(name: string, quantity: number, cost = 60000) {
    const inwards = quantity > 0;
    const doc = fyo.doc.getNewDoc('StockMovement', {
      movementType: inwards ? 'MaterialReceipt' : 'MaterialIssue',
      date: companyTodayDate(fyo),
    }) as Any;
    await doc.append('items', {
      item: name,
      [inwards ? 'toLocation' : 'fromLocation']: 'Kho Giá',
      quantity: Math.abs(quantity),
      rate: fyo.pesa(cost),
    });
    await doc.sync();
    await approved('StockMovement', doc.name as string);
  }
  /** Goods the shop keeps in stock: `quantity` bought at 60,000 each. */
  async function goods(quantity: number): Promise<string> {
    const name = `Hàng ${++n}`;
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await moveGoods(name, quantity);
    return name;
  }
  const rule = async (
    its: string,
    kind = 'percentage',
    value = '10',
    more: Any = {}
  ): Promise<string> =>
    (
      await write('create_pricing_rule', {
        title: `Giảm ${its}`,
        items: [{ item: its }],
        discount: { kind, value },
        ...more,
      })
    ).name;
  /** An item with a coupon for a rule of its own. */
  async function couponItem(maximumUse = 0, value = '10') {
    const name = await item();
    const itsRule = await rule(name, 'percentage', value, { couponOnly: true });
    const code = `MA${n}`;
    await write('create_coupon_code', {
      code,
      name: code,
      pricingRule: itsRule,
      validFrom: '2026-01-01',
      validTo: aYearFromToday(),
      maximumUse,
    });
    return { item: name, rule: itsRule, code };
  }

  const open = async () =>
    ok(
      await till([], {
        idempotencyKey: key(),
        openedBy: 'Mai',
        openingCount: cash(drawer),
        till: TILL,
      })
    ).session.name as string;
  /** A sale, sent as the till's page does after showing its price. */
  async function send(
    session: string,
    lines: [string, number][],
    more: Any = {}
  ) {
    const cart = {
      customer: CUSTOMER,
      lines: lines.map(([name, quantity]) => ({ item: name, quantity })),
      ...more,
    };
    const { grandTotal } = ok(await till([session, 'price'], cart)).priced;
    const out = await till([session, 'sales'], {
      ...cart,
      idempotencyKey: key(),
      draftedBy: 'Mai',
      payments: [{ method: 'Cash', amount: grandTotal }],
      expectedGrandTotal: grandTotal,
    });
    if (out.status === 200) drawer += Number(grandTotal);
    return out;
  }
  const sell = async (
    session: string,
    lines: [string, number][],
    more: Any = {}
  ) => ok(await send(session, lines, more)).sale.invoice as string;
  const close = async (session: string) =>
    ok(
      await till([session, 'close'], {
        idempotencyKey: key(),
        closingCount: cash(drawer),
        closedBy: 'Mai',
      })
    ).batch.id as string;
  const decide = (batch: string, approverKind = 'human') =>
    approvals(batch, 'decide', {
      decision: 'approve',
      approverId: 'Mai',
      approverKind,
      reason: 'counted',
    });
  const post = async (batch: string) =>
    (await approvals(batch, 'post', { postedBy: 'Mai' })).payload.result;
  /** One document, approved by a person and posted (or cancelled). */
  async function approved(
    schemaName: string,
    name: string,
    action: 'submit' | 'cancel' = 'submit'
  ) {
    const its = { schemaName, name };
    const { approval } = await write('request_approval', { ...its, action });
    await decideApproval(
      fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'Mai',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    await write(
      action === 'submit' ? 'submit_document' : 'cancel_document',
      its
    );
  }
  const batchOf = (id: string) =>
    tool('get_batch_approval', { id, checkCurrent: true });
  /** The sales that posting may refuse, as its agent is told. */
  const salesRefused = (batch: Any): string[] =>
    (batch.postingMayRefuse ?? [])
      .filter((n: Any) => n.schemaName === 'SalesInvoice')
      .map((n: Any) => n.name);
  /** The batch as its page reads it. */
  const pageOf = async (id: string) =>
    ok(
      (await handleApprovalsRequest(
        { method: 'GET', id, query: { items: '1' }, body: null, headers: auth },
        { getFyo: () => fyo }
      )) as Any
    ).batch;
  const sessionOf = async (name: string) =>
    (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'till-session' as Any,
          params: { name },
          query: {},
          headers: auth,
        },
        { getFyo: () => fyo }
      )) as Any
    ).payload.session;
  /** What a posted sale came to, on the invoice and in the ledger. */
  const booked = async (sale: string) => {
    const doc = await fyo.doc.getDoc('SalesInvoice', sale, {
      skipDocumentCache: true,
    });
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: sale },
    })) as Any[];
    const income = rows
      .filter((r) => r.account === accountName('5111'))
      .reduce((a: number, r) => a + Number(r.credit) - Number(r.debit), 0);
    return {
      total: (doc.grandTotal as Any).float as number,
      income,
      posted: Boolean(doc.submitted),
    };
  };
  const records = async (filters: Any) =>
    (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['name', 'targetName', 'referenceName', 'after', 'created'],
      filters: { kind: 'TillSalePriced', ...filters },
    })) as Any[];
  return {
    fyo,
    key,
    tool,
    write,
    till,
    approvals,
    setup,
    cleanup,
    item,
    goods,
    moveGoods,
    rule,
    couponItem,
    open,
    send,
    sell,
    close,
    decide,
    post,
    approved,
    batchOf,
    salesRefused,
    pageOf,
    sessionOf,
    booked,
    records,
    /** The company's day, as the till dates by it, not the machine's. */
    get today() {
      return companyTodaySync(fyo);
    },
    drawer: {
      get: () => drawer,
      add: (x: number) => {
        drawer += x;
      },
    },
  };
}
export type Shop = ReturnType<typeof shop>;

export async function refused(fn: () => Promise<unknown>): Promise<Any> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  return null;
}
