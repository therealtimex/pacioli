/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: recording a filed VAT return as the page does, for the specs.
 * Amounts in million đồng.
 */
import { handleApprovalsRequest } from '../approverHttp';
import { vatFiledPage } from '../vat/setVatFiled';
import { company } from './carCompany381';
import { Any, TOKEN } from './vatCompany287';

const M = 1e6;
export type Company = Awaited<ReturnType<typeof company>>;

export const save = async (c: Company, vatFiled: Any, more: Any = {}) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        vatFiled,
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'test',
        ...more,
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;

/** From million đồng, whole. */
const dong = (v: number) => String(Math.round(v * M));

/** [40] and [43] of Pacioli's own, beside the figures typed. */
const shownFor = (page: Any, f: Record<string, number>) => {
  const net = Number(page.now.net) / M + (f['37'] ?? 0) - (f['38'] ?? 0);
  return {
    '40': dong(Math.max(net, 0) - (f['40b'] ?? 0)),
    '43': dong(Math.max(-net, 0) - (f['42'] ?? 0)),
  };
};

/** Files with these figures, as the page would. */
export const file = async (
  c: Company,
  period: string,
  f: Record<string, number>,
  more: Any = {}
) => {
  const page = (await vatFiledPage(c.fyo, period)) as Any;
  return save(c, {
    period,
    kind: 'first',
    filedOn: page.dueOn ?? page.today,
    figures: Object.fromEntries(
      Object.entries(f).map(([k, v]) => [k, dong(v)])
    ),
    ...(page.now ? { shown: shownFor(page, f) } : {}),
    ...more,
  });
};

export const customs = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['1331', vat],
    ['1121', -vat],
    ['33312', -vat],
    ['33312', vat],
  ]);

export const pay = (c: Company, date: string, vat: number) =>
  c.entry(date, [
    ['33311', vat],
    ['1121', -vat],
  ]);
