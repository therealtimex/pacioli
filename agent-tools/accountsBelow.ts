import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

/**
 * The accounts numbered with one of `codes`, and those under them: a
 * company's own sub-account may have no number. One with a number is what its
 * number says, wherever it is. `except`: the same for codes
 * to leave out.
 */
export async function accountsBelow(
  fyo: Fyo,
  codes: string[],
  { except = [], rootType }: { except?: string[]; rootType?: string } = {}
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'accountNumber', 'rootType'],
  })) as {
    name: string;
    parentAccount?: string | null;
    accountNumber?: string | null;
    rootType?: string | null;
  }[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const isBelow = (name: string, of: string[]) => {
    const seen = new Set<string>();
    let at = byName.get(name);
    while (at && !seen.has(at.name)) {
      seen.add(at.name);
      const number = String(at.accountNumber ?? '');
      if (number) return of.some((code) => number.startsWith(code));
      at = byName.get(at.parentAccount ?? '');
    }
    return false;
  };
  return new Set(
    rows
      .filter(
        (r) =>
          (!rootType || r.rootType === rootType) &&
          isBelow(r.name, codes) &&
          !isBelow(r.name, except)
      )
      .map((r) => r.name)
  );
}
