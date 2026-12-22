/**
 * An account's code and lineage from the chart (pure; no reads). Moved from
 * agent-tools/forms/validate.ts by task fa4 (#246), which re-exports them:
 * the forms, the accounting books, the fixed asset register and
 * get_micro_status find an account's code in one way.
 */

/** Each account's lineage: its name, its parent's, … up to the root. */
export function accountLineages(
  chart: { name: string; parentAccount: string | null }[]
): Map<string, string[]> {
  const parent = new Map(chart.map((a) => [a.name, a.parentAccount]));
  const out = new Map<string, string[]>();
  for (const a of chart) {
    const line: string[] = [];
    let cur: string | null | undefined = a.name;
    while (cur && !line.includes(cur)) {
      line.push(cur);
      cur = parent.get(cur);
    }
    out.set(a.name, line);
  }
  return out;
}

/**
 * The account code a form matches each account by: its own `accountNumber`
 * or, for an account without one (e.g. a bank account made under 112 with
 * no code), the code of its nearest numbered ancestor; null when no
 * ancestor has one. Lead core-task r7 item 0 (verifier-2 ui r22): an
 * unnumbered sub-account was unmapped, and B01a went out of balance.
 */
export function formAccountNumbers(
  chart: {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
  }[]
): Map<string, string | null> {
  const byName = new Map(chart.map((a) => [a.name, a]));
  const out = new Map<string, string | null>();
  const resolve = (name: string): string | null => {
    if (out.has(name)) return out.get(name)!;
    const seen = new Set<string>();
    let cur = byName.get(name);
    let found: string | null = null;
    while (cur && !seen.has(cur.name)) {
      seen.add(cur.name);
      if (cur.accountNumber) {
        found = cur.accountNumber;
        break;
      }
      if (out.has(cur.name)) {
        found = out.get(cur.name)!;
        break;
      }
      cur = cur.parentAccount ? byName.get(cur.parentAccount) : undefined;
    }
    for (const n of seen) if (!out.has(n)) out.set(n, found);
    return found;
  };
  for (const a of chart) resolve(a.name);
  return out;
}
