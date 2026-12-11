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
import { SYMBOL_ISSUE_TEXT, SymbolIssue } from 'models/einvoice/symbol';
import { AgentToolError } from '../errors';
import { HeldIssue, heldIssuesOf } from './issues';

const ART4 =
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
      fault: `no template (mẫu số) or series (ký hiệu) is set, so it has no symbol (${ART4})`,
      fix: 'sets both',
    };
  if (noSeries)
    return {
      fault: `no series (ký hiệu) is set, so it has no symbol (${ART4})`,
      fix: 'sets the series',
    };
  if (noTemplate && issues.length === 1)
    return {
      fault: `no template (mẫu số) is set, so it has no symbol (${ART4})`,
      fix: 'sets the template',
    };
  const why = issues
    .filter((i): i is SymbolIssue => i !== 'seriesYear')
    .map((i) => SYMBOL_ISSUE_TEXT[i])
    .join(' ');
  return {
    fault: `its template ${template ?? '(none)'} and series ${
      series ?? '(none)'
    } don’t make a symbol: ${
      why || `the series names another year than the invoice’s date (${ART4}).`
    }`.replace(/\.$/, ''),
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
  const what = credit
    ? `Credit note ${name}'s adjusting e-invoice`
    : `Sales invoice ${name}`;
  const { fault, fix } = faultOf(issues, block.template, block.series);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} would be issued as an e-invoice, but ${fault}. It can’t be issued as it stands, so an approval now would be spent on nothing: the owner ${fix} ${SETTINGS}; then ask for approval again. Nothing was sent for approval.`,
    {
      field: 'name',
      reason: 'EINVOICE_NO_SYMBOL',
      symbolIssues: issues,
      template: block.template,
      series: block.series,
    }
  );
}
