/**
 * Issue 237 round 1: the control log for a period (spec §4.10, round 1's
 * part) and the findings shown beside a document (§4.12). Read-only:
 * findings are computed on each read and never stored; nothing here is
 * read by the posting gate, approvals, batches or core validations.
 *
 * Round 1 has the duplicate rules only (duplicates.ts). A finding is open
 * or resolved; a person's answers (dismissed) come in round 3.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  BILL_SETTINGS,
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
  DuplicateRule,
  Finding,
  PAYMENT_SETTINGS,
  RULE_VERSION,
  Strength,
  duplicatesForPeriod,
  openDuplicatesFor,
} from './duplicates';

export const RULES = [DUPLICATE_BILL, DUPLICATE_PAYMENT] as const;
export type Rule = DuplicateRule;

/** Each rule's code, version, settings and what it does (§4.10). */
export const RULE_SET = [
  {
    rule: DUPLICATE_BILL,
    version: RULE_VERSION,
    settings: { ...BILL_SETTINGS },
    description:
      "Purchase invoices (posted or draft, not returns) that look like the same supplier bill: exact, a shared supplier's document key (Vietnam's e-invoice: seller's tax code, series, number; Singapore's Peppol document; the supplier's bill number); likely, the same supplier (party or tax id), currency and grand total, seller's dates at most likelyDays apart, not naming different receipts or orders.",
  },
  {
    rule: DUPLICATE_PAYMENT,
    version: RULE_VERSION,
    settings: { ...PAYMENT_SETTINGS },
    description:
      'Posted payments to a supplier with the same party and amount, at most `days` apart, at least one leaving part of its amount unallocated (money on account).',
  },
];

export interface Reason {
  en: string;
  vi: string;
}

export type FindingOut = Finding & { reason: Reason };

const list = (names: string[], and: string) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`;

/** The owner's sentence for a finding, in English and Vietnamese. */
export function reasonOf(f: Finding): Reason {
  const names = f.subject.map((s) => s.name);
  const en = list(names, 'and');
  const vi = list(names, 'và');
  let r: Reason;
  if (f.rule === DUPLICATE_PAYMENT) {
    const onAccount = f.subject
      .map((s) => s.unallocated)
      .filter((u) => u && u !== '0.00');
    r = {
      en: `${en} look like one payment made twice: to ${String(
        f.facts.party
      )}, ${String(f.facts.amount)} each, at most ${String(
        f.facts.days
      )} days apart, and part of it (${onAccount.join(
        ', '
      )}) is on account, not allocated to a bill.`,
      vi: `${vi} có vẻ là một khoản thanh toán bị chi hai lần: cho ${String(
        f.facts.party
      )}, mỗi khoản ${String(f.facts.amount)}, cách nhau không quá ${String(
        f.facts.days
      )} ngày, và một phần (${onAccount.join(
        ', '
      )}) chưa phân bổ cho hóa đơn nào.`,
    };
  } else if (f.strength === 'exact') {
    const by = (f.facts.matchedBy as string[]) ?? [];
    const whatEn = by
      .map((k) =>
        k === 'einvoice'
          ? "the same e-invoice (seller's tax code, series and number)"
          : k === 'peppol'
          ? 'the same Peppol document'
          : "the same supplier's bill number"
      )
      .join(' and ');
    const whatVi = by
      .map((k) =>
        k === 'einvoice'
          ? 'cùng hóa đơn điện tử (mã số thuế người bán, ký hiệu và số hóa đơn)'
          : k === 'peppol'
          ? 'cùng chứng từ Peppol'
          : 'cùng số hóa đơn của nhà cung cấp'
      )
      .join(' và ');
    r = {
      en: `${en} look like the same bill: ${whatEn}.`,
      vi: `${vi} có vẻ là cùng một hóa đơn: ${whatVi}.`,
    };
  } else {
    r = {
      en: `${en} may be the same bill: the same supplier, the same total (${String(
        f.facts.total
      )} ${String(f.facts.currency)}), dated at most ${String(
        f.facts.days
      )} days apart, and no different receipts or orders.`,
      vi: `${vi} có thể là cùng một hóa đơn: cùng nhà cung cấp, cùng tổng tiền (${String(
        f.facts.total
      )} ${String(f.facts.currency)}), cách nhau không quá ${String(
        f.facts.days
      )} ngày, và không gắn với phiếu nhập hay đơn hàng khác nhau.`,
    };
  }
  if (f.suppliers) {
    r.en += ` They are under ${
      f.suppliers.length
    } supplier records with the same tax code (${f.suppliers.join(
      ', '
    )}): the supplier may be entered twice.`;
    r.vi += ` Chúng thuộc ${
      f.suppliers.length
    } hồ sơ nhà cung cấp có cùng mã số thuế (${f.suppliers.join(
      ', '
    )}): nhà cung cấp có thể bị nhập hai lần.`;
  }
  if (f.status === 'resolved' && f.resolvedBy?.length) {
    const by = f.resolvedBy.map((d) => d.name);
    r.en += ` Resolved: ${list(by, 'and')}.`;
    r.vi += ` Đã xử lý: ${list(by, 'và')}.`;
  }
  return r;
}

const withReason = (f: Finding): FindingOut => ({ ...f, reason: reasonOf(f) });

export interface ControlLog {
  fromDate: string;
  toDate: string;
  round: 1;
  ruleSet: typeof RULE_SET;
  population: {
    purchaseInvoices: { examined: number; drafts: number };
    payments: { examined: number };
  };
  cannotCheck: Partial<Record<Rule, { reason: string; count: number }[]>>;
  counts: Record<Rule, { open: number; resolved: number }>;
  findings: FindingOut[];
}

/**
 * The period's log (round 1). `status` open (the default) lists open
 * findings only, all lists resolved ones too; `rules` keeps those rules;
 * `document` keeps findings whose subject includes it. `counts`,
 * `population` and `cannotCheck` are always the whole period's.
 */
export async function controlLog(
  fyo: Fyo,
  input: {
    fromDate: string;
    toDate: string;
    rules?: Rule[];
    status?: 'open' | 'all';
    document?: string;
  }
): Promise<ControlLog> {
  if (fault) throw fault;
  const d = await duplicatesForPeriod(fyo, input.fromDate, input.toDate);
  const all = [...d.bills.findings, ...d.payments.findings];
  const counts = Object.fromEntries(
    RULES.map((rule) => [
      rule,
      {
        open: all.filter((f) => f.rule === rule && f.status === 'open').length,
        resolved: all.filter((f) => f.rule === rule && f.status === 'resolved')
          .length,
      },
    ])
  ) as ControlLog['counts'];
  const rules = new Set(input.rules?.length ? input.rules : RULES);
  const findings = all
    .filter((f) => rules.has(f.rule))
    .filter((f) => (input.status ?? 'open') === 'all' || f.status === 'open')
    .filter(
      (f) => !input.document || f.subject.some((s) => s.name === input.document)
    )
    .map(withReason);
  return {
    fromDate: input.fromDate,
    toDate: input.toDate,
    round: 1,
    ruleSet: RULE_SET,
    population: {
      purchaseInvoices: { examined: d.bills.examined, drafts: d.bills.drafts },
      payments: { examined: d.payments.examined },
    },
    cannotCheck: d.bills.cannotCheck.length
      ? { [DUPLICATE_BILL]: d.bills.cannotCheck }
      : {},
    counts,
    findings,
  };
}

/** One document's open finding, as shown beside it (§4.12). */
export interface DocumentFinding {
  rule: Rule;
  strength?: Strength;
  fingerprint: string;
  /** The other documents of the finding. */
  others: string[];
  matchedBy?: string[];
  /** The supplier records the finding spans, when more than one. */
  suppliers?: string[];
  reason: Reason;
}

/**
 * The open findings naming one document, for a draft tool's answer or an
 * approval view: information only, never a refusal, and outside everything
 * an approval signs. Empty when there are none (callers then add no key).
 */
export async function findingsForDocument(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<DocumentFinding[]> {
  // A payment's money on account is read as at the company's today (#84).
  if (fault) throw fault;
  const found = await openDuplicatesFor(
    fyo,
    schemaName,
    name,
    await companyToday(fyo)
  );
  return found.map((f) => ({
    rule: f.rule,
    ...(f.strength ? { strength: f.strength } : {}),
    fingerprint: f.fingerprint,
    others: f.subject.map((s) => s.name).filter((n) => n !== name),
    ...(f.facts.matchedBy ? { matchedBy: f.facts.matchedBy as string[] } : {}),
    ...(f.suppliers ? { suppliers: f.suppliers } : {}),
    reason: reasonOf(f),
  }));
}

// ------------------------------------------------------------- hosts
//
// The lead (#237 r1 REVISE v1, S2-1): a finding never blocks anything, so
// every host (the draft tools, the approval view and decide answer,
// batches, the close check) reads findings only through the two wrappers
// below, which can't throw. On any error the host answers as it would
// without findings, plus `controlFindingsUnavailable`: "control findings
// unavailable: <code>".

/** Tests only: makes the findings code throw this, to check the hosts. */
let fault: Error | null = null;
export function setControlFindingsFaultForTests(e: Error | null): void {
  fault = e;
}

export interface Unavailable {
  controlFindingsUnavailable?: string;
}

/** The line a host gives when the findings could not be read. */
export function unavailableLine(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  const name = (err as { name?: unknown } | null)?.name;
  return `control findings unavailable: ${
    typeof code === 'string' && code
      ? code
      : typeof name === 'string' && name
      ? name
      : 'Error'
  }`;
}

/**
 * `{ controlFindings }` for a document with open findings; `{}` without, so
 * an answer with none is byte-identical to one before issue 237. Beside a
 * draft tool's answer or an approval view only: never in what is signed.
 * Never throws (see above).
 */
export async function withControlFindings(
  fyo: Fyo,
  doc: { schemaName: string; name: string }
): Promise<{ controlFindings?: DocumentFinding[] } & Unavailable> {
  try {
    const found = await findingsForDocument(fyo, doc.schemaName, doc.name);
    return found.length ? { controlFindings: found } : {};
  } catch (err) {
    return { controlFindingsUnavailable: unavailableLine(err) };
  }
}

/**
 * The close check's reminder: `{ openControlFindings: { count, rules } }`
 * when the period has open findings, `{}` without. Never throws.
 */
export async function withOpenControlFindings(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<
  {
    openControlFindings?: { count: number; rules: Record<string, number> };
  } & Unavailable
> {
  try {
    const log = await controlLog(fyo, { fromDate, toDate });
    const open = Object.entries(log.counts).filter(([, c]) => c.open > 0);
    return open.length
      ? {
          openControlFindings: {
            count: open.reduce((n, [, c]) => n + c.open, 0),
            rules: Object.fromEntries(open.map(([rule, c]) => [rule, c.open])),
          },
        }
      : {};
  } catch (err) {
    return { controlFindingsUnavailable: unavailableLine(err) };
  }
}
