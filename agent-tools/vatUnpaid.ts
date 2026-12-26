/**
 * What is still unpaid of VAT periods, payments going to the oldest first
 * (core-dev, issue 381). [22] from the books is lower by VAT that is unpaid,
 * and an amount that raised a period's tax was never carried on while that is
 * unpaid. Figures only: the return and the tax calendar bring their own.
 */
import { Units, ZERO } from './decimal';

export interface PeriodVat {
  key: string;
  /** To pay, [40]; below zero or nothing: there is nothing to pay. */
  amount: Units;
}

export function stillUnpaid(
  /** The oldest first, with what was open before them. */
  periods: PeriodVat[],
  paid: Units
): Map<string, Units> {
  let rest = paid > ZERO ? paid : ZERO;
  const out = new Map<string, Units>();
  for (const { key, amount } of periods) {
    const due = amount > ZERO ? amount : ZERO;
    const part = due < rest ? due : rest;
    rest -= part;
    out.set(key, due - part);
  }
  return out;
}
