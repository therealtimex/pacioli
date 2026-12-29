/**
 * The short words about an invoice with more than its order has left: in the
 * notice's title and above the decision. "May" where it hangs on what a credit
 * note was for, as the notice only asks then (agent-tools/moreThanLeft.ts).
 */
import type { MoreThanLeft } from './view';

const isAsked = (notes: MoreThanLeft[]) =>
  notes.every((n) => n.goods.every((g) => g.notes ?? g.undoing));
export const moreThanLeftTitle = (notes: MoreThanLeft[]) =>
  isAsked(notes) ? 'moreThanLeft.titleMaybe' : 'moreThanLeft.title';
export const moreThanLeftAbove = (notes: MoreThanLeft[]) =>
  isAsked(notes) ? 'moreThanLeft.aboveMaybe' : 'moreThanLeft.above';
