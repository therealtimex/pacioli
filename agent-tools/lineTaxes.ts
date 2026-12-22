/**
 * `lineTaxes`, a tax stated per line on a tool that drafts an invoice from
 * another document and so takes no lines of its own. Issue 258 needs it as
 * the way out when a line's own tax is the ended 8 % rate; issue 256 (task
 * tx1) builds on the same names.
 */
import type { Fyo } from 'fyo';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { FieldIssue, validationError } from './errors';
import { loadRaw } from './helpers';
import { s } from './spec';

/** `linesFrom`: which lines are counted, in the caller's words. */
export const lineTaxesSpec = (linesFrom: string) =>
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
              "The tax template's name (get_company_context.taxTemplates), or null for no tax (refused when the item has a default template).",
          })
        ),
      }),
      {
        description:
          "A tax for a line, used instead of the source document's or the item's. A line left out keeps it.",
      }
    )
  );

/** Each stated tax checked as any invoice line's is, on its own field. */
export async function lineTaxIssues(
  fyo: Fyo,
  items: readonly string[],
  stated: readonly StatedLineTax[]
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
    const field = `lineTaxes[${i}].tax`;
    if (tax) {
      if (!(await fyo.db.exists('Tax', tax)))
        issues.push({
          field,
          message: `Tax template "${tax}" does not exist; see get_company_context.taxTemplates`,
        });
      continue;
    }
    const row = await loadRaw(fyo, 'Item', item);
    const own =
      (row?.tax as string) ||
      (row?.itemGroup
        ? ((await loadRaw(fyo, 'ItemGroup', row.itemGroup as string))
            ?.tax as string)
        : '');
    if (own)
      issues.push({
        field,
        message: `Item "${item}" carries default tax template "${own}", which the core applies to every line of this item; name a template`,
      });
  }
  return issues;
}

/** The core's `checkLines` for these taxes: refuses on their own fields. */
export const checkLinesOf =
  (fyo: Fyo, stated: readonly StatedLineTax[] | undefined) =>
  async (items: string[]): Promise<void> => {
    const issues = await lineTaxIssues(fyo, items, stated ?? []);
    if (issues.length) throw validationError(issues);
  };
