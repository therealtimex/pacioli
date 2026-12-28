/**
 * Statutory forms (#32, #27): list_statutory_forms and get_statutory_form.
 *
 * The forms are data in the regional packs (regional/forms), evaluated by
 * one engine (agent-tools/forms/engine.ts) from the trial balance and the
 * statement tools. A form that is still `preview` says so in its result and
 * on its CSV's first line.
 */
import { hasInterestLines } from '../forms/interest';
import { hasRelatedParty } from './interestCap';
import { Fyo } from 'fyo';
import {
  ACCOUNT_TABLE_FORMS,
  ALL_FORM_IDS,
  findAccountTable,
  findForm,
  STATUTORY_FORMS,
} from 'regional/forms';
import type {
  AccountTableDefinition,
  FormDefinition,
} from 'regional/forms/types';
import {
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import { companyToday } from 'models/companyTimeZone';
import { cooperativeStatementNote } from '../cooperativeStatements';
import { withoutNumberNote } from '../forms/withoutNumber';
import { AgentToolError, fieldError } from '../errors';
import {
  AppliesAt,
  hiddenChartType,
  isHiddenChartType,
  notOnHiddenChartWords,
  typeAt,
} from '../hiddenChartRefusal';
import {
  EvaluatedAccountTable,
  evaluateAccountTable,
  TOTAL_CODE,
} from '../forms/accountTable';
import {
  formWhen,
  cashNoticeWords,
  interestWords,
  loansMadeWords,
  missingFromNote,
  printedCell,
} from '../forms/cells';
import { evaluateForm, EvaluatedForm, interimOf } from '../forms/engine';
import { interimPeriodOf, interimPeriodsOf } from '../forms/interim';
import {
  makeTranslator,
  TRANSLATABLE_FORMS,
  translationLines,
} from '../forms/translate';
import type { TranslationInput, TranslationWords } from '../forms/translate';
import { fiscalYearOf } from '../forms/fiscalYear';
import {
  savedWords,
  savedWordsVi,
  savedYearInput,
  SavedYearInput,
} from '../forms/savedRates';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { createHash } from 'crypto';
import { exportFileName, formPrintModel, renderForm } from '../print/formPdf';
import { copyFileName } from '../print/copyStamp';
import { printOptions } from './print';
import { csvLine } from './vnReports';
import { tt132YearsIn } from '../micro';
import { MICRO_REGIMES } from 'regional/vnMicro';

export const STATUTORY_FORM_CSV_LAYOUT = [
  '<title: the form name, and "preview" while it is one>',
  '<the date or period, and the currency>',
  '<header: label, code, note, one column per form column, in the form language>',
  '<one row per line: label, code, note, the amounts>',
] as const;

/**
 * #110: refuses a form not for the company's organization type (Circular
 * 133's forms on a Circular 99 company): its figures would leave out the
 * accounts only that chart has. `what` names what was asked for.
 */
export async function assertFormForCompany(
  fyo: Fyo,
  def: Pick<FormDefinition, 'id' | 'appliesTo'>,
  what = def.id,
  /**
   * task 112b v2 (core-dev's S2): the read's own day (a position form's
   * asOf, a period form's toDate): the type in force then decides. Not
   * given: today's.
   */
  day?: string
): Promise<void> {
  // task 112b: a type that keeps TT133's chart hidden (household, micro).
  if (def.appliesTo.exceptHiddenChart) {
    const hidden = await hiddenChartType(fyo, day);
    if (hidden)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        notOnHiddenChartWords(what, def.id, 'form', hidden),
        {
          field: 'form',
          reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
          form: def.id,
          organizationType: hidden,
        }
      );
  }
  const except = def.appliesTo.exceptOrganizationTypes ?? [];
  const only = def.appliesTo.organizationTypes ?? [];
  if (!except.length && !only.length) return;
  // core-dev's S4: the same day (a tt99 change can't follow a posting, so
  // this is today's type in practice).
  const type = day
    ? await organizationTypeOn(fyo, day)
    : await storedOrganizationType(fyo);
  const refused =
    (type && except.includes(type)) ||
    (only.length > 0 && !(type && only.includes(type)));
  if (!refused) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    type === 'tt99'
      ? `${what}: ${def.id} is a Circular 133 form, and this company keeps its books on Circular 99/2025 (organization type tt99). Read on its chart, it would leave out 521, 641 and the other accounts only Circular 99 has. Read Circular 99's own forms instead: VN-B01-DN, VN-B02-DN and VN-B03-DN, and the notes VN-B09-DN (#110). Nothing was read.`
      : only.includes('tt99')
      ? `${what}: ${
          def.id
        } is a Circular 99/2025 form, for a company on Circular 99 (organization type tt99); this company is ${
          type ?? 'not set'
        }. Read its own forms instead (Circular 133: VN-B01a-DNN, VN-B02-DNN, VN-B03-DNN; #110). Nothing was read.`
      : `${what}: ${def.id} is not for organization type ${
          type ?? 'not set'
        }. Nothing was read.`,
    {
      field: 'form',
      reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
      form: def.id,
      organizationType: type,
    }
  );
}

export async function formApplies(
  fyo: Fyo,
  def: Pick<FormDefinition, 'appliesTo'>,
  at: AppliesAt = {}
): Promise<boolean> {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (def.appliesTo.country && def.appliesTo.country !== country) return false;
  if (
    def.appliesTo.exceptHiddenChart &&
    isHiddenChartType(await typeAt(fyo, at))
  )
    return false;
  const except = def.appliesTo.exceptOrganizationTypes ?? [];
  const only = def.appliesTo.organizationTypes ?? [];
  if (except.length || only.length) {
    const type = await typeAt(fyo, at);
    if (type && except.includes(type)) return false;
    if (only.length && !(type && only.includes(type))) return false;
  }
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

const listFormsInput = s.object({
  asOf: s.optional(
    s.date(
      "agent r191: judge `applies` by the organization type in force on this day (a position form's asOf, or a period's last day), and name it (`asOf`, `organizationType` in the answer). Without it, today's type, and the answer is as before."
    )
  ),
  fromDate: s.optional(
    s.date(
      '#110 (core2 r135): with toDate, the period asked for: an interim statement (`interim`) applies only when it is a quarter of the fiscal year or its first half (`forPeriod`). The type is judged on toDate unless asOf is given.'
    )
  ),
  toDate: s.optional(s.date('#110 (core2 r135): the period’s last day.')),
});

export const listStatutoryFormsTool: ReadTool = {
  name: 'list_statutory_forms',
  kind: 'read',
  description:
    "The statutory forms the regional packs define (e.g. Vietnam's B01a-DNN, B02-DNN, B03-DNN and F01-DNN under Circular 133, India's Schedule III balance sheet and statement of profit and loss): id, name in the local language and English, the rule it follows, kind (\"position\": at a date, give asOf; \"period\": give fromDate and toDate), columns, status (\"preview\" until a local accountant has reviewed the mapping, with the note), the ties it checks (`checks`: id, label, the two lines), and whether it applies to this company (its country and chart; Circular 133's forms don't apply to a company on Circular 99, organization type tt99, #110, nor to a type that keeps that chart hidden underneath and its own circular's books: a household business, organization type household, or a micro-enterprise, micro). #110 (core2 r135): Circular 99's interim statements, the full set (VN-B01a-DN, VN-B02a-DN, VN-B03a-DN), for a tt99 company, carry `interim: true` and, with a day (asOf or toDate), `periods`: that fiscal year's quarters (Q1–Q4, counted from its first day) and its first half (H1), {key, name, fromDate, toDate} (Circular 99, Art. 15(2)); with fromDate and toDate, `forPeriod` says whether that is one of them, and `applies` is false when it isn't. Read one with get_statutory_form.",
  input: listFormsInput,
  async run(ctx, input: InferShape<typeof listFormsInput.shape>) {
    if (!!input.fromDate !== !!input.toDate) {
      throw fieldError(
        input.fromDate ? 'toDate' : 'fromDate',
        'give fromDate and toDate together'
      );
    }
    if (input.fromDate && input.toDate && input.toDate < input.fromDate) {
      throw fieldError(
        'toDate',
        `must be on or after fromDate (${input.fromDate})`
      );
    }
    const dayOf = input.asOf ?? input.toDate;
    const at: AppliesAt = dayOf ? { asOf: dayOf } : {};
    // #110 (core2 r135): the period asked, if any, and the fiscal year's
    // interim periods (on its last day, else today).
    const period =
      input.fromDate && input.toDate
        ? await interimPeriodOf(ctx.fyo, input.fromDate, input.toDate)
        : null;
    const periods = (dayOf ? await interimPeriodsOf(ctx.fyo, dayOf) : []).map(
      (p) => ({
        key: p.key,
        name: p.name,
        fromDate: p.fromDate,
        toDate: p.toDate,
      })
    );
    // Issue 205: whether the list of interest accounts feeds a cap too.
    const interestCap = await hasRelatedParty(
      ctx.fyo,
      '0001-01-01',
      '9999-12-31'
    );
    const entries = new Map<string, Record<string, unknown>>();
    for (const def of STATUTORY_FORMS) {
      const typeApplies = await formApplies(ctx.fyo, def, at);
      const forPeriod = input.fromDate ? !!period : undefined;
      entries.set(def.id, {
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
        applies: typeApplies && (!def.interim || forPeriod !== false),
        // #110 (core2 r135): an interim statement, for a quarter of the
        // fiscal year (the fourth too) or its first half; `forPeriod`
        // when a period was asked, and that fiscal year's `periods`.
        ...(def.interim
          ? {
              interim: true,
              // core2 r136b: the full or the condensed set (Art. 16(1)).
              ...(def.interim.set ? { interimSet: def.interim.set } : {}),
              ...(forPeriod !== undefined ? { forPeriod } : {}),
              ...(dayOf ? { periods } : {}),
            }
          : {}),
        // Issue 205: it has lines for loan interest, read from the accounts
        // the owner ticks; `cap`: a related party, so they feed the cap too.
        ...(hasInterestLines(def)
          ? { loanInterest: { cap: interestCap } }
          : {}),
      });
    }
    // #108: the account tables (F01-DNN): checks compare two columns.
    for (const def of ACCOUNT_TABLE_FORMS) {
      entries.set(def.id, {
        id: def.id,
        country: def.country,
        name: def.name,
        basis: def.basis,
        kind: def.kind,
        layout: 'accountTable',
        columns: def.columns.map((c) => ({
          key: c,
          label: def.columnLabels[c],
        })),
        status: def.status,
        statusNote: def.statusNote ?? null,
        checks: def.checks.map((c) => ({
          id: c.id,
          label: c.label,
          lines: [TOTAL_CODE, TOTAL_CODE],
          columns: c.columns,
        })),
        applies: await formApplies(ctx.fyo, def, at),
      });
    }
    const forms = ALL_FORM_IDS.map((id) => entries.get(id)!);
    const asked = input.fromDate
      ? { fromDate: input.fromDate, toDate: input.toDate }
      : {};
    if (!dayOf) return { count: forms.length, forms };
    return {
      asOf: dayOf,
      ...asked,
      organizationType: await typeAt(ctx.fyo, at),
      count: forms.length,
      forms,
    };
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
  translation: s.optional(
    s.object(
      {
        saved: s.optional(
          s.boolean(
            "#111 C: true reads the year's rates the owner saved (get_vnd_statement_rates; the owner saves them, an agent never does). B01-DN then takes asOf at a fiscal year's end. Give no rate beside it."
          )
        ),
        closingRate: s.optional(
          s.money({
            positive: true,
            description: "B01-DN: VND per unit of the books' currency at asOf.",
          })
        ),
        openingRate: s.optional(
          s.money({
            positive: true,
            description:
              "B01-DN: the rate at the end of the year before (the opening column's assets and liabilities).",
          })
        ),
        averageRate: s.optional(
          s.money({
            positive: true,
            description:
              "The year's (B02-DN: the period's) average rate: income and expenses, and the year-end close.",
          })
        ),
        comparativeAverageRate: s.optional(
          s.money({
            positive: true,
            description:
              "B02-DN: the year before's average (its comparative column); B01-DN: only when income or expense is unclosed at the year's start.",
          })
        ),
        comparativeOpeningRate: s.optional(
          s.money({
            positive: true,
            description:
              "B03-DN: the rate on the day before the comparative year's start (its 60).",
          })
        ),
        spotRates: s.optional(
          s.array(
            s.object({
              date: s.date('The rate from this date on.'),
              rate: s.money({ positive: true }),
            }),
            { max: 400 }
          )
        ),
        equityAtStart: s.optional(
          s.array(
            s.object({
              account: s.string({
                max: 200,
                description:
                  'The equity account, by number (e.g. "4111") or name.',
              }),
              amount: s.money({
                signed: true,
                description:
                  "Its VND at the year's start (last year's statement in VND), a credit balance as positive.",
              }),
            }),
            { max: 200 }
          )
        ),
      },
      "#111 P1: Circular 99's B01-DN, B02-DN or B03-DN presented in VND for a company keeping its books in another currency (Art. 6.3): the rates the read needs. Missing ones are refused by name (details.reason TRANSLATION_RATES_MISSING, details.missing)."
    )
  ),
});

export function formCsv(def: FormDefinition, out: EvaluatedForm): string {
  const title = csvLine([
    `${def.name.local}${
      def.status === 'preview'
        ? ' (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)'
        : ''
    }`,
  ]);
  const when = csvLine([`${formWhen(out)}; ${out.currency}`]);
  // #111 P1: a statement in VND from other books says so, with its rates.
  const t = (out as { translation?: TranslationWords }).translation;
  const presented = [
    ...translationLines(t).map((words) => csvLine([words])),
    // v121 (#121): why a column's figures print as a dash.
    ...(out.interim?.indeterminate ?? []).map((u) =>
      csvLine([`— ${u.words.local}`])
    ),
    ...loansMadeWords(out).map((words) => csvLine([words])),
    ...cashNoticeWords(out).map((words) => csvLine([words])),
    ...interestWords(out).map((words) => csvLine([words])),
  ];
  const printed = out.lines.filter((l) => !l.checkOnly);
  // Task vn10 (#108): what a note misses, after its lines, as on the PDF.
  const missing = missingFromNote(def, out).map(({ label, balances }) => ({
    words: `Chưa có trong bảng này / Not in this table: ${label}`,
    balances,
  }));
  if (def.layout === 'transposed') {
    // #108: B09-DNN's equity table: the lines across, the columns down.
    return `${[
      title,
      when,
      ...presented,
      csvLine([def.csvHeaders.label, ...printed.map((l) => l.label.local)]),
      csvLine([def.csvHeaders.code, ...printed.map((l) => l.code)]),
      ...out.columns.map((c) =>
        csvLine([
          c.label?.local ?? c.key,
          ...printed.map((l) =>
            printedCell(l, c.key, c.key === out.columns[0]?.key)
          ),
        ])
      ),
      ...missing.map(({ words, balances }) =>
        csvLine([
          words,
          out.columns
            .filter((c) => balances[c.key])
            .map((c) => `${c.label?.local ?? c.key} ${balances[c.key]!}`)
            .join('; '),
        ])
      ),
    ].join('\n')}\n`;
  }
  const lines = [
    title,
    when,
    ...presented,
    csvLine([
      def.csvHeaders.label,
      def.csvHeaders.code,
      def.csvHeaders.note,
      ...out.columns.map((c) => c.label?.local ?? c.key),
    ]),
    // core2 r132 item 6 (the bookkeeper's v0.4.9 S4): who fills a line
    // Pacioli leaves empty goes under Ghi chú (after the line's own note),
    // its figure columns blank; the PDF keeps it in its first column.
    ...printed.map((l) =>
      csvLine([
        l.label.local,
        l.code,
        [l.note, l.source.kind === 'none' ? csvFillWords(l.fill) : undefined]
          .filter(Boolean)
          .join('; '),
        ...out.columns.map((c) => printedCell(l, c.key)),
      ])
    ),
    ...missing.map(({ words, balances }) =>
      csvLine([words, '', '', ...out.columns.map((c) => balances[c.key] ?? '')])
    ),
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * core2 r132b (Product/UX r132 S4-2): a line's fill words for the CSV. A
 * pointer to a note's own form ("Xem VN-B09-DNN-V03.") names the note as
 * the page does, keeping the form's id (its CSV's file name): "Xem thuyết
 * minh V.3 (Các khoản phải thu), VN-B09-DNN-V03."
 */
function csvFillWords(
  fill: { local: string; en: string } | undefined
): string | undefined {
  if (!fill) return undefined;
  const see = /^See (\S+?)\.$/.exec(fill.en);
  const target = see && STATUTORY_FORMS.find((f) => f.id === see[1]);
  const m = target && /\)\s*([^:]+):\s*(.+)$/.exec(target.name.local);
  return m
    ? `Xem thuyết minh ${m[1].trim()} (${m[2].trim()}), ${target.id}.`
    : fill.local;
}

/**
 * #108: an account table (F01-DNN) as CSV in its own columns: the account's
 * number and name, then the six amounts; the total last.
 */
export function accountTableCsv(
  def: AccountTableDefinition,
  out: EvaluatedAccountTable
): string {
  const lines = [
    csvLine([
      `${def.name.local}${
        def.status === 'preview'
          ? ' (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)'
          : ''
      }`,
    ]),
    csvLine([
      `Từ ngày ${out.columns[0].fromDate} đến ngày ${out.columns[0].toDate}; ${out.currency}`,
    ]),
    csvLine([
      def.csvHeaders.code,
      def.csvHeaders.name,
      ...def.columns.map((c) => def.columnLabels[c].local),
    ]),
    ...out.lines.map((l) =>
      csvLine([
        l.code === TOTAL_CODE ? l.label.local : l.code,
        l.code === TOTAL_CODE ? '' : l.label.local,
        ...def.columns.map((c) => l.amounts[c]),
      ])
    ),
    // Issue 263: under the form.
    ...(out.oldWriteOffs ?? []).map(({ words }) =>
      csvLine([`${words.local} / ${words.en}`])
    ),
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * agent r195 (Product/UX r149 S2): a Circular 58 form (B01-DNSN, B02-DNSN)
 * over a fiscal year still on Circular 132. Its own period only: asOf for
 * a position form, fromDate..toDate for a period form (B01's comparative
 * column, last year's end, doesn't count, or a first TT58 year's B01 could
 * never print). Null when none, or for any other form.
 */
export async function tt132FormYears(
  fyo: Fyo,
  def: { id: string; microStatements?: boolean },
  args: { asOf?: string; fromDate?: string; toDate?: string }
) {
  if (!def.microStatements) return null;
  const from = args.asOf ?? args.fromDate;
  const to = args.asOf ?? args.toDate;
  if (!from || !to) return null;
  const years = await tt132YearsIn(fyo, from, to);
  if (!years.length) return null;
  const note = MICRO_REGIMES.find((r) => r.regime === 'TT132')!.note;
  return { tt132: years, question: 'Q-116-2', note };
}

/** The refusal print_statutory_form and the CSV give for such a form. */
async function refuseTt132Print(
  fyo: Fyo,
  def: { id: string; microStatements?: boolean },
  args: { asOf?: string; fromDate?: string; toDate?: string },
  what: string
) {
  const regime = await tt132FormYears(fyo, def, args);
  if (!regime) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${def.id} for ${
      args.asOf ?? `${args.fromDate ?? ''}..${args.toDate ?? ''}`
    } is in a fiscal year that began before 2026-07-01 (${regime.tt132
      .map((y) => `${y.fiscalYearStart}..${y.fiscalYearEnd}`)
      .join(
        ', '
      )}), still on Circular 132 (a question for your accountant). Pacioli shows its figures with that note (get_statutory_form) but gives no Circular 58 ${what} for it. Use a date or period in a fiscal year starting on or after 2026-07-01. Nothing was printed.`,
    {
      field: args.asOf ? 'asOf' : 'fromDate',
      reason: 'TT132_YEAR_NOT_PRINTED',
      question: 'Q-116-2',
      years: regime.tt132,
    }
  );
}

/** The form read for get_statutory_form and print_statutory_form. */
export async function readStatutoryForm(
  ctx: Parameters<ReadTool['run']>[0],
  args: {
    form: string;
    asOf?: string;
    fromDate?: string;
    toDate?: string;
    translation?: TranslationInput & { saved?: boolean };
  }
): Promise<
  | { def: FormDefinition; out: EvaluatedForm; table?: undefined }
  | { def: AccountTableDefinition; out: EvaluatedAccountTable; table: true }
> {
  const table = findAccountTable(args.form);
  const def = table ?? findForm(args.form);
  if (!def) {
    throw fieldError(
      'form',
      `unknown form "${args.form}"; one of ${ALL_FORM_IDS.join(', ')}`,
      'NOT_FOUND'
    );
  }
  await assertFormForCompany(ctx.fyo, def, def.id, args.asOf ?? args.toDate);
  // #110 (core2 r135): an interim statement takes its period, whatever
  // its kind, and only a quarter or the first half.
  const interimDef = !table && (def as FormDefinition).interim;
  if (interimDef) {
    if (args.asOf) {
      throw fieldError(
        'asOf',
        `${def.id} is an interim statement, for a quarter or the first half of the fiscal year: give fromDate and toDate, not asOf`
      );
    }
    if (!args.fromDate || !args.toDate) {
      throw fieldError(
        args.fromDate ? 'toDate' : 'fromDate',
        'is required for this form'
      );
    }
    await interimOf(ctx, def as FormDefinition, {
      fromDate: args.fromDate,
      toDate: args.toDate,
    });
  } else if (def.kind === 'position' && (args.fromDate || args.toDate)) {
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
  if (def.kind === 'position' && !args.asOf && !interimDef)
    throw fieldError('asOf', 'is required for this form');
  if (def.kind === 'period' && (!args.fromDate || !args.toDate)) {
    throw fieldError(
      args.fromDate ? 'toDate' : 'fromDate',
      'is required for this form'
    );
  }
  if (table) {
    return {
      def: table,
      table: true,
      out: await evaluateAccountTable(ctx, table, {
        fromDate: args.fromDate ?? '',
        toDate: args.toDate ?? '',
      }),
    };
  }
  const form = def as FormDefinition;
  const formArgs =
    form.kind === 'position' && !form.interim
      ? { asOf: args.asOf ?? '' }
      : { fromDate: args.fromDate ?? '', toDate: args.toDate ?? '' };
  // #111 C (task vn11): the year's rates the owner saved.
  const saved = args.translation?.saved
    ? await savedTranslation(ctx, form, args)
    : null;
  const translation = saved?.input ?? args.translation;
  const translator = translation
    ? await translatorFor(ctx, form, args, translation).catch((e) => {
        throw saved ? askTheOwner(e, saved) : e;
      })
    : null;
  const out = await evaluateForm(ctx, form, formArgs, translator).catch((e) => {
    throw saved ? askTheOwner(e, saved) : e;
  });
  if (saved) {
    const holder = out as { translation?: Record<string, unknown> };
    if (holder.translation)
      holder.translation = {
        ...holder.translation,
        rates: `${String(holder.translation.rates)} ${savedWords(saved)}`,
        // #111 C2 (S3-7): the Vietnamese line says it too.
        ...(holder.translation.local
          ? {
              local: {
                ...(holder.translation.local as Record<string, string>),
                rates: `${String(
                  (holder.translation.local as Record<string, string>).rates
                )} ${savedWordsVi(saved)}`,
              },
            }
          : {}),
        saved: {
          fiscalYear: saved.fiscalYear,
          savedOn: saved.savedOn,
          replacedOn: saved.replacedOn,
          used: saved.used,
        },
      };
  }
  return { def: form, out };
}

/**
 * #111 C: the saved rates for the form's fiscal year. B01-DN at the year's
 * end (its closing rate is that day's); B02-DN and B03-DN over the year
 * (the translator refuses part of one).
 */
async function savedTranslation(
  ctx: Parameters<ReadTool['run']>[0],
  form: FormDefinition,
  args: {
    asOf?: string;
    fromDate?: string;
    toDate?: string;
    translation?: TranslationInput & { saved?: boolean };
  }
): Promise<SavedYearInput> {
  const given = Object.keys(args.translation ?? {}).filter(
    (k) => k !== 'saved'
  );
  if (given.length)
    throw fieldError(
      'translation',
      `give saved: true alone, or the rates without it (${given.join(
        ', '
      )} given beside it)`
    );
  const day = form.kind === 'position' ? args.asOf ?? '' : args.fromDate ?? '';
  const fy = await fiscalYearOf(ctx.fyo, day);
  if (form.kind === 'position' && day !== fy.end)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${form.id.replace(
        /^VN-/,
        ''
      )} at the saved rates is at a fiscal year's end, and ${day} isn't one: the rates are saved for the fiscal year ${
        fy.start
      } – ${fy.end}. Give asOf ${
        fy.end
      }, or the rates for ${day} without saved.`,
      {
        field: 'asOf',
        reason: 'TRANSLATION_NOT_YEAR_END',
        fiscalYear: { fromDate: fy.start, toDate: fy.end },
      }
    );
  return savedYearInput(ctx.fyo, fy);
}

/** A rate missing from the saved ones: the owner saves it, not the agent. */
function askTheOwner(e: unknown, saved: SavedYearInput): unknown {
  if (!(e instanceof AgentToolError)) return e;
  const details = e.details ?? {};
  if (details.reason !== 'TRANSLATION_RATES_MISSING') return e;
  const needs = /needs (.*)\. Give /.exec(e.message)?.[1] ?? 'more rates';
  return new AgentToolError(
    'VALIDATION_ERROR',
    `The rates the owner saved for the fiscal year ${saved.fiscalYear.start} – ${saved.fiscalYear.end} don't include ${needs}. Ask the owner to save them (POST /api/approvals/settings vndStatementRates); get_vnd_statement_rates lists everything the year's three statements need.`,
    {
      ...details,
      saved: true,
      fiscalYear: {
        fromDate: saved.fiscalYear.start,
        toDate: saved.fiscalYear.end,
      },
    }
  );
}

/** #111 P1: the translator for a form asked in VND, or the refusal. */
async function translatorFor(
  ctx: Parameters<ReadTool['run']>[0],
  form: FormDefinition,
  args: { asOf?: string; fromDate?: string; toDate?: string },
  input: TranslationInput
) {
  const from = companyCurrency(ctx.fyo);
  if (from === 'VND')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `This company keeps its books in VND, so ${form.id} is in VND already: leave translation out.`,
      { field: 'translation', reason: 'BOOKS_IN_VND' }
    );
  if (!TRANSLATABLE_FORMS.includes(form.id))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Pacioli presents ${TRANSLATABLE_FORMS.slice(0, -1).join(', ')} and ${
        TRANSLATABLE_FORMS[TRANSLATABLE_FORMS.length - 1]
      } in VND from books in ${from}, not ${
        form.id
      } yet. Leave translation out to read it in ${from}.`,
      {
        field: 'translation',
        reason: 'TRANSLATION_NOT_FOR_FORM',
        forms: TRANSLATABLE_FORMS,
      }
    );
  return makeTranslator(ctx.fyo, form, args, input, from);
}

export const getStatutoryFormTool: ReadTool = {
  name: 'get_statutory_form',
  kind: 'read',
  description:
    "Evaluate a statutory form (list_statutory_forms) from the live ledger: for a position form give asOf, for a period form fromDate and toDate. Its columns follow the form (Vietnam B01a: Số cuối năm at asOf, Số đầu năm at the previous fiscal year's end; B02: Năm nay, Năm trước = the same dates a year earlier). Every line has its code, labels (local and English), note, the amount per column, its `source` as the form defines it (accounts by code with a measure and side, a formula over other lines, a statement tool's figure, or none with the reason), and `trace`: per column, the accounts (and parties) and amounts it was built from, so an accountant can check the mapping. Account figures come from get_trial_balance (live rows, company currency; by party for accounts split by sign; without closing entries for a period form that says so), statement figures from the statement tools, and cash flow figures (B03-DNN) from get_cash_flow_statement's lines and accounts; a line only a check reads has checkOnly: true and is not printed. An account table (VN-F01-DNN, form.layout \"accountTable\") has one line per account (code = the account number) from get_trial_balance_tt133, levels 1 and 2, then the total TC, in six columns (openingDebit, openingCredit, periodDebit, periodCredit, closingDebit, closingCredit); its checks compare two columns of TC (`columns`). `checks` holds the ties the form declares (e.g. B01a 200 = 500: total assets = total sources), each with `ties` (every column), `difference` (lines[0] − lines[1], current column) and `byColumn` (a column's `note`, local and English, when the check says why it can't tie there, e.g. the books start inside that period, after its first day); a page shows them as they are, and a check that does not tie points at `leftOut` or `coverage`. `coverage` lists the chart accounts no line takes (`unmapped`), takes twice on the same side (`overlapping`) or on one side only (`oneSided`); `leftOut` the unmapped ones with figures in a column. `form.status` is \"preview\" until a local accountant has reviewed it. A form not for the company's organization type (Circular 133's forms on a Circular 99 company, tt99) is refused: BUSINESS_RULE_VIOLATION, details.reason FORM_NOT_FOR_ORGANIZATION_TYPE. format \"csv\": the form in its own layout and language. A Circular 58 form (VN-B01-DNSN, VN-B02-DNSN) whose date or period touches a fiscal year still on Circular 132 (begun before 2026-07-01, Q-116-2) answers with `regime` {tt132: the years, question, note}, but its CSV is refused: BUSINESS_RULE_VIOLATION, details.reason TT132_YEAR_NOT_PRINTED (agent r195). #110 (core2 r135): an interim statement (VN-B01a-DN, VN-B02a-DN, VN-B03a-DN) takes fromDate and toDate, one quarter of the fiscal year (the fourth too) or its first half, even B01a-DN (at toDate); any other period is refused, BUSINESS_RULE_VIOLATION with details.reason NOT_AN_INTERIM_PERIOD and the year's `periods`; asOf is refused. Its columns are labelled for the period (\"Quý II - Năm nay\", \"6 tháng đầu năm - Năm nay\"): B01a-DN Số cuối quý and Số đầu năm, B02a-DN the period, a year earlier, the year to date (`ytd`) and a year earlier (`ytdComparative`), B03a-DN the year to date and a year earlier. B01a-DN's 420b is the period's profit after tax (its income and expense without closing entries) and 420a the rest of 420. v121 (#121): when the books start inside a quarter, after its first day, with an Opening Entry that brings in the year's income and expense to that day as one sum (part of it before the quarter), the quarter's figures on those accounts, and the lines built from them (B02a-DN's 01 … 60, B01a-DN's 420b and 420a), can't be told: their amount in that column is null, the line has `indeterminate` (the columns), and `interim.indeterminate` gives per column the dates, the opening (openingDate, openingEntries), the accounts and amounts it brings in, and `words` (local, English) saying why and the way out (the income and expense taken out of that opening, named: to the end of the previous quarter as the opening entry dated the quarter's first day, the rest as entries dated in the quarter); the CSV and PDF print a dash and the words. Report those figures as not known, never as zero. The year to date and 420 (equity) are complete. An opening inside a period that starts on the fiscal year's first day (Q1, the first half) is that period's: 420b = B02a-DN's 60. The answer's `interim`: the period (key, kind quarter or half, dates, name) and `readings`, where the circular is unclear, the reading shown in owner words with its question id. #111 P1 (core2 r176, B03-DN in r177): `translation` presents VN-B01-DN, VN-B02-DN or VN-B03-DN in VND for a company in Vietnam keeping its books in another currency (Circular 99 Art. 6.3): assets and liabilities at closingRate (the opening column at openingRate), income and expenses at averageRate (B02-DN's comparative at comparativeAverageRate), equity at its VND at the year's start (equityAtStart, by account) plus each movement at its spotRates rate (the year-end close at the average); what's left is the translation difference, in 417 and shown under it as 417a (memo: true). The answer's `currency` is VND and `translation` holds the header, the rates line (both for the page and the CSV), `local` (the two in Vietnamese, which the CSV and PDF print first, #111 C2) and the rates given. A missing rate is refused, VALIDATION_ERROR with details.reason TRANSLATION_RATES_MISSING and `missing` (each input and its words); another form TRANSLATION_NOT_FOR_FORM; books already in VND BOOKS_IN_VND. B03-DN (r177): each line's figure at averageRate (comparativeAverageRate), 60 at openingRate (comparativeOpeningRate), B01-DN's 110 (K110) at closingRate (openingRate for the comparative); 61 is K110 − 50 − 60 in VND (the books' own effect, translated, plus the translation difference, shown as 61a). B02-DN and B03-DN are translated for a whole fiscal year only (core2 r180): another period is refused, VALIDATION_ERROR with details.reason TRANSLATION_NOT_WHOLE_YEAR and `fiscalYear` {fromDate, toDate}. The view takes `translation` as JSON in the query (GET /api/view/statutory-form and .pdf).",
  input: formInput,
  async run(ctx, args: InferShape<typeof formInput.shape>) {
    const read = await readStatutoryForm(ctx, args);
    if (args.format !== 'csv') {
      // agent r195: a Circular 58 form over a Circular 132 year answers,
      // with the note (its PDF and CSV are refused).
      const regime = await tt132FormYears(ctx.fyo, read.def, args);
      return regime ? { ...read.out, regime } : read.out;
    }
    await refuseTt132Print(ctx.fyo, read.def, args, 'CSV');
    const { lines, ...rest } = read.out;
    const csv = read.table
      ? accountTableCsv(read.def, read.out)
      : formCsv(read.def, read.out);
    return { ...rest, rowCount: lines.length, csv };
  },
};

/**
 * #108: a statutory form as a PDF (print_statutory_form and
 * GET /api/view/statutory-form.pdf): the form get_statutory_form gives,
 * drawn in its own columns (formPdf.ts).
 */
export async function statutoryFormPdf(
  ctx: Parameters<ReadTool['run']>[0],
  args: {
    form: string;
    asOf?: string;
    fromDate?: string;
    toDate?: string;
    translation?: TranslationInput & { saved?: boolean };
  }
) {
  const read = await readStatutoryForm(ctx, args);
  await refuseTt132Print(ctx.fyo, read.def, args, 'PDF');
  const model = await formPrintModel(ctx.fyo, read);
  // Issue 269: on the page itself, first of its notes.
  const cooperative = await cooperativeStatementNote(
    ctx.fyo,
    args.toDate ?? args.asOf ?? (await companyToday(ctx.fyo))
  );
  if (cooperative) model.notes = [cooperative.vi, ...(model.notes ?? [])];
  // Issue 419: what no line can have, before everything else.
  if ('withoutNumber' in read.out && read.out.withoutNumber)
    model.notes = [
      withoutNumberNote(read.out.withoutNumber),
      ...(model.notes ?? []),
    ];
  const made = await printOptions(ctx.fyo);
  const out = await renderForm(model, made);
  const buffer = Buffer.from(out.bytes);
  return {
    // tools r144: the CSV's name with .pdf (exportFileName).
    fileName: copyFileName(
      made.copy,
      exportFileName(
        read.def.id,
        args.asOf ? [args.asOf] : [args.fromDate, args.toDate],
        'pdf'
      )
    ),
    contentType: 'application/pdf',
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    form: read.out.form,
    checks: read.out.checks.map((c) => ({ id: c.id, ties: c.ties })),
    model,
  };
}

const printFormInput = s.object({
  form: formInput.shape.form,
  asOf: formInput.shape.asOf,
  fromDate: formInput.shape.fromDate,
  toDate: formInput.shape.toDate,
  // core2 r177 (#111 P1): the form in VND, as get_statutory_form's.
  translation: formInput.shape.translation,
});

export const printStatutoryFormTool: ReadTool = {
  name: 'print_statutory_form',
  kind: 'read',
  description:
    "A statutory form (list_statutory_forms) as a PDF, in its own columns and language: the figures get_statutory_form gives for the same form and dates, unchanged, drawn with the company, the form's name, \"BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW\" while it is a preview, the period or date and the currency, the table (label, code, note and the form's columns; for an account table such as F01-DNN the account number, name and the six balance and movement columns; its header on every page; lines read only by a check left out, as in the CSV), then its checks (tied, or the difference). A4, landscape when it has more than three amount columns. Returns pdfBase64 with fileName, bytes, pages and sha256, the form and its checks, and the print model. Nothing is stored or posted. Refusals as get_statutory_form's; a Circular 58 form (VN-B01-DNSN, VN-B02-DNSN) whose date or period touches a fiscal year still on Circular 132 (begun before 2026-07-01, Q-116-2) is refused, BUSINESS_RULE_VIOLATION with details.reason TT132_YEAR_NOT_PRINTED (agent r195; B01's comparative column doesn't count); and FONT_MISSING for text the fonts cannot draw. core2 r177 (#111 P1): `translation` as get_statutory_form's prints the form in VND, its header and rates line under the date.",
  input: printFormInput,
  async run(ctx, args: InferShape<typeof printFormInput.shape>) {
    return statutoryFormPdf(ctx, args);
  },
};
