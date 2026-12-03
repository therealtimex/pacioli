/**
 * Pacioli (#24; #52 moved here from reports/in/gstRegister.ts so the core's
 * export guards read the same heads as the register): the GST head of a tax
 * account, by its own name or its nearest ancestor's: `IGST`, `CGST`,
 * `SGST` or `UTGST`, `Cess` (as words). Other tax accounts are no head.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export type GstHead = 'igst' | 'cgst' | 'sgst' | 'cess';
export const GST_HEADS: readonly GstHead[] = ['igst', 'cgst', 'sgst', 'cess'];

const WORDS: [GstHead, RegExp][] = [
  ['igst', /\bIGST\b/],
  ['cgst', /\bCGST\b/],
  ['sgst', /\b(SGST|UTGST)\b/],
  ['cess', /\bcess\b/i],
];

/** The tax head of an account, by its own name or its nearest ancestor's. */
export function gstHeadOf(
  name: string,
  parentOf: Map<string, string | null>
): GstHead | null {
  const seen = new Set<string>();
  for (let a: string | null | undefined = name; a; a = parentOf.get(a)) {
    if (seen.has(a)) break;
    seen.add(a);
    for (const [head, re] of WORDS) {
      if (re.test(a)) return head;
    }
  }
  return null;
}

/** The chart's ledger accounts that are a GST head, with their head. */
export async function gstHeadMap(fyo: Fyo): Promise<Map<string, GstHead>> {
  const chart = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'isGroup'],
  })) as { name: string; parentAccount: string | null; isGroup: unknown }[];
  const parentOf = new Map(chart.map((a) => [a.name, a.parentAccount]));
  const headOf = new Map<string, GstHead>();
  for (const a of chart) {
    if (a.isGroup) continue;
    const head = gstHeadOf(a.name, parentOf);
    if (head) headOf.set(a.name, head);
  }
  return headOf;
}
