/**
 * Issue 237: the control log for a period (spec §4.10) and the findings
 * shown beside a document (§4.12). Read-only: findings are computed on each
 * read and never stored; nothing here is read by the posting gate,
 * approvals, batches or core validations.
 *
 * Round 1: the duplicate rules (duplicates.ts). Round 2: journal entries
 * (journal.ts: origin classes, UNSUPPORTED_MANUAL_JE, UNUSUAL_PAIR) and
 * PRICE_CREEP (prices.ts). A finding is open or resolved; a person's
 * answers (dismissed) come in round 3.
 */
import type { Fyo } from 'fyo';
import {
  answersByFingerprint,
  canonicalList,
  digestOf,
  signOffsFor,
  withAnswers,
} from './answers';
import type { AnswerRow, CanonicalList, FindingRead, SignOff } from './answers';
import { companyToday } from 'models/companyTimeZone';
import { maybePartsWords } from './maybePartsWords';
import {
  Finding,
  MaybeParts,
  Strength,
  duplicatesForPeriod,
  openDuplicatesFor,
} from './duplicates';
import {
  JournalRead,
  JournalScope,
  NewPair,
  journalForPeriod,
  openJournalFindingsFor,
} from './journal';
import { openPriceFindingsFor, pricesForPeriod } from './prices';
import {
  BILL_SETTINGS,
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
  DuplicateRule,
  JE_SETTINGS,
  MARKERS,
  PAIR_SETTINGS,
  PAYMENT_SETTINGS,
  PRICE_CREEP,
  PRICE_SETTINGS,
  RULE_VERSION,
  UNSUPPORTED_MANUAL_JE,
  UNUSUAL_PAIR,
  wholeList,
} from './rules';

export const RULES = [
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
  UNSUPPORTED_MANUAL_JE,
  UNUSUAL_PAIR,
  PRICE_CREEP,
] as const;
export type Rule = typeof RULES[number];
/** The rules the pages show beside a document (round 1's screens). */
export const DUPLICATE_RULES: ReadonlySet<string> = new Set<DuplicateRule>([
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
]);

/** Each rule's code, version, settings and what it does (§4.10). */
export const RULE_SET = wholeList(RULES, [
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
  {
    rule: UNSUPPORTED_MANUAL_JE,
    version: RULE_VERSION,
    settings: { ...JE_SETTINGS, roundUnit: { ...JE_SETTINGS.roundUnit } },
    description:
      'Posted journal entries of origin manual (create_draft_journal_entry) or unknown with no outgoing support: no link to a record that is not a journal entry, no line naming a document, no discountCorrectionOf or yearMoveOf, no bank line naming it, no stored source file. Markers: ' +
      MARKERS.join(', ') +
      '.',
  },
  {
    rule: UNUSUAL_PAIR,
    version: RULE_VERSION,
    settings: { ...PAIR_SETTINGS },
    description:
      'Posted manual or unknown journal entries using a (debit, credit) account pair, neither a cash account, that no posted document used in the lookbackDays before; not judged with fewer than minHistoryDays of ledger (cannotCheck).',
  },
  {
    rule: PRICE_CREEP,
    version: RULE_VERSION,
    settings: { ...PRICE_SETTINGS },
    description:
      "Posted purchase invoice lines whose net unit price (discounted amount before tax ÷ quantity, in the bill's currency) rose: JUMP, above the median of the supplier's previous up to jumpOf prices for the item and currency by more than jumpPercent; DRIFT, above the oldest price of the lookbackDays history, at least driftMinDays earlier, by more than driftPercent.",
  },
]);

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
  if (
    f.rule === UNSUPPORTED_MANUAL_JE ||
    f.rule === UNUSUAL_PAIR ||
    f.rule === PRICE_CREEP
  )
    r = roundTwoReason(f);
  else if (f.rule === DUPLICATE_PAYMENT) {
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
    const parts = f.facts.maybeParts as MaybeParts | undefined;
    r = parts?.together
      ? maybePartsWords(parts, en, vi)
      : {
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

const MARKER_WORDS: Record<string, Reason> = {
  PERIOD_END: {
    en: 'dated at a month or year end',
    vi: 'ghi vào cuối tháng hoặc cuối năm',
  },
  POSTED_LATE: {
    en: 'posted after its month ended',
    vi: 'ghi sổ sau khi tháng đã kết thúc',
  },
  ROUND_AMOUNT: { en: 'a round amount', vi: 'số tiền tròn' },
  LITTLE_DESCRIPTION: {
    en: 'little or no description',
    vi: 'gần như không có diễn giải',
  },
  SELDOM_USED_ACCOUNT: {
    en: 'a seldom used account',
    vi: 'tài khoản hiếm khi dùng',
  },
  UNUSUAL_PREPARER: {
    en: 'a drafter who rarely makes entries',
    vi: 'người lập hiếm khi lập bút toán',
  },
  SELF_APPROVED: {
    en: 'approved by the person who drafted it',
    vi: 'do chính người lập phê duyệt',
  },
  UNUSUAL_PAIR: {
    en: 'an account pair not used in the past year',
    vi: 'cặp tài khoản chưa dùng trong một năm qua',
  },
};

/** The owner's sentence for a round 2 finding, in English and Vietnamese. */
function roundTwoReason(f: Finding): Reason {
  const name = f.subject[0].name;
  if (f.rule === UNSUPPORTED_MANUAL_JE) {
    const m = (f.markers ?? []).map((k) => MARKER_WORDS[k]);
    const seldom = (f.facts.seldomUsedAccounts as string[] | undefined) ?? [];
    const missing = Number(f.facts.sourceFilesMissing ?? 0);
    return {
      en:
        `${name} is a manual entry with nothing to back it: no source file, no link to the record it comes from, and no document it settles.` +
        (m.length
          ? ` Also: ${list(
              m.map((x) => x.en),
              'and'
            )}.`
          : '') +
        (seldom.length ? ` Seldom used: ${seldom.join(', ')}.` : '') +
        (missing ? ` Its source file is listed but missing.` : ''),
      vi:
        `${name} là bút toán thủ công không có chứng từ kèm theo: không có tệp chứng từ, không liên kết với chứng từ gốc và không thanh toán chứng từ nào.` +
        (m.length
          ? ` Ngoài ra: ${list(
              m.map((x) => x.vi),
              'và'
            )}.`
          : '') +
        (seldom.length
          ? ` Tài khoản hiếm khi dùng: ${seldom.join(', ')}.`
          : '') +
        (missing ? ` Tệp chứng từ có trong danh sách nhưng bị thiếu.` : ''),
    };
  }
  if (f.rule === UNUSUAL_PAIR) {
    const pairs = (f.facts.pairs as NewPair[]).map(
      (p) => `${p.debit} / ${p.credit}`
    );
    return {
      en: `${name} debits and credits an account pair no document used in the past year (debit / credit): ${pairs.join(
        '; '
      )}.`,
      vi: `${name} ghi Nợ và ghi Có một cặp tài khoản chưa chứng từ nào dùng trong một năm qua (Nợ / Có): ${pairs.join(
        '; '
      )}.`,
    };
  }
  const reasons = f.facts.reasons as {
    reason: string;
    baseline: string;
    risePercent: string;
    impact: string;
  }[];
  const cur = String(f.facts.currency);
  const en = reasons.map((x) =>
    x.reason === 'JUMP'
      ? `${x.risePercent}% above the usual ${x.baseline} (recent bills; ${x.impact} ${cur} more on this line)`
      : `${x.risePercent}% above ${x.baseline} at the start of the year's history (${x.impact} ${cur} more on this line)`
  );
  const vi = reasons.map((x) =>
    x.reason === 'JUMP'
      ? `cao hơn ${x.risePercent}% so với giá thường lệ ${x.baseline} (các hóa đơn gần đây; dòng này tốn thêm ${x.impact} ${cur})`
      : `cao hơn ${x.risePercent}% so với giá ${x.baseline} đầu kỳ một năm (dòng này tốn thêm ${x.impact} ${cur})`
  );
  const disc = f.facts.invoiceDiscountNotSpread;
  return {
    en:
      `On ${name}, ${String(f.facts.item)} from ${String(
        f.facts.party
      )} costs ${String(f.facts.price)} ${cur} a unit: ${en.join('; ')}.` +
      (disc
        ? ' The bill also has a discount on its total, not spread over its lines here.'
        : ''),
    vi:
      `Trên ${name}, ${String(f.facts.item)} của ${String(
        f.facts.party
      )} có đơn giá ${String(f.facts.price)} ${cur}: ${vi.join('; ')}.` +
      (disc
        ? ' Hóa đơn còn có chiết khấu trên tổng tiền, chưa phân bổ vào các dòng ở đây.'
        : ''),
  };
}

const withReason = <F extends Finding>(f: F): F & { reason: Reason } => ({
  ...f,
  reason: reasonOf(f),
});

export interface ControlLog {
  fromDate: string;
  toDate: string;
  round: 3;
  ruleSet: typeof RULE_SET;
  population: {
    purchaseInvoices: { examined: number; drafts: number };
    payments: { examined: number };
    journalEntries: JournalRead['population'];
    purchaseInvoiceLines: { examined: number };
  };
  cannotCheck: Partial<Record<Rule, { reason: string; count: number }[]>>;
  counts: Record<Rule, { open: number; dismissed: number; resolved: number }>;
  /** sha256 of the period's canonical list (§4.11): what a sign-off sends. */
  digest: string;
  /** The period's sign-offs (this from and to), newest first. */
  signOffs: SignOff[];
  findings: (FindingOut & { answers: AnswerRow[] })[];
}

/** Every finding of the period, with its answers; the counts; the list. */
async function readPeriod(fyo: Fyo, fromDate: string, toDate: string) {
  const d = await duplicatesForPeriod(fyo, fromDate, toDate);
  const j = await journalForPeriod(fyo, fromDate, toDate);
  const p = await pricesForPeriod(fyo, fromDate, toDate);
  const all = withAnswers(
    [...d.bills.findings, ...d.payments.findings, ...j.findings, ...p.findings],
    await answersByFingerprint(fyo)
  );
  const counts = Object.fromEntries(
    RULES.map((rule) => [
      rule,
      Object.fromEntries(
        (['open', 'dismissed', 'resolved'] as const).map((status) => [
          status,
          all.filter((f) => f.rule === rule && f.status === status).length,
        ])
      ),
    ])
  ) as ControlLog['counts'];
  const list: CanonicalList = canonicalList(all, counts, String(RULE_VERSION));
  return { d, j, p, all, counts, list, digest: digestOf(list) };
}

/** The read an answer or a sign-off checks itself against (answers.ts). */
export async function findingRead(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<FindingRead> {
  const { all, list, digest } = await readPeriod(fyo, fromDate, toDate);
  return { findings: all, list, digest, ruleVersion: String(RULE_VERSION) };
}

/**
 * The period's log (rounds 1 to 3). `status` open (the default) lists open
 * findings only, all lists dismissed and resolved ones too; `rules` keeps those rules;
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
  const { d, j, p, all, counts, list, digest } = await readPeriod(
    fyo,
    input.fromDate,
    input.toDate
  );
  const rules = new Set<string>(input.rules?.length ? input.rules : RULES);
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
    round: 3,
    ruleSet: RULE_SET,
    population: {
      purchaseInvoices: { examined: d.bills.examined, drafts: d.bills.drafts },
      payments: { examined: d.payments.examined },
      journalEntries: j.population,
      purchaseInvoiceLines: { examined: p.examined },
    },
    cannotCheck: {
      ...(d.bills.cannotCheck.length
        ? { [DUPLICATE_BILL]: d.bills.cannotCheck }
        : {}),
      ...j.cannotCheck,
      ...(p.cannotCheck.length ? { [PRICE_CREEP]: p.cannotCheck } : {}),
    },
    counts,
    digest,
    signOffs: await signOffsFor(
      fyo,
      input.fromDate,
      input.toDate,
      list,
      digest
    ),
    findings,
  };
}

/** One document's open finding, as shown beside it (§4.12). */
export interface DocumentFinding {
  rule: Rule;
  strength?: Strength;
  /** For a journal entry: its markers (§4.6). */
  markers?: string[];
  fingerprint: string;
  /** The other documents of the finding. */
  others: string[];
  matchedBy?: string[];
  /** Issue 465: they can be parts of one VAT invoice. */
  maybeParts?: MaybeParts;
  /** The supplier records the finding spans, when more than one. */
  suppliers?: string[];
  reason: Reason;
  /**
   * Issue 237 round 3b (Product/UX 237 r3b S2-1): present on a document
   * not yet posted, for the rules the period page lists only once posted
   * (a manual entry, a new pair, a price rise), so the note beside the
   * draft can't point at the page's line. It carries a new pair's or a
   * price rise's figures for the note to say (empty for a manual entry).
   * Absent on a posted document and for the duplicates.
   */
  draft?: DraftFigures;
}

/** The figures a draft's note gives (`draft` above). */
export interface DraftFigures {
  /** A new pair: the accounts, debit and credit. */
  pairs?: { debit: string; credit: string }[];
  /** A price rise: the price, the earlier price it is compared with, and the rise. */
  price?: {
    item: string;
    party: string;
    currency: string;
    price: string;
    baseline: string;
    risePercent: string;
    /** JUMP (its recent price) or DRIFT (its price earlier in the year). */
    reason: string;
  };
}

const draftOf = (f: Finding, name: string) => {
  const draft = draftFigures(f, name);
  return draft ? { draft } : {};
};

/** `draft` for a document not yet posted (above), or undefined. */
function draftFigures(f: Finding, name: string): DraftFigures | undefined {
  const own = f.subject.find((s) => s.name === name);
  if (own?.state !== 'draft') return undefined;
  if (f.rule === UNSUPPORTED_MANUAL_JE) return {};
  if (f.rule === UNUSUAL_PAIR) {
    const pairs = f.facts.pairs as { debit: string; credit: string }[];
    return { pairs: pairs.map((p) => ({ debit: p.debit, credit: p.credit })) };
  }
  if (f.rule === PRICE_CREEP) {
    const r = (
      f.facts.reasons as
        | { reason: string; baseline: string; risePercent: string }[]
        | undefined
    )?.[0];
    if (!r) return undefined;
    return {
      price: {
        item: String(f.facts.item),
        party: String(f.facts.party),
        currency: String(f.facts.currency),
        price: String(f.facts.price),
        baseline: r.baseline,
        risePercent: r.risePercent,
        reason: r.reason,
      },
    };
  }
  return undefined;
}

/**
 * A dismissed finding naming the document, with the dismissal (its latest
 * answer): the page's quiet line beside it (Product/UX 237 r3 S3-3).
 */
export interface DismissedFinding extends DocumentFinding {
  dismissal: {
    answer: string;
    category: string | null;
    note: string;
    by: string;
    at: string | null;
  };
}

/**
 * The open findings naming one document, for a draft tool's answer or an
 * approval view: information only, never a refusal, and outside everything
 * an approval signs. Empty when there are none (callers then add no key).
 */
export async function findingsForDocument(
  fyo: Fyo,
  schemaName: string,
  name: string,
  drafting?: { agentId: string },
  /** A batch's shared journal read (journalScope). */
  scope?: JournalScope
): Promise<DocumentFinding[]> {
  return (await documentFindings(fyo, schemaName, name, drafting, scope)).open;
}

/** The document's open findings, and its dismissed ones with their answer. */
async function documentFindings(
  fyo: Fyo,
  schemaName: string,
  name: string,
  drafting?: { agentId: string },
  scope?: JournalScope
): Promise<{ open: DocumentFinding[]; dismissed: DismissedFinding[] }> {
  // A payment's money on account is read as at the company's today (#84).
  if (fault) throw fault;
  const found =
    schemaName === 'JournalEntry'
      ? await openJournalFindingsFor(fyo, name, drafting, scope)
      : [
          ...(await openDuplicatesFor(
            fyo,
            schemaName,
            name,
            await companyToday(fyo)
          )),
          ...(schemaName === 'PurchaseInvoice'
            ? await openPriceFindingsFor(fyo, name)
            : []),
        ];
  // A dismissed finding isn't open: it leaves the document's line for a
  // quiet one of its own (round 3).
  const answered = withAnswers(found, await answersByFingerprint(fyo));
  const line = (f: typeof answered[number]): DocumentFinding => ({
    rule: f.rule as Rule,
    ...(f.markers ? { markers: f.markers } : {}),
    ...(f.strength ? { strength: f.strength } : {}),
    fingerprint: f.fingerprint,
    others: f.subject.map((s) => s.name).filter((n) => n !== name),
    ...(f.facts.matchedBy ? { matchedBy: f.facts.matchedBy as string[] } : {}),
    ...(f.facts.maybeParts
      ? { maybeParts: f.facts.maybeParts as MaybeParts }
      : {}),
    ...(f.suppliers ? { suppliers: f.suppliers } : {}),
    reason: reasonOf(f),
    ...draftOf(f, name),
  });
  return {
    open: answered.filter((f) => f.status === 'open').map(line),
    dismissed: answered
      .filter((f) => f.status === 'dismissed')
      .map((f) => {
        const last = f.answers[f.answers.length - 1];
        return {
          ...line(f),
          dismissal: {
            answer: last.id,
            category: last.category,
            note: last.note,
            by: last.answeredBy,
            at: last.answeredAt,
          },
        };
      }),
  };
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
 * The document types the checks read (Product/UX 237 r2 S4-1): any other
 * gets no key at all, so no page says "the check didn't run" for a type it
 * never covers.
 */
export const CHECKED_TYPES: ReadonlySet<string> = new Set([
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
]);

/**
 * `{ controlFindings }` for a document with open findings, and
 * `{ controlFindingsDismissed }` with dismissed ones (round 3); `{}` with
 * neither, so an answer with none is byte-identical to one before issue 237. Beside a
 * draft tool's answer or an approval view only: never in what is signed.
 * Never throws (see above).
 */
export async function withControlFindings(
  fyo: Fyo,
  doc: { schemaName: string; name: string },
  /** A journal-entry draft tool's own call (see openJournalFindingsFor). */
  drafting?: { agentId: string },
  /** A batch's shared journal read (journalScope). */
  scope?: JournalScope
): Promise<
  {
    controlFindings?: DocumentFinding[];
    controlFindingsDismissed?: DismissedFinding[];
  } & Unavailable
> {
  if (!CHECKED_TYPES.has(doc.schemaName)) return {};
  try {
    const { open, dismissed } = await documentFindings(
      fyo,
      doc.schemaName,
      doc.name,
      drafting,
      scope
    );
    return {
      ...(open.length ? { controlFindings: open } : {}),
      ...(dismissed.length ? { controlFindingsDismissed: dismissed } : {}),
    };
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
