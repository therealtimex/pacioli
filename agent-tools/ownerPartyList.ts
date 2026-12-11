/**
 * agent r208 (Product/UX r156 S3-3): the company's party names for the
 * owner's suggestions (the S corporation's shareholders, a partnership's
 * partners), read on GET /api/approvals/settings?parties=<text>. Names only:
 * no role, balance, tax id or contact. Matched case-insensitively anywhere
 * in the name, sorted, at most PARTY_LIST_LIMIT; `truncated` says more
 * match.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const PARTY_LIST_LIMIT = 50;

export async function ownerPartyList(
  fyo: Fyo,
  text: string
): Promise<{ names: string[]; truncated: boolean }> {
  const want = text.trim().toLocaleLowerCase();
  const all = (
    (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name'],
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => !want || n.toLocaleLowerCase().includes(want))
    .sort((a, b) => a.localeCompare(b));
  return {
    names: all.slice(0, PARTY_LIST_LIMIT),
    truncated: all.length > PARTY_LIST_LIMIT,
  };
}
