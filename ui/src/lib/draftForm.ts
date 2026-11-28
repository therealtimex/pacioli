/**
 * A journal entry drafted by a person in the UI (#11): the form's state, the
 * checks the page makes before sending, and the body it sends to
 * POST /api/ui/drafts/journal-entry. No Vue, no DOM.
 *
 * The page's checks mirror the core's so the Human hears about a problem at
 * the field before saving: two lines at least, one account per line, one
 * side per line, amounts plain and within the currency's decimals, and
 * debits equal to credits. Accounts and parties are the core's to judge
 * (it knows the chart and the party roles): its field errors come back
 * from the route and are shown at the same fields (serverIssues).
 */
import { toUnits, unitsToString } from './money';

export interface JournalLineForm {
  account: string;
  party: string;
  debit: string;
  credit: string;
}

export interface JournalForm {
  date: string;
  userRemark: string;
  referenceNumber: string;
  lines: JournalLineForm[];
}

export function emptyLine(): JournalLineForm {
  return { account: '', party: '', debit: '', credit: '' };
}

export function newJournalForm(today: string): JournalForm {
  return {
    date: today,
    userRemark: '',
    referenceNumber: '',
    lines: [emptyLine(), emptyLine()],
  };
}

/** A plain non-negative amount within `decimals` places; '' is "none". */
export function amountIssue(value: string, decimals: number): string | null {
  const v = value.trim();
  if (!v) return null;
  if (!/^\d+(\.\d+)?$/.test(v)) return 'draft.issue.amountFormat';
  const frac = v.split('.')[1] ?? '';
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals)))
    return decimals === 0
      ? 'draft.issue.amountWhole'
      : 'draft.issue.amountDecimals';
  return null;
}

/** Totals as exact decimals, and whether they balance. */
export function journalTotals(lines: JournalLineForm[]): {
  debit: string;
  credit: string;
  difference: string;
  balanced: boolean;
} {
  let debit = 0n;
  let credit = 0n;
  for (const l of lines) {
    debit += toUnits(l.debit.trim()) ?? 0n;
    credit += toUnits(l.credit.trim()) ?? 0n;
  }
  return {
    debit: unitsToString(debit),
    credit: unitsToString(credit),
    difference: unitsToString(debit - credit),
    balanced: debit === credit && debit > 0n,
  };
}

export interface FormIssue {
  /** "date", "lines", or "lines[2].debit" (the route's own field paths). */
  field: string;
  /** An i18n key, or the core's own message when it came from the server. */
  key?: string;
  message?: string;
  params?: Record<string, string | number>;
}

/** Problems the page can see before saving; empty when it may be sent. */
export function journalIssues(
  form: JournalForm,
  decimals: number
): FormIssue[] {
  const out: FormIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'draft.issue.date' });
  const used = form.lines.filter(
    (l) =>
      l.account.trim() || l.debit.trim() || l.credit.trim() || l.party.trim()
  );
  if (used.length < 2)
    out.push({ field: 'lines', key: 'draft.issue.twoLines' });
  form.lines.forEach((l, i) => {
    const blank = !(
      l.account.trim() ||
      l.debit.trim() ||
      l.credit.trim() ||
      l.party.trim()
    );
    if (blank) return;
    const at = `lines[${i}]`;
    if (!l.account.trim())
      out.push({ field: `${at}.account`, key: 'draft.issue.account' });
    for (const side of ['debit', 'credit'] as const) {
      const issue = amountIssue(l[side], decimals);
      if (issue)
        out.push({ field: `${at}.${side}`, key: issue, params: { decimals } });
    }
    const d = toUnits(l.debit.trim()) ?? 0n;
    const c = toUnits(l.credit.trim()) ?? 0n;
    if (d > 0n && c > 0n)
      out.push({ field: `${at}.credit`, key: 'draft.issue.oneSide' });
    else if (
      d === 0n &&
      c === 0n &&
      !amountIssue(l.debit, decimals) &&
      !amountIssue(l.credit, decimals)
    )
      out.push({ field: `${at}.debit`, key: 'draft.issue.amount' });
  });
  const totals = journalTotals(used);
  if (
    used.length >= 2 &&
    !totals.balanced &&
    !out.some((o) => o.field.startsWith('lines['))
  )
    out.push({
      field: 'lines',
      key: 'draft.issue.balance',
      params: {
        debit: totals.debit,
        credit: totals.credit,
        difference: totals.difference,
      },
    });
  return out;
}

/** The body for POST /api/ui/drafts/journal-entry (blank lines left out). */
export function journalBody(
  form: JournalForm,
  createdBy: string,
  idempotencyKey: string
): Record<string, unknown> {
  const lines = form.lines
    .filter((l) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map((l) => {
      const d = toUnits(l.debit.trim()) ?? 0n;
      return {
        account: l.account.trim(),
        ...(d > 0n ? { debit: l.debit.trim() } : { credit: l.credit.trim() }),
        ...(l.party.trim() ? { party: l.party.trim() } : {}),
      };
    });
  return {
    createdBy,
    idempotencyKey,
    date: form.date,
    ...(form.userRemark.trim() ? { userRemark: form.userRemark.trim() } : {}),
    ...(form.referenceNumber.trim()
      ? { referenceNumber: form.referenceNumber.trim() }
      : {}),
    lines,
  };
}

/**
 * The route's field issues, mapped onto the form's fields: the core says
 * which line and which field ("lines[1].party"), in its own words. Lines
 * left blank on the page are not sent, so the route's line index is mapped
 * back to the page's.
 */
export function serverIssues(details: unknown, form: JournalForm): FormIssue[] {
  const issues =
    details &&
    typeof details === 'object' &&
    Array.isArray((details as { issues?: unknown }).issues)
      ? (details as { issues: { field?: unknown; message?: unknown }[] }).issues
      : [];
  const sent = form.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map(({ i }) => i);
  return issues.map((x) => {
    const field = String(x.field ?? '');
    const m = /^lines\[(\d+)\](.*)$/.exec(field);
    const mapped =
      m && sent[Number(m[1])] !== undefined
        ? `lines[${sent[Number(m[1])]}]${m[2]}`
        : field;
    return { field: mapped || 'form', message: String(x.message ?? '') };
  });
}

/** One key per Save, so a retried request never drafts twice. */
export function saveKey(
  now: number,
  random: () => number = Math.random
): string {
  return `je-${now.toString(36)}-${Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, '0')}`;
}
