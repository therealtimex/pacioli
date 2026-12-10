/**
 * tools r150 (verifier-2 r149 S3-1): one table of template/series pairs for
 * Circular 91/2026 Art. 4's symbol rule, run against both copies of it: the
 * server's einvoiceSymbolOf (agent-tools/einvoice/request.ts, in
 * testEInvoiceStatus) and the page's symbolOf (ui/src/lib/einvoices.ts, in
 * ui/tests/testEInvoicesPage). Data only: it imports nothing, so neither
 * spec loads the other side's modules.
 *
 * Each row: template, series, the symbol (null: none), the issues in order
 * (the template's, then the series'), and the series part the page shows
 * (its own six characters; as stored when the pair breaks the rule).
 * Synthetic series (shared rule 9).
 */
export type SymbolCase = [
  template: string | null,
  series: string | null,
  symbol: string | null,
  issues: string[],
  seriesPart: string | null
];

export const SYMBOL_CASES: SymbolCase[] = [
  // Good pairs.
  ['1', 'C26TAA', '1C26TAA', [], 'C26TAA'],
  ['9', 'K26TZZ', '9K26TZZ', [], 'K26TZZ'],
  ['1', '1C26TAA', '1C26TAA', [], 'C26TAA'],
  [' 1 ', ' C26TAA ', '1C26TAA', [], 'C26TAA'],
  // No series: no symbol, nothing to warn of.
  ['1', null, null, [], null],
  ['1', '  ', null, [], null],
  [null, null, null, [], null],
  // The template.
  [null, 'C26TAA', null, ['templateMissing'], 'C26TAA'],
  ['', 'C26TAA', null, ['templateMissing'], 'C26TAA'],
  ['  ', '1C26TAA', null, ['templateMissing'], '1C26TAA'],
  ['0', 'C26TAA', null, ['template'], 'C26TAA'],
  ['12', 'C26TAA', null, ['template'], 'C26TAA'],
  ['01', 'C26TAA', null, ['template'], 'C26TAA'],
  ['A', 'C26TAA', null, ['template'], 'C26TAA'],
  ['١', 'C26TAA', null, ['template'], 'C26TAA'],
  // Seven characters beginning with another digit.
  ['2', '1C26TAA', null, ['templateDigit'], '1C26TAA'],
  ['1', '0C26TAA', null, ['seriesLength'], '0C26TAA'],
  // The series' length.
  ['1', 'C26TA', null, ['seriesLength'], 'C26TA'],
  ['1', 'C26TAAX', null, ['seriesLength'], 'C26TAAX'],
  ['1', '11C26TAA', null, ['seriesLength'], '11C26TAA'],
  // Two faults: both named, the template's first.
  ['01', 'C26TA', null, ['template', 'seriesLength'], 'C26TA'],
  [null, 'C26TAAX', null, ['templateMissing', 'seriesLength'], 'C26TAAX'],
  // A wrong template isn't compared with a series' first digit.
  ['12', '2C26TAA', null, ['template'], '2C26TAA'],
];
