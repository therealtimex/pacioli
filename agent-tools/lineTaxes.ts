/**
 * Issue 256: `lineTaxes`, a tax stated per line on a tool that drafts an
 * invoice from another document and so takes no lines of its own. Nothing
 * here knows what the invoice is drafted from: the caller gives its lines.
 *
 * - `lineTaxesSpec`: the input.
 * - `lineTaxIssues`: each stated tax checked as any invoice line's is
 *   (tools/invoices.ts lineTaxIssue), on its own field.
 * - `viaLineTaxes`: the core's refusals of a line's tax
 *   (models/baseModels/Tax/counterpartTax.ts), on the input that fixes them.
 */
import type { Fyo } from 'fyo';
import { SgGstError } from 'models/baseModels/Invoice/singaporeInvoice';
import {
  LineTaxNeededError,
  StatedLineTax,
} from 'models/baseModels/Tax/counterpartTax';
import { AgentToolError, FieldIssue, fieldError } from './errors';
import { s } from './spec';
import { lineTaxIssue } from './tools/invoices';

/** `linesFrom`: which lines are counted, in the caller's words. */
export const lineTaxesSpec = (linesFrom: string) =>
  s.optional(
    s.array(
      s.object({
        line: s.int({
          min: 1,
          max: 10000,
          description: `The invoice's line, from 1: ${linesFrom}. A refusal and the answer name each with its item.`,
        }),
        tax: s.nullable(
          s.string({
            max: 200,
            description:
              "The tax template's name (get_company_context.taxTemplates), or null for no tax (refused when the item has a default template).",
          })
        ),
      }),
      {
        description:
          "Issue 256: a tax for a line, used instead of the item's. A line left out keeps the item's, or takes its counterpart for this side.",
      }
    )
  );

export async function lineTaxIssues(
  fyo: Fyo,
  items: readonly string[],
  stated: readonly StatedLineTax[],
  invoice: Parameters<typeof lineTaxIssue>[4]
): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  const seen = new Set<number>();
  for (const [i, { line, tax }] of stated.entries()) {
    const item = items[line - 1];
    if (item === undefined || seen.has(line)) {
      issues.push({
        field: `lineTaxes[${i}].line`,
        message:
          item === undefined
            ? `there is no line ${line}: the invoice has ${items.length}`
            : `line ${line} is named twice; give each line one tax`,
      });
      continue;
    }
    seen.add(line);
    const issue = await lineTaxIssue(
      fyo,
      `lineTaxes[${i}].tax`,
      item,
      tax,
      invoice
    );
    if (issue) issues.push(issue);
  }
  return issues;
}

export async function viaLineTaxes<T>(
  fn: () => Promise<T>,
  stated: readonly StatedLineTax[]
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof LineTaxNeededError) {
      const { lines } = error;
      const at = stated.findIndex((l) =>
        lines.some((n) => n.statedTax && n.line === l.line)
      );
      throw new AgentToolError(
        error.code === 'SG_GST_CODE_OTHER_SIDE'
          ? 'VALIDATION_ERROR'
          : 'BUSINESS_RULE_VIOLATION',
        error.message,
        {
          coreError: error.name,
          coreCode: error.code,
          reason: 'LINE_TAX_NEEDED',
          field: at < 0 ? 'lineTaxes' : `lineTaxes[${at}].tax`,
          lines: error.lines,
        }
      );
    }
    // The save's own refusal of a stated code (SR with no GST number).
    if (error instanceof SgGstError) {
      const line = Number(/^items\[(\d+)\]/.exec(error.field)?.[1] ?? -1) + 1;
      const at = stated.findIndex((l) => l.line === line);
      if (at >= 0)
        throw fieldError(
          `lineTaxes[${at}].tax`,
          error.message,
          'VALIDATION_ERROR',
          {
            coreError: error.name,
            coreCode: error.code,
            reason: error.code,
            tax: error.tax,
          }
        );
    }
    throw error;
  }
}
