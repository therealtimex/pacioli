/**
 * Task al1 (#255): which accounts hold costs paid in advance, or income
 * received in advance (pure; no reads). An account with a balance and no
 * allocation schedule is named only when this says it is one of them.
 *
 * - **The root decides the kind:** only an Asset account holds costs in
 *   advance, only a Liability account income in advance.
 * - **Vietnam (Circulars 133 and 99) goes by code,** 242 and 3387 and what is
 *   under them, so a renamed account is still found. It is tied to those
 *   charts, not to the country: on the cooperatives' chart 242 also holds
 *   construction in progress.
 * - **Every other chart goes by name,** without the number: 1200 means
 *   something else on another company's chart. The names are the verified
 *   charts' own (finance-architect's reading of the list, 2026-12-22), and
 *   plain English ones, as most charts have none and a company adds its own.
 * - **Left out:** tax, deposits, guarantees and cards; customers' and
 *   suppliers' advances; accrued income and costs.
 */
export type AdvanceKind = 'Prepaid Expense' | 'Deferred Revenue';

export interface AdvanceChartRow {
  name: string;
  accountNumber?: string | null;
  parentAccount?: string | null;
  rootType: string;
  accountType?: string | null;
  isGroup: boolean;
}

const VN_CODE = { Asset: '242', Liability: '3387' } as const;

/** Names a company gives such an account itself, on any chart. */
const PLAIN = {
  Asset: /^pre-?(paid|payments?)\b/,
  Liability: /^(deferred|unearned) (revenue|income)\b/,
} as const;

/** The verified charts' own accounts. */
const ACCOUNTS = {
  Asset: [
    "charges constatées d'avance", // fr 486
    "frais d'émission des emprunts", // fr 4816
    'paid expenses for next fiscal year', // ch 1300
    'vooruitbetaalde kosten', // nl
    'seguro pagado anticipadamente', // gt
    'cargos diferidos', // gt; Mexico's is a group, so it never matches
  ],
  Liability: [
    "produits constatés d'avance", // fr 487
    'accrued income for next year', // ch 2301
    'befolyt, elszámolt bevételek elhatárolása', // hu 4811
    "revenus perçus d'avance", // ca
    'vooruit ontvangen bedr.', // nl
  ],
} as const;

/** The verified charts' groups: every account under them. */
const GROUPS = {
  Asset: [
    'prepayments', // ae
    "frais payés d'avance", // ca
    'költségek, ráfordítások aktív időbeli elhatárolása', // hu 392
    'biaya di bayar di muka', // id
    'gastos prepagados operativos', // mx
  ],
  Liability: ['pendapatan di terima di muka'], // id
} as const;

/** Under such a group or name, but not spread over months. */
const NOT_ADVANCE =
  /\b(tax|taxes|vat|gst|hst|pst|qst|deposits?|guarantees?|cards?|impuestos?)\b|^dp penjualan/;

/** The chart's own name, without its number, to compare. */
export function plainName(name: string, number?: string | null): string {
  let n = name.trim();
  if (number && n.endsWith(` - ${number}`))
    n = n.slice(0, -(number.length + 3));
  return n
    .replace(/^\d[\d.]*\s*(-|\.)?\s*/, '')
    .replace(/[’‘]/g, "'")
    .trim()
    .toLowerCase();
}

/** The accounts of either kind on a chart, leaves only. */
export function advanceAccounts(
  chart: AdvanceChartRow[],
  vietnamCodes: boolean
): Map<string, AdvanceKind> {
  const byName = new Map(chart.map((a) => [a.name, a]));
  const chainOf = (a: AdvanceChartRow) => {
    const chain: AdvanceChartRow[] = [];
    let at: AdvanceChartRow | undefined = a;
    while (at && !chain.includes(at)) {
      chain.push(at);
      at = at.parentAccount ? byName.get(at.parentAccount) : undefined;
    }
    return chain;
  };
  const isOne = (a: AdvanceChartRow, root: 'Asset' | 'Liability') => {
    const chain = chainOf(a);
    if (vietnamCodes) {
      const code = chain.find((x) => x.accountNumber)?.accountNumber;
      if (code?.startsWith(VN_CODE[root])) return true;
    }
    const names = chain.map((x) => plainName(x.name, x.accountNumber));
    if (NOT_ADVANCE.test(names[0])) return false;
    return (
      PLAIN[root].test(names[0]) ||
      (ACCOUNTS[root] as readonly string[]).includes(names[0]) ||
      names
        .slice(1)
        .some((n) => (GROUPS[root] as readonly string[]).includes(n))
    );
  };
  const out = new Map<string, AdvanceKind>();
  for (const a of chart) {
    if (a.isGroup || a.accountType) continue;
    if (a.rootType !== 'Asset' && a.rootType !== 'Liability') continue;
    if (isOne(a, a.rootType))
      out.set(
        a.name,
        a.rootType === 'Asset' ? 'Prepaid Expense' : 'Deferred Revenue'
      );
  }
  return out;
}
