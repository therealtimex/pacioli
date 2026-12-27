/**
 * The title above the decision (agent-tools/goodsBackNote.ts): a bill that has
 * goods that went back (issue 364), whether a debit note at another price is
 * for the same goods (issue 379), what stays after it, or its cancel (issue
 * 380).
 */
import type { GoodsBack } from './view';

export const goodsBackAbove = (...notes: GoodsBack[]): string =>
  notes.some((n) => n.kind === 'bill')
    ? 'goodsBack.above'
    : notes.every((n) => n.kind === 'cancel')
    ? 'goodsBack.aboveCancel'
    : notes.every((n) => n.stays && !n.waiting)
    ? 'goodsBack.aboveStays'
    : 'goodsBack.aboveSame';
