/**
 * Statutory forms (#32, #27): list_statutory_forms and get_statutory_form.
 *
 * The forms are data in the regional packs (regional/forms), evaluated by
 * one engine (agent-tools/forms/engine.ts) from the trial balance and the
 * statement tools. A form that is still `preview` says so in its result and
 * on its CSV's first line.
 */
import { Fyo } from 'fyo';
import { findForm, STATUTORY_FORMS } from 'regional/forms';
import type { FormDefinition } from 'regional/forms/types';
import { fieldError } from '../errors';
import { evaluateForm, EvaluatedForm } from '../forms/engine';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { csvLine } from './vnReports';

export const STATUTORY_FORM_CSV_LAYOUT = [
  '<title: the form name, and "preview" while it is one>',
  '<the date or period, and the currency>',
  '<header: label, code, note, one column per form column, in the form language>',
  '<one row per line: label, code, note, the amounts>',
] as const;

async function applies(fyo: Fyo, def: FormDefinition): Promise<boolean> {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (def.appliesTo.country && def.appliesTo.country !== country) return false;
  for (const name of def.appliesTo.accountNames ?? []) {
    if (!(await fyo.db.exists('Account', name))) return false;
  }
  for (const code of def.appliesTo.accountCodes ?? []) {
    const rows = await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: code },
    });
    if (!rows.length) return false;
  }
  return true;
}

export const listStatutoryFormsTool: ReadTool = {
  name: 'list_statutory_forms',
  kind: 'read',
  description:
    'The statutory forms the regional packs define (e.g. Vietnam\'s B01a-DNN and B02-DNN under Circular 133, India\'s Schedule III balance sheet and statement of profit and loss): id, name in the local language and English, the rule it follows, kind ("position": at a date, give asOf; "period": give fromDate and toDate), columns, status ("preview" until a local accountant has reviewed the mapping, with the note), the ties it checks (`checks`: id, label, the two lines), and whether it applies to this company (its country and chart). Read one with get_statutory_form.',
  input: s.object({}),
  async run(ctx) {
    const forms = [];
    for (const def of STATUTORY_FORMS) {
      forms.push({
        id: def.id,
        country: def.country,
        name: def.name,
        basis: def.basis,
        kind: def.kind,
        columns: def.columns.map((c) => ({
          key: c,
          label: def.columnLabels[c],
        })),
        status: def.status,
        statusNote: def.statusNote ?? null,
        checks: (def.checks ?? []).map((c) => ({
          id: c.id,
          label: c.label,
          lines: c.lines,
        })),
        applies: await applies(ctx.fyo, def),
      });
    }
    return { count: forms.length, forms };
  },
};

const formInput = s.object({
  form: s.string({
    max: 100,
    description: 'The form id, e.g. "VN-B01a-DNN" (see list_statutory_forms).',
  }),
  asOf: s.optional(s.date('A position form: the date (inclusive).')),
  fromDate: s.optional(s.date('A period form: the first day (inclusive).')),
  toDate: s.optional(
    s.date(
      'A period form: the last day (inclusive); at most a year after fromDate when the form has a comparative column.'
    )
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default): the lines with their sources. "csv": the form in its own layout and language in `csv`, instead of `lines`.'
    )
  ),
});

export function formCsv(def: FormDefinition, out: EvaluatedForm): string {
  const when = out.columns
    .map((c) => {
      const range =
        'date' in c ? c.date : `${String(c.fromDate)}..${String(c.toDate)}`;
      return `${c.label?.local ?? c.key}: ${String(range)}`;
    })
    .join('; ');
  const lines = [
    csvLine([
      `${def.name.local}${
        def.status === 'preview'
          ? ' (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)'
          : ''
      }`,
    ]),
    csvLine([`${when}; ${out.currency}`]),
    csvLine([
      def.csvHeaders.label,
      def.csvHeaders.code,
      def.csvHeaders.note,
      ...out.columns.map((c) => c.label?.local ?? c.key),
    ]),
    ...out.lines.map((l) =>
      csvLine([
        l.label.local,
        l.code,
        l.note ?? '',
        ...out.columns.map((c) =>
          l.source.kind === 'none' ? '' : l.amounts[c.key]
        ),
      ])
    ),
  ];
  return `${lines.join('\n')}\n`;
}

export const getStatutoryFormTool: ReadTool = {
  name: 'get_statutory_form',
  kind: 'read',
  description:
    'Evaluate a statutory form (list_statutory_forms) from the live ledger: for a position form give asOf, for a period form fromDate and toDate. Its columns follow the form (Vietnam B01a: Số cuối năm at asOf, Số đầu năm at the previous fiscal year\'s end; B02: Năm nay, Năm trước = the same dates a year earlier). Every line has its code, labels (local and English), note, the amount per column, its `source` as the form defines it (accounts by code with a measure and side, a formula over other lines, a statement tool\'s figure, or none with the reason), and `trace`: per column, the accounts (and parties) and amounts it was built from, so an accountant can check the mapping. Account figures come from get_trial_balance (live rows, company currency; by party for accounts split by sign; without closing entries for a period form that says so), statement figures from the statement tools. `checks` holds the ties the form declares (e.g. B01a 200 = 500: total assets = total sources), each with `ties` (every column), `difference` (lines[0] − lines[1], current column) and `byColumn`; a page shows them as they are, and a check that does not tie points at `leftOut` or `coverage`. `coverage` lists the chart accounts no line takes (`unmapped`), takes twice on the same side (`overlapping`) or on one side only (`oneSided`); `leftOut` the unmapped ones with figures in a column. `form.status` is "preview" until a local accountant has reviewed it. format "csv": the form in its own layout and language.',
  input: formInput,
  async run(ctx, args: InferShape<typeof formInput.shape>) {
    const def = findForm(args.form);
    if (!def) {
      throw fieldError(
        'form',
        `unknown form "${args.form}"; one of ${STATUTORY_FORMS.map(
          (f) => f.id
        ).join(', ')}`,
        'NOT_FOUND'
      );
    }
    if (def.kind === 'position' && (args.fromDate || args.toDate)) {
      throw fieldError(
        'fromDate',
        `${def.id} is at a date: give asOf, not fromDate/toDate`
      );
    }
    if (def.kind === 'period' && args.asOf) {
      throw fieldError(
        'asOf',
        `${def.id} is for a period: give fromDate and toDate, not asOf`
      );
    }
    const formArgs =
      def.kind === 'position'
        ? { asOf: args.asOf ?? '' }
        : { fromDate: args.fromDate ?? '', toDate: args.toDate ?? '' };
    if (def.kind === 'position' && !args.asOf)
      throw fieldError('asOf', 'is required for this form');
    if (def.kind === 'period' && (!args.fromDate || !args.toDate)) {
      throw fieldError(
        args.fromDate ? 'toDate' : 'fromDate',
        'is required for this form'
      );
    }
    const out = await evaluateForm(ctx, def, formArgs);
    if (args.format !== 'csv') return out;
    const { lines, ...rest } = out;
    return { ...rest, rowCount: lines.length, csv: formCsv(def, out) };
  },
};
