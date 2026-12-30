/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253, for its specs: a Vietnamese company with stock, whose receipts
 * post as they are made and whose bills go through the agent's tools and an
 * approval. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { decideApproval } from '../approvals';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { handleApprovalsRequest } from '../approverHttp';
import { Any, PI, TOKEN } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

export const RECEIPT = 'PurchaseReceipt';
/** A company whose tool-made documents need their approval, as in use. */
export async function company(
  method: typeof METHODS[number] = 'FIFO',
  kind: Parameters<typeof goods>[1] = 'tt133'
) {
  let gated = false;
  const now = () =>
    (gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any;
  const gate = {
    ...approvalsPostingGate,
    check: (...a: Any[]) => now().check(...a),
    confirmed: (...a: Any[]) =>
      gated ? now().confirmed(...a) : Promise.resolve(),
  } as typeof approvalsPostingGate;
  const g = await goods(method, kind, gate);
  /** Asked, read as the approver sees it, approved and posted. */
  const post = async (schemaName: string, name: string) => {
    gated = true;
    try {
      const { approval } = await g.write('request_approval', {
        schemaName,
        name,
      });
      const { payload } = (await handleApprovalsRequest(
        {
          method: 'GET',
          id: approval.id,
          headers: { authorization: `Bearer ${TOKEN}` },
          query: { items: '1', snapshots: '1' },
        } as Any,
        { getFyo: () => g.fyo }
      )) as Any;
      await decideApproval(
        g.fyo,
        approval.id,
        {
          decision: 'approve',
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'ok',
        },
        TOKEN
      );
      await g.write('submit_document', { schemaName, name });
      return payload.approval;
    } finally {
      gated = false;
    }
  };
  const doc = (schemaName: string, name: string) => g.doc(schemaName, name);
  /** The bill of a receipt, with this discount on it. */
  const billOf = async (
    receipt: Doc,
    date: string,
    discount: Any,
    tax = VAT
  ) => {
    const { name } = await g.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date,
    });
    return changed(name, date, discount, tax);
  };
  const changed = async (
    name: string,
    date: string,
    discount: Any,
    tax: string | null = VAT
  ) => {
    const draft = (await doc(PI, name)) as Any;
    return g.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: draft.party,
      date,
      ...(draft.isMultiCurrency ? { exchangeRate: draft.exchangeRate } : {}),
      items: draft.items.map((l: Any) => ({
        item: l.item,
        quantity: l.quantity,
        rate: String(l.rate.float),
        tax,
      })),
      ...discount,
    });
  };
  /** A debit note for `quantity` of the bill's item, and its goods go back. */
  const backWithNote = async (bill: string, item: string, quantity: number) => {
    const note = await g.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice: bill,
      date: '2026-12-15',
      returnReason: 'Trả lại hàng',
      lines: [{ item, quantity }],
    });
    await post(PI, note.name);
    const { drafts } = await g.write('draft_stock_return_for_note', {
      invoiceType: PI,
      note: note.name,
      date: '2026-12-15',
    });
    for (const d of drafts) await post(RECEIPT, d.name);
    return note;
  };
  /** Account → debit − credit of the whole books, rounded to a đồng's cent. */
  const books = async () => {
    const b = await g.balances('1331', '1561', '331', '3389', '632', '711');
    return Object.fromEntries(
      Object.entries(b).map(([k, v]) => [k, Math.round(v * 100) / 100])
    );
  };
  return {
    ...g,
    post,
    doc,
    billOf,
    changed,
    backWithNote,
    books,
    made: g.post,
  };
}
/** The code and words of a tool's refusal; null when it didn't refuse. */
export const refusal = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    const { details, message } = e as Any;
    return {
      code: details?.issues?.[0]?.code ?? details?.reason,
      message: String(message),
    };
  }
};
export type C = Awaited<ReturnType<typeof company>>;
export const TEN = (item: string) => [{ item, quantity: 10, rate: 100000 }];
/** What the approval says it posts: account number → debit − credit. */
export const posting = (a: Any) =>
  Object.fromEntries(
    a.posting.map((r: Any) => [
      String(r.account).split(' ')[0],
      Number(r.debit) - Number(r.credit),
    ])
  );
/** A bill typed in, not made from a receipt. */
export const typed = (c: C, items: Any[], more: Any = {}) =>
  c.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: '2026-12-08',
    items,
    ...more,
  });
/** The same draft as a file from Frappe Books can have it: not by a tool. */
export const filed = async (c: C, items: Any[], off: Any) => {
  const d = c.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: day('2026-12-08'),
    ...(off.discountAmount
      ? {
          setDiscountAmount: true,
          discountAmount: c.fyo.pesa(off.discountAmount),
        }
      : { discountPercent: Number(off.discountPercent) }),
  });
  for (const { rate, ...l } of items) {
    await d.append('items', { ...l, rate: c.fyo.pesa(rate) });
    // An item's own tax and price came with it.
    const row = (d.items as Doc[]).at(-1)!;
    await row.set('rate', c.fyo.pesa(rate));
    await row.set('tax', l.tax ?? null);
  }
  await d.sync();
  return { name: String(d.name) };
};
/** The receipt made from a posted bill, posted. */
export const receiptFrom = async (c: C, invoice: string) => {
  const r = await c.write('draft_receipt_from_invoice', { invoice });
  return c.post(RECEIPT, r.name);
};
