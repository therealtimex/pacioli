/**
 * Issues 256 and 258: `lineTaxes`, a tax stated per line on a tool that
 * drafts an invoice from another document and so takes no lines of its own.
 * Nothing here knows what it is drafted from: the caller gives its lines.
 *
 * - `lineTaxesSpec`: the input.
 * - `lineTaxIssues`: each stated tax checked as any invoice line's is
 *   (tools/invoices.ts lineTaxIssue), on its own field.
 * - `checkLinesOf`: the same as the core's `checkLines` (orders, quotes).
 * - `viaLineTaxes`: the core's refusals of a line's tax
 *   (models/baseModels/Tax/counterpartTax.ts), on the input that fixes them.
 */
import type { Fyo } from 'fyo';
import { SgGstError } from 'models/baseModels/Invoice/singaporeInvoice';
import { LineTaxNeededError } from 'models/baseModels/Tax/counterpartTax';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { countsAsExempt } from './taxExemption';
import type { SaleDay } from 'models/regionalModels/vn/deliveryDay';
import {
  AgentToolError,
  FieldIssue,
  fieldError,
  validationError,
} from './errors';
import { s } from './spec';
import { lineTaxIssue, saleOf } from './tools/invoices';

/**
 * `linesFrom`: which lines are counted, in the caller's words; `leftOut`:
 * what a line with no tax stated does.
 */
export const lineTaxesSpec = (linesFrom: string, leftOut = 'keeps it') =>
  s.optional(
    s.array(
      s.object({
        line: s.int({
          min: 1,
          max: 10000,
          description: `The invoice's line, from 1: ${linesFrom}. A refusal names each with its item.`,
        }),
        tax: s.nullable(
          s.string({
            max: 200,
            description:
              "The tax template's name (get_company_context.taxTemplates), or null for no tax. Refused when the item has a default template, but for one case, in the United States: on a sale that counts as exempt from sales tax, null is right for a line that the Human said the customer's certificate covers. Only a person can then approve the sale (a Delegate can't).",
          })
        ),
      }),
      {
        description: `A tax for a line, used instead of the source document's or the item's. A line left out ${leftOut}.`,
      }
    )
  );

export async function lineTaxIssues(
  fyo: Fyo,
  items: readonly string[],
  stated: readonly StatedLineTax[],
  invoice?: Parameters<typeof lineTaxIssue>[4],
  /** A sale's date, and a line's day by its index (saleDay). */
  sale?: { date: string; dayOf: (index: number) => Promise<SaleDay> }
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
      invoice,
      sale && saleOf(await sale.dayOf(line - 1), sale.date)
    );
    if (issue) issues.push(issue);
  }
  return issues;
}

/** The core's `checkLines` for these taxes: refuses on their own fields. */
export const checkLinesOf =
  (
    fyo: Fyo,
    stated: readonly StatedLineTax[] | undefined,
    /** A sale's date. */
    saleOn?: string,
    /** Issue 407: its customer. */
    customer?: string
  ) =>
  async (
    items: string[],
    dayOf: (index: number) => Promise<SaleDay>
  ): Promise<void> => {
    // Issue 407: on an exempt sale any line can be without tax.
    if (saleOn && customer && (await countsAsExempt(fyo, customer)))
      stated = (stated ?? []).filter(
        ({ line, tax }) => tax !== null || !items[line - 1]
      );
    const issues = await lineTaxIssues(
      fyo,
      items,
      stated ?? [],
      undefined,
      saleOn ? { date: saleOn, dayOf } : undefined
    );
    if (issues.length) throw validationError(issues);
  };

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
