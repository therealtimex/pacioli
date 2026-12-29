/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: a company that buys cars, for the specs on the limit for their
 * VAT. Everything is synthetic (shared rule 9).
 */
import { companyToday } from 'models/companyTimeZone';
import { withReturnReason } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { checkNamed } from './namedAgrees455';
import { Any, make, TOKEN } from './vatCompany287';

export const M = 1_000_000;
export const MONTHLY = {
  taxFilingFrequency: { stretches: [{ from: '2026-07', months: 1 }] },
};
export const dong = (millions: number) => String(millions * M);

export const company = async (
  settings: Any = {},
  type = 'tt133',
  setup: Any = {}
) => {
  const c = await make(
    type,
    {
      vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
      ...settings,
    },
    false,
    setup
  );
  const { fyo } = c;
  const today = await companyToday(fyo);
  const buy = async (
    lines: [price: number, quantity?: number, account?: string, tax?: string][],
    date = '2026-08-05',
    more: Any = {}
  ) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      account: c.acc('331'),
      date: dateFromISO(date),
      ...more,
      items: lines.map(([price, quantity = 1, account = '2111', tax]) => ({
        item: 'Dịch vụ',
        quantity,
        rate: fyo.pesa(price * M),
        tax: tax ?? 'VAT-10-IN',
        account: c.acc(account),
      })),
    }) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const giveBack = async (bill: Any, part: number, date: string) => {
    const note: Any = withReturnReason(await bill.getReturnDoc());
    note.date = dateFromISO(date);
    await note.items[0].set('quantity', -part);
    await note.sync();
    await note.submit();
  };
  const send = async (vatCarLimit: Any, more: Any = {}) =>
    (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          vatCarLimit,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'test',
          ...more.body,
        },
        headers: { authorization: `Bearer ${String(more.token ?? TOKEN)}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
  /** One car for each price, on the bill's first line. */
  const answer = (bill: Any, prices: number[], more: Any = {}) =>
    send({
      bill: bill.name,
      period: '2026-08',
      cars: prices.map((x) => ({
        line: bill.items[0].name,
        price: dong(x),
        answer: 'limited',
      })),
      ...more,
    });
  const read = async (period: string, input: Any = {}) => {
    const ret = (
      await invokeAgentTool(fyo, 'get_vat_return', { period, ...input })
    ).result as Any;
    checkNamed(ret);
    return {
      ret,
      line: (id: string) =>
        Number(ret.indicators.find((x: Any) => x.id === id).value) / M,
      codes: ret.issues
        .map((i: Any) => i.code)
        .filter((x: string) => x.startsWith('CAR_LIMIT')) as string[],
      issue: (code: string) => ret.issues.find((i: Any) => i.code === code),
    };
  };
  /** A sale with this VAT on it, at 10%, in million đồng. */
  const sell = async (vat: number, date: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'KH',
      account: c.acc('131'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * M),
          tax: 'VAT-10-OUT',
          account: c.acc('5113'),
        },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** An entry: [account, debit less credit in millions], with its links. */
  const entry = async (
    date: string,
    lines: [account: string, amount: number][],
    bills: Any[] = []
  ) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: lines.map(([account, amount]) => ({
        account: c.acc(account),
        debit: fyo.pesa(amount > 0 ? amount * M : 0),
        credit: fyo.pesa(amount < 0 ? -amount * M : 0),
      })),
      links: bills.map((b) => ({
        linkedType: 'PurchaseInvoice',
        linkedName: b.name,
      })),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** The VAT of the tax calendar by period, in millions; a credit below 0. */
  const calendar = async (asOf: string) => {
    const got = JSON.parse(
      JSON.stringify(
        await taxCalendar({ fyo } as Any, { horizon: '13weeks', asOf } as Any)
      )
    );
    const item = (period: string) =>
      [...got.obligations, ...got.credits].find(
        (o: Any) => o.id === `vn-vat-${period}`
      );
    return {
      due: (period: string) => Number(item(period)?.amount ?? 0) / M,
      source: (period: string) => String(item(period)?.source),
      ask: (period: string) => (item(period)?.ask ?? []) as string[],
      issue: (code: string) => got.issues.find((i: Any) => i.code === code),
      tie: got.ties.find((x: Any) => x.queue === 'vn-vat'),
    };
  };
  const line25 = async (period = '2026-08') => {
    const ret = (await invokeAgentTool(fyo, 'get_vat_return', { period }))
      .result as Any;
    return Number(ret.indicators.find((x: Any) => x.id === '25').value) / M;
  };
  return {
    ...c,
    ...{
      today,
      buy,
      giveBack,
      send,
      answer,
      line25,
      read,
      sell,
      entry,
      calendar,
    },
  };
};
