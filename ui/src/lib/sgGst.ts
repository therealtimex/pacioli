/**
 * issue 120 SG4 (Product/UX words-120, "SG4: the GST codes"): Singapore's
 * GST codes on the invoice page.
 *
 * - A sale offers SR, ZR, ES33, ESN33 and OS; a purchase TX, ZP, EP, OP and
 *   NR, each in IRAS's order, then any other template as given. The server
 *   refuses the other side at save as well, for the agent and imports.
 * - Issue 120 SG9a: SRLVG and SRCA-S follow on a sale, ME on a purchase
 *   (Product/UX S4-1: nothing an owner already picks moves). The till
 *   offers no code: a till line takes its item's template.
 * - Issue 120 SG9b: TXCA and TXRC-TS follow ME on a purchase. TXRC-TS is
 *   offered only where the company has the template (the picker lists the
 *   company's templates; setup doesn't make it). Without a GST
 *   registration number either is refused in its own words: the buyer
 *   accounts for the GST, it isn't charged (the verifier's S4-4).
 * - Each code reads "{code} - {description}" ("SR - Standard-rated supplies
 *   (9%)"), in the chart accounts' "{number} - {name}" style; the template's
 *   name stays the bare code.
 * - The server's refusals on a line's tax (details.reason, with the line's
 *   code in details.tax) are said in the owner's language.
 *
 * The code lists are regional/sg.ts's full ones (`SG_GST_SALES_CODES`,
 * `SG_GST_PURCHASE_CODES`); ui/tests/testSgGstUi120 checks they match.
 */

export const SG_SUPPLY_CODES = [
  'SR',
  'ZR',
  'ES33',
  'ESN33',
  'OS',
  'SRLVG',
  'SRCA-S',
] as const;
export const SG_PURCHASE_CODES = [
  'TX',
  'ZP',
  'EP',
  'OP',
  'NR',
  'ME',
  'TXCA',
  'TXRC-TS',
] as const;

/**
 * Issue 120 SG9b: the purchase codes that post output and input tax
 * (regional/sg.ts `SG_TWO_SIDED_CODES`).
 */
export const SG_TWO_SIDED_CODES: readonly string[] = ['TXCA', 'TXRC-TS'];

type Side = 'sales' | 'purchase';
type Translate = (key: string, params?: Record<string, string | number>) => string;

export const isSingapore = (country: string | null | undefined) =>
  country === 'Singapore';

/** The side a name belongs to, if it is one of the 15 codes; else null. */
export function sgGstSide(name: string): Side | null {
  if ((SG_SUPPLY_CODES as readonly string[]).includes(name)) return 'sales';
  if ((SG_PURCHASE_CODES as readonly string[]).includes(name)) {
    return 'purchase';
  }
  return null;
}

/** A Singapore invoice's tax picker: its own side's codes, then the rest. */
export function sgTaxesForSide(names: readonly string[], side: Side): string[] {
  const own: readonly string[] =
    side === 'sales' ? SG_SUPPLY_CODES : SG_PURCHASE_CODES;
  const rank = (n: string) => {
    const i = own.indexOf(n);
    return i < 0 ? own.length : i;
  };
  return names
    .filter((n) => {
      const s = sgGstSide(n);
      return !s || s === side;
    })
    .map((n, i) => ({ n, i, r: rank(n) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.n);
}

/** "SR - Standard-rated supplies (9%)" for a code; any other name as is. */
export function sgGstLabel(name: string, t: Translate): string {
  if (!sgGstSide(name)) return name;
  return t('sgGst.option', { code: name, desc: t(`sgGst.desc.${name}`) });
}

/**
 * The page's words for the server's refusal of a line's code, or null for
 * any other refusal: SG_GST_CODE_OTHER_SIDE (said by the document's side,
 * the other side from the code's) or SG_GST_NOT_REGISTERED.
 */
export function sgGstRefusalWords(
  details: unknown
): { key: string; params: Record<string, string> } | null {
  const d = (details ?? {}) as { reason?: unknown; tax?: unknown };
  if (typeof d.tax !== 'string') return null;
  const side = sgGstSide(d.tax);
  if (!side) return null;
  if (d.reason === 'SG_GST_CODE_OTHER_SIDE') {
    return {
      key:
        side === 'purchase'
          ? 'sgGst.refuse.otherSide.sale'
          : 'sgGst.refuse.otherSide.purchase',
      params: { code: d.tax },
    };
  }
  if (d.reason === 'SG_GST_NOT_REGISTERED') {
    return {
      key: SG_TWO_SIDED_CODES.includes(d.tax)
        ? 'sgGst.refuse.notRegisteredTwoSided'
        : 'sgGst.refuse.notRegistered',
      params: { code: d.tax },
    };
  }
  return null;
}
