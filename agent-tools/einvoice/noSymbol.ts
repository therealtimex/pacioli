/**
 * agent r207b (#114; tools-dev's probe, an S2: e-invoicing on with no
 * series; Product/UX words-r207): request_approval refuses a sales invoice,
 * or a credit note's adjusting e-invoice, whose e-invoice block **as it
 * would be signed now** (`currentEInvoiceBlock`, not the draft's stored
 * snapshot: setting the series and asking again then works without a
 * save) makes no symbol. Read the same way as the sweep's `no-symbol` hold
 * (tools r156's heldIssuesOf), so an approval is never spent on an invoice
 * that can't be issued. A series stored with its year (before core r113)
 * makes a symbol for the invoice's own year: not refused.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { currentEInvoiceBlock } from 'models/einvoice/einvoiceBlock';
import { SymbolIssue, symbolIssueSentences } from 'models/einvoice/symbol';
import { AgentToolError } from '../errors';
import { HeldIssue, heldIssuesOf } from './issues';

const SYMBOL_RULE =
  'Circular 91/2026 Art. 4: a one-digit template, then the series with the invoice’s year';
const SETTINGS = 'in Settings, under E-invoices (Vietnam)';

/** The fault in words, and what the owner sets. */
function faultOf(
  issues: HeldIssue[],
  template: string | null,
  series: string | null
): { fault: string; fix: string } {
  const noSeries = issues.includes('seriesMissing');
  const noTemplate = issues.includes('templateMissing');
  if (noSeries && noTemplate)
    return {
      fault: `no template (mẫu số) or series (ký hiệu) is set, so it has no symbol (${SYMBOL_RULE})`,
      fix: 'sets both',
    };
  if (noSeries)
    return {
      fault: `no series (ký hiệu) is set, so it has no symbol (${SYMBOL_RULE})`,
      fix: 'sets the series',
    };
  if (noTemplate && issues.length === 1)
    return {
      fault: `no template (mẫu số) is set, so it has no symbol (${SYMBOL_RULE})`,
      fix: 'sets the template',
    };
  // A held `seriesYear` comes only from a block signed before core r113;
  // one built now carries its symbol, so it never reaches here (verifier
  // r156 S4): only core's pair faults are worded.
  // core r116c: a letter fault quotes the series.
  const why = symbolIssueSentences(
    issues.filter((i): i is SymbolIssue => i !== 'seriesYear'),
    series
  );
  return {
    // Product/UX r207 S4-1: lower case after the colon.
    fault: `its template ${template ?? '(none)'} and series ${
      series ?? '(none)'
    } don’t make a symbol: ${why.charAt(0).toLowerCase()}${why.slice(
      1
    )}`.replace(/\.$/, ''),
    fix: 'corrects them',
  };
}

export async function assertEInvoiceSymbol(fyo: Fyo, doc: Doc): Promise<void> {
  const block = await currentEInvoiceBlock(fyo, doc);
  if (!block) return;
  const issues = heldIssuesOf(JSON.stringify(block), doc.date);
  if (!issues.length) return;
  const name = String(doc.name);
  const credit = block.kind === 'adjusting';
  // Product/UX r207 S4-2: "e-invoice" once, and one apostrophe.
  const what = credit
    ? `Credit note ${name}’s adjusting e-invoice would be issued`
    : `Sales invoice ${name} would be issued as an e-invoice`;
  const { fault, fix } = faultOf(issues, block.template, block.series);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what}, but ${fault}. It can’t be issued as it stands, so an approval now would do nothing: the owner ${fix} ${SETTINGS}; then ask for approval again. Nothing was sent for approval.`,
    {
      field: 'name',
      reason: 'EINVOICE_NO_SYMBOL',
      symbolIssues: issues,
      template: block.template,
      series: block.series,
    }
  );
}
