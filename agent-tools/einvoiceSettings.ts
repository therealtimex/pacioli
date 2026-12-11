/**
 * #114 (agent r205, team/agent-dev/plan-114-einvoice-settings.md): the
 * e-invoice template (mẫu số) and series (ký hiệu) on AccountingSettings,
 * for a Vietnamese company. Core's save check (guardEInvoiceSymbol,
 * Circular 91/2026) decides what is valid: it is reached by saving,
 * and its words and codes are answered as they are.
 *
 * Two paths, one rule (the lead, 12-10):
 * - the agent (set_einvoice_settings): only while e-invoicing is off;
 * - the owner (POST /api/approvals/settings `einvoice`): any time.
 * Provider, environment and the start day are not set here (they wait on
 * the Human's choice of provider).
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { einvoiceSymbolToday } from 'models/einvoice/einvoiceBlock';
import {
  einvoiceSeriesOf,
  einvoiceSeriesStoredText,
  einvoiceSeriesToStore,
  einvoicePairIssues,
  einvoiceSeriesYearNote,
  einvoiceSymbolFor,
  SYMBOL_ISSUE_CODE,
  symbolIssueText,
} from 'models/einvoice/symbol';
import { ModelNameEnum } from 'models/types';
import { recordConfigAudit } from './auditLog';
import { AgentToolError, validationError } from './errors';
import { recordApproverAction } from './selfApproval';

const FIELDS = [
  'einvoiceTemplate',
  'einvoiceSeries',
  'einvoiceProvider',
  'einvoiceFrom',
] as const;

const text = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

export interface EInvoiceSettings {
  template: string | null;
  series: string | null;
  /**
   * The symbol an invoice dated the company's today prints, e.g. "1C26TAA"
   * (core r113b: the series is kept without its year); null when the pair
   * makes none.
   */
  symbol: string | null;
  /** core r113b: the year `symbol` is for (today's, in the company's zone). */
  symbolYear: number | null;
  /**
   * core r113c (ui-dev's r158b): the symbol an invoice dated 1 January of
   * symbolYear + 1 prints, given only in the company's December (its zone);
   * null otherwise, and when the pair makes none.
   */
  symbolNext: string | null;
  /**
   * core r113c: the series as Pacioli reads it, without its year (CTAA, for
   * a stored CTAA, C26TAA or 1C26TAA); null when there is none, or it reads
   * as none (its length).
   */
  seriesRead: string | null;
  /**
   * core r113b (ui-dev's r158b): the stored pair's issues as Settings judge
   * it (einvoicePairIssues), as codes: EINVOICE_TEMPLATE_MISSING (only
   * while on), _TEMPLATE_INVALID, _TEMPLATE_DIGIT, EINVOICE_SERIES_LENGTH,
   * EINVOICE_SERIES_MISSING (only while on); core r116c: the series'
   * letters, EINVOICE_SERIES_FIRST, _KIND, _LETTERS; [] for a good pair.
   */
  symbolIssues: string[];
  /** On: a provider and a start day are set (agent-tools/einvoice/request.ts). */
  einvoicing: 'on' | 'off';
  /**
   * core r113: a series stored with its year (before the lead's (b)) is
   * read without it; this says so until the series is saved again
   * (EINVOICE_SERIES_HAS_YEAR). Null otherwise.
   */
  seriesNote: { code: 'EINVOICE_SERIES_HAS_YEAR'; text: string } | null;
}

/** Whether this company has the e-invoice fields (Vietnam). */
export function einvoiceAvailable(fyo: Fyo): boolean {
  return !!fyo.schemaMap[ModelNameEnum.AccountingSettings]?.fields.some(
    (f) => f.fieldname === 'einvoiceSeries'
  );
}

/** The stored pair and whether e-invoicing is on; null outside Vietnam. */
export async function einvoiceSettings(
  fyo: Fyo,
  now: Date = new Date()
): Promise<EInvoiceSettings | null> {
  if (!einvoiceAvailable(fyo)) return null;
  const rows = (await fyo.db.getSingleValues(
    ...FIELDS.map((fieldname) => ({
      fieldname,
      parent: ModelNameEnum.AccountingSettings,
    }))
  )) as { fieldname: string; value: unknown }[];
  const v = (f: string) => rows.find((r) => r.fieldname === f)?.value;
  const template = text(v('einvoiceTemplate'));
  const series = text(v('einvoiceSeries'));
  const on = !!(text(v('einvoiceProvider')) && v('einvoiceFrom'));
  return {
    template,
    series,
    ...(await einvoiceSymbolToday(fyo, template, series, now)),
    seriesRead: einvoiceSeriesOf(template, series).series,
    symbolIssues: einvoicePairIssues(template, series, on).map(
      (i) => SYMBOL_ISSUE_CODE[i]
    ),
    einvoicing: on ? 'on' : 'off',
    seriesNote: einvoiceSeriesYearNote(template, series),
  };
}

/**
 * core r116 (Product/UX Q1 on ui r158b; words-r116.md): a proposed pair
 * answered as a save would store and judge it, with nothing saved and
 * nothing recorded. A field left undefined keeps the saved one; an empty
 * one is cleared (ui-dev 1). Issues are codes (the save's), never a
 * refusal; a pair with issues shows no symbol (Q2).
 */
export interface EInvoicePreview {
  template: string | null;
  /** As a save would store it (C26TAA and ctaa are CTAA). */
  series: string | null;
  /** The series as stored when it differs from the one typed; else null. */
  seriesStoredAs: string | null;
  seriesRead: string | null;
  symbol: string | null;
  symbolYear: number | null;
  symbolNext: string | null;
  symbolIssues: string[];
  /** Saving it would change nothing. */
  sameAsSaved: boolean;
  /** In English, a fallback for a page's own words. */
  words: string;
}

export async function einvoicePreview(
  fyo: Fyo,
  input: { template?: string | null; series?: string | null },
  now: Date = new Date()
): Promise<EInvoicePreview | null> {
  const saved = await einvoiceSettings(fyo, now);
  if (!saved) return null;
  const template =
    input.template === undefined ? saved.template : text(input.template);
  const typed = input.series === undefined ? undefined : text(input.series);
  const series =
    typed === undefined ? saved.series : einvoiceSeriesToStore(template, typed);
  const issues = einvoicePairIssues(
    template,
    series,
    saved.einvoicing === 'on'
  );
  // Q2: a pair with issues has no symbol (einvoiceSymbolToday gives none).
  const built = await einvoiceSymbolToday(fyo, template, series, now);
  const storedText = typed ? einvoiceSeriesStoredText(template, typed) : null;
  const sameAsSaved = template === saved.template && series === saved.series;
  const parts: string[] = [];
  // Product/UX S3-1: beside "Nothing is saved yet", the save's "Stored
  // as" would contradict it.
  if (storedText)
    parts.push(storedText.replace(/^Stored as/, 'Would be stored as'));
  if (issues.length)
    parts.push(
      `Saving this pair would be refused: ${
        symbolIssueText(issues, series) ?? ''
      }`
    );
  else if (sameAsSaved)
    parts.push(
      `That is the template and series already saved (${
        saved.template ?? '(none)'
      } and ${saved.series ?? '(none)'}): saving changes nothing.`
    );
  else if (built.symbol)
    parts.push(
      `Invoices dated in ${built.symbolYear ?? ''} would print ${built.symbol}${
        built.symbolNext ? `; from 1 January, ${built.symbolNext}` : ''
      }.`
    );
  else
    parts.push(
      `No ${
        series ? 'template' : 'series'
      }: invoices print no symbol until one is set.`
    );
  if (!sameAsSaved || issues.length) parts.push('Nothing is saved yet.');
  return {
    template,
    series,
    seriesStoredAs: storedText ? series : null,
    seriesRead: einvoiceSeriesOf(template, series).series,
    ...built,
    symbolIssues: issues.map((i) => SYMBOL_ISSUE_CODE[i]),
    sameAsSaved,
    words: parts.join(' '),
  };
}

export type EInvoiceSetter =
  | { kind: 'agent'; key: string; agentId: string; reason: string }
  | {
      kind: 'owner';
      approverId: string;
      approverKind: 'human' | 'delegate';
      reason: string;
    };

export interface EInvoiceSettingsResult extends EInvoiceSettings {
  changed: boolean;
  /**
   * core r113b (ui-dev's r158b): the series as stored when the one typed had
   * its year or the template in front (C27TAA: CTAA), so a page words it;
   * null otherwise. `words` say it in English.
   */
  seriesStoredAs: string | null;
  words: string;
  /** The audit row (the agent's SettingChanged) or ApproverAction id. */
  auditRecord: string | null;
  /**
   * agent r208 (verifier r154 S4-1): the owner's ApproverAction id, as the
   * other settings keys answer it (`actionId` on POST settings); null for the
   * agent's write and when nothing changed.
   */
  actionId: string | null;
}

const NOTHING = 'Nothing was changed.';

/**
 * core r113b (Product/UX S3-2): the symbol invoices are issued under now,
 * and from the next 1 January: "1C26TAA (1C27TAA from 1 January 2027)".
 */
function issuedUnder(s: EInvoiceSettings): string {
  if (!s.symbol || s.symbolYear === null) return 'the current symbol';
  const next = s.symbolYear + 1;
  const after = einvoiceSymbolFor(s.template, s.series, `${next}-01-01`).symbol;
  return after ? `${s.symbol} (${after} from 1 January ${next})` : s.symbol;
}

/**
 * Set the template and/or series (a field left undefined is kept; null
 * clears it). Refusals: not a Vietnamese company (EINVOICE_NOT_AVAILABLE);
 * the agent while e-invoicing is on (EINVOICE_ON_OWNER_ONLY); core's save
 * check, in its words (VALIDATION_ERROR, details.reason its code).
 */
export async function setEInvoiceSymbol(
  fyo: Fyo,
  input: { template?: string | null; series?: string | null },
  by: EInvoiceSetter
): Promise<EInvoiceSettingsResult> {
  const now = await einvoiceSettings(fyo);
  if (!now)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `E-invoice settings are for a Vietnamese company (Circular 91/2026): this company has none. ${NOTHING}`,
      { field: 'template', reason: 'EINVOICE_NOT_AVAILABLE' }
    );
  if (input.template === undefined && input.series === undefined)
    throw validationError([
      {
        field: 'template',
        message: 'give template, series or both',
      },
    ]);
  const template =
    input.template === undefined ? now.template : text(input.template);
  // core r113 (the lead's (b)): a series typed with its year (C27TAA) or
  // the template in front (1CTAA) is stored without them (CTAA), and the
  // answer says so (Product/UX S3). A fault is passed on as typed: the
  // save check refuses it in its words.
  const typed = input.series === undefined ? undefined : text(input.series);
  const series =
    typed === undefined ? now.series : einvoiceSeriesToStore(template, typed);
  const stored = typed ? einvoiceSeriesStoredText(template, typed) : null;
  const storedWords = stored ? ` ${stored}` : '';
  if (template === now.template && series === now.series)
    return {
      ...now,
      changed: false,
      seriesStoredAs: stored ? series : null,
      auditRecord: null,
      actionId: null,
      words: `Nothing changed: the e-invoice template and series are already ${
        now.template ?? '(none)'
      } and ${now.series ?? '(none)'}.${storedWords}`,
    };
  if (by.kind === 'agent' && now.einvoicing === 'on')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `E-invoicing is on, so invoices are issued under ${issuedUnder(
        now
      )}: while it is on, only the owner changes the template and series, in Settings. ${NOTHING}`,
      {
        field: input.template !== undefined ? 'template' : 'series',
        reason: 'EINVOICE_ON_OWNER_ONLY',
        symbol: now.symbol,
      }
    );

  const auditRecord = await withDbTransaction(fyo, async () => {
    const doc = await fyo.doc.getDoc(
      ModelNameEnum.AccountingSettings,
      ModelNameEnum.AccountingSettings,
      { skipDocumentCache: true }
    );
    await doc.set('einvoiceTemplate', template ?? '');
    await doc.set('einvoiceSeries', series ?? '');
    try {
      await doc.sync();
    } catch (e) {
      const err = e as Error & { code?: unknown; issues?: unknown };
      if (typeof err.code === 'string' && err.code.startsWith('EINVOICE_')) {
        const issues = Array.isArray(err.issues)
          ? (err.issues as string[])
          : [err.code];
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `${err.message} ${NOTHING}`,
          {
            field: /SERIES/.test(issues[0]) ? 'series' : 'template',
            reason: err.code,
            issues,
          }
        );
      }
      throw e;
    }
    const before = {
      einvoiceTemplate: now.template,
      einvoiceSeries: now.series,
    };
    const after = { einvoiceTemplate: template, einvoiceSeries: series };
    return by.kind === 'agent'
      ? recordConfigAudit(fyo, {
          tool: 'set_einvoice_settings',
          kind: 'SettingChanged',
          key: by.key,
          agentId: by.agentId,
          reason: by.reason,
          targetType: ModelNameEnum.AccountingSettings,
          targetName: ModelNameEnum.AccountingSettings,
          before,
          after,
        })
      : recordApproverAction(fyo, {
          action: 'set_einvoice_settings',
          approverId: by.approverId,
          approverKind: by.approverKind,
          reason: by.reason,
          detail: { before, after },
        });
  });
  const saved = (await einvoiceSettings(fyo))!;
  return {
    ...saved,
    changed: true,
    seriesStoredAs: stored ? saved.series : null,
    auditRecord,
    actionId: by.kind === 'owner' ? auditRecord : null,
    words: `Saved: the e-invoice template is ${
      saved.template ?? '(none)'
    } and the series ${saved.series ?? '(none)'}${
      saved.symbol
        ? `, printed ${saved.symbol} for invoices dated in ${
            saved.symbolYear ?? ''
          }`
        : ''
    }.${storedWords}${
      saved.einvoicing === 'off'
        ? ' E-invoicing is off: it starts once a provider and a start day are set.'
        : ''
    }`,
  };
}
