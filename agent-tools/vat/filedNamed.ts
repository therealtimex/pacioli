/**
 * Issue 427: VAT on sales that Pacioli named and didn't count, such as on an
 * account that isn't below 33311, is added by hand to the return that is
 * filed. Its record then has more VAT than Pacioli's own. Where that is exactly
 * what was named, it is the reason, and no figure was mistyped.
 */
import type { Fyo } from 'fyo';
import { ZERO } from '../decimal';
import { salesVatElsewhere } from '../vatReturnSides';
import { FiledBelow, NamedVat, someOf } from './filedBelow';
import { filedDifference } from './filedReturns';
import type { FiledReturn } from './filedReturns';

/** Of the VAT named beside a recorded return, what its filed figures have. */
export async function namedInFiled(
  fyo: Fyo,
  record: Pick<FiledReturn, 'from' | 'to' | 'last'>,
  /** What is known of its VAT below 33311 (filedBelow.ts). */
  below: FiledBelow | null,
  accounts: { outputs: string[]; inputs: string[] }
): Promise<NamedVat[]> {
  if (below) return below.named;
  const { last } = record;
  const rest = filedDifference(last)?.rest ?? ZERO;
  if (rest === ZERO) return [];
  const named: NamedVat[] = await salesVatElsewhere(
    fyo,
    record,
    new Set([...accounts.outputs, ...accounts.inputs]),
    last.ledgerUpTo
  );
  // All of them first; the owner can also know that one isn't VAT.
  return (
    someOf(named)
      .reverse()
      .find((x) => x.some.length && x.vat === rest)?.some ?? []
  );
}
