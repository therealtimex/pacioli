/**
 * The title above the decision (agent-tools/goodsBackNote.ts): a bill that has
 * goods that went back (issue 364), whether a debit note at another price is
 * for the same goods (issue 379), what stays after it, or its cancel (issue
 * 380).
 */
import type { GoodsBack } from './view';

/** That sentence in a batch: with the document's name, once. */
export const goodsBackAboveText = (n: GoodsBack, lang: 'en' | 'vi' | 'pl') => {
  const text = n.above?.[lang] ?? n.above?.en ?? '';
  return !n.name || text.includes(n.name) ? text : `${n.name}: ${text}`;
};

export const goodsBackAbove = (...notes: GoodsBack[]): string =>
  notes.some((n) => n.kind === 'bill')
    ? 'goodsBack.above'
    : notes.every((n) => n.kind === 'cancel')
    ? 'goodsBack.aboveCancel'
    : notes.every((n) => n.stays && !n.waiting)
    ? 'goodsBack.aboveStays'
    : 'goodsBack.aboveSame';
