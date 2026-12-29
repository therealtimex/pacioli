/**
 * A return that the owner recorded as filed, beside a notice that an earlier
 * version showed other figures for it: the record says what was filed, so
 * nobody has to guess it from a version.
 */
import type { Units } from '../decimal';
import { ZERO } from '../decimal';
import { FiledRow, filedNet, lineOr0 } from './filedReturns';

/** The figures that decide what a return comes to. */
export interface NetFigures {
  /** [22], and [36]: the VAT of the period itself. */
  v22: Units;
  v36: Units;
}

export type RecordedAs =
  /** With what Pacioli shows now, and not what the version showed. */
  | 'now'
  /** With what the version showed. */
  | 'before'
  | 'other'
  /** Both come to the same, which is what was filed. */
  | 'same'
  /** Both come to the same, and something else was filed. */
  | null;

/** To pay, or below zero to carry on; [37] to [39a] as they were filed. */
const netOf = (row: FiledRow, f: NetFigures, v39a: Units): Units =>
  f.v36 - f.v22 - v39a + lineOr0(row, '37') - lineOr0(row, '38');

export function recordedAs(
  row: FiledRow,
  before: NetFigures,
  now: NetFigures,
  v39a: Units = ZERO
): RecordedAs {
  const filed = filedNet(row);
  const [was, is] = [netOf(row, before, v39a), netOf(row, now, v39a)];
  if (was === is) return filed === is ? 'same' : null;
  return filed === is ? 'now' : filed === was ? 'before' : 'other';
}

/** Said in place of "ask the owner what they filed". */
export interface RecordedBeside {
  as: 'before' | 'other';
  filed: { 40: string; 43: string };
  now: { 40: string; 43: string };
}

export const recordedWords = ({ filed, now }: RecordedBeside) =>
  `The owner recorded this return as filed, with ${filed[40]} in [40] and ${filed[43]} in [43]; Pacioli has ${now[40]} and ${now[43]} now.`;
