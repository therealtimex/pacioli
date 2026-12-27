/**
 * The title above the decision (agent-tools/goodsBackNote.ts): a bill that has
 * goods that went back (issue 364), or whether a debit note at another price
 * is for the same goods (issue 379).
 */
import type { GoodsBack } from './view';

export const goodsBackAbove = (...notes: GoodsBack[]): string =>
  notes.some((n) => n.kind === 'bill')
    ? 'goodsBack.above'
    : 'goodsBack.aboveSame';
