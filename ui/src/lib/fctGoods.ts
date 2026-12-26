/**
 * issue 382: whether a foreign contractor's goods and services are priced
 * separately, on the Foreign contractors page. The bills are
 * `GET /api/view/contractor-goods?party`, the save `goodsPricedApart` on
 * POST /api/approvals/settings (agent-tools/fct/goodsPricedApart.ts).
 */
import type { FctContractor } from './fctTerms';

export interface GoodsState {
  /** For all their bills; null: nobody has said. */
  apart: boolean | null;
  savedOn: string | null;
  /** Bills with an answer of their own. */
  bills: number;
  /** Bills with VAT on imports that no answer is for. */
  unanswered: number;
}
export interface GoodsLine {
  name: string;
  item: string;
  description: string;
  amount: string;
  imported: boolean;
  named: boolean;
}
export interface GoodsBill {
  bill: string;
  date: string;
  currency: string;
  total: string;
  goods: string;
  apart: boolean | null;
  lines: GoodsLine[];
}
export interface ContractorGoods {
  party: string;
  bills: GoodsBill[];
  more: number;
}

/** "" is no answer: for a bill, as for the contractor's others. */
export type GoodsPick = '' | 'yes' | 'no';
export const pickOf = (apart: boolean | null | undefined): GoodsPick =>
  apart === true ? 'yes' : apart === false ? 'no' : '';
const apartOf = (p: GoodsPick) => (p === '' ? null : p === 'yes');

/** The corporate tax for values that aren't split: the opposite of a yes. */
export const UNSPLIT_LINE = 'servicesWithGoodsUnsplit';
export const isUnsplit = (c: FctContractor) => c.terms.citLine === UNSPLIT_LINE;
/** Rates that are seldom those of services: the owner is asked to check. */
export const ratesInDoubt = (c: FctContractor) =>
  c.vatPercent === 3 || c.terms.citLine === 'goods';

export interface BillPick {
  apart: GoodsPick;
  /** The lines the owner ticked, by row name; imported ones aren't here. */
  goods: string[];
}
export const billPick = (b: GoodsBill): BillPick => ({
  apart: pickOf(b.apart),
  goods: b.lines.filter((l) => l.named && !l.imported).map((l) => l.name),
});

export interface GoodsBody {
  party: string;
  bill?: string;
  apart: boolean | null;
  goods?: string[];
  ratesAreForServices?: boolean;
}
const same = (a: string[], b: string[]) =>
  [...a].sort().join('\n') === [...b].sort().join('\n');

/** What Save sends: the contractor's answer first, then each bill's. */
export function goodsBodies(
  c: FctContractor,
  pick: GoodsPick,
  bills: GoodsBill[],
  picks: Record<string, BillPick>,
  sure: boolean
): GoodsBody[] {
  const rates = sure && ratesInDoubt(c) ? { ratesAreForServices: true } : {};
  const yes = (p: GoodsPick) => (p === 'yes' ? rates : {});
  return [
    ...(pick !== pickOf(c.goods?.apart)
      ? [{ party: c.party, apart: apartOf(pick), ...yes(pick) }]
      : []),
    ...bills.flatMap((b) => {
      const was = billPick(b);
      const now = picks[b.bill] ?? was;
      if (
        now.apart === was.apart &&
        (now.apart !== 'yes' || same(now.goods, was.goods))
      )
        return [];
      return [
        {
          party: c.party,
          bill: b.bill,
          apart: apartOf(now.apart),
          ...(now.apart === 'yes' ? { goods: now.goods } : {}),
          ...yes(now.apart),
        },
      ];
    }),
  ];
}

/** A yes for a bill needs a line that is goods; the first without, or null. */
export const billWithoutGoods = (
  bills: GoodsBill[],
  picks: Record<string, BillPick>
): string | null =>
  bills.find(
    (b) =>
      picks[b.bill]?.apart === 'yes' &&
      !picks[b.bill].goods.length &&
      !b.lines.some((l) => l.imported)
  )?.bill ?? null;
