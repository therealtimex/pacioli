/**
 * Why a recurring document's period was skipped, for a person, and what one
 * period of a template is worth. By the template, its party and its accounts
 * as they are today (finance-architect): a stored run often has a general code
 * only, and what refused it then may be in order now.
 */
import type { Fyo } from 'fyo';
import { getPeriodLock } from 'models/closing/periodLock';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { vatCutOn } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import { companyCurrency } from '../helpers';
import { inParts } from '../salesAcrossPeriods';
import { VAT_CUT_ENDED } from '../vatCut';
import type { RecurringCause as Cause } from '../viewTypes';
import { isTaxRefusal, Run, Template } from './recurring';

type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const linesOf = (t: Template) => (t.body.items ?? t.body.lines ?? []) as Row[];

/** The accounts of its lines: named there, or its items' own. */
async function accountsOf(fyo: Fyo, t: Template): Promise<Row[]> {
  const lines = linesOf(t);
  const named = lines.map((l) => str(l.account)).filter(Boolean);
  if (t.documentType !== 'JournalEntry') {
    const field =
      t.documentType === 'SalesInvoice' ? 'incomeAccount' : 'expenseAccount';
    const items = (await inParts(
      fyo,
      ModelNameEnum.Item,
      ['name', field],
      'name',
      lines.filter((l) => !l.account).map((l) => str(l.item))
    )) as Row[];
    named.push(...items.map((i) => str(i[field])));
  }
  return (await inParts(
    fyo,
    ModelNameEnum.Account,
    ['name', 'accountNumber', 'accountType', 'rootType', 'disabled'],
    'name',
    named
  )) as Row[];
}

export async function causeOf(fyo: Fyo, t: Template, run: Run): Promise<Cause> {
  if (run.code === 'PERIOD_LOCKED') {
    const { lockDate } = await getPeriodLock(fyo);
    // Opened again since: it can be drafted on its own day.
    return lockDate && run.period <= lockDate
      ? { is: 'closed', about: lockDate }
      : { is: 'again', about: null };
  }
  if (run.code === VAT_CUT_ENDED)
    return { is: 'vatCut', about: (await vatCutOn(fyo, run.period)).through };
  if (isTaxRefusal(run.code)) return { is: 'taxSide', about: null };
  const party = str(t.body.party);
  if (party) {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      filters: { name: party },
    })) as Row[];
    if (!row) return { is: 'party', about: party };
    const isExempt = exemptionIn({
      customerTaxExempt: Number(row.salesTaxExempt ?? 0),
      exemptionCertificate: row.exemptionCertificate,
    });
    if (
      t.documentType === 'SalesInvoice' &&
      isExempt &&
      /exempt/i.test(run.reason ?? '')
    )
      return { is: 'exempt', about: party };
  }
  const off = (await accountsOf(fyo, t)).find((a) => Number(a.disabled));
  if (off) return { is: 'account', about: str(off.name) };
  return {
    is: 'other',
    // What a redraft kept of the run before is for the agent.
    about: (run.reason ?? run.code ?? '').replace(/ \(before: .*\)$/s, ''),
  };
}

/** Vietnam: tax, wages, union fee, insurance (333, 334, 3382 to 3386). */
const OWED_VN = /^(333|334|338[2-6])/;

/**
 * An entry on an account that holds what is owed to the State or to staff.
 * The tax calendar reads what is booked, so without it no day is named.
 */
export async function isOwed(fyo: Fyo, t: Template): Promise<boolean> {
  if (t.documentType !== 'JournalEntry') return false;
  const isVn = fyo.singles.SystemSettings?.countryCode === 'vn';
  return (await accountsOf(fyo, t)).some(
    (a) =>
      (a.rootType === 'Liability' && a.accountType === 'Tax') ||
      (isVn && OWED_VN.test(str(a.accountNumber)))
  );
}

/** Before tax and discounts: enough to tell what one period is about. */
export function eachOf(
  fyo: Fyo,
  t: Template
): { amount: string; currency: string } | null {
  let sum = ZERO;
  for (const l of linesOf(t)) {
    const isEntry = t.documentType === 'JournalEntry';
    if (!isEntry && (l.discountPercent || l.discountAmount)) return null;
    const amount = isEntry
      ? parseUnits(l.debit ?? '0')
      : l.rate === undefined || l.rate === null
      ? null
      : parseUnits((Number(l.quantity ?? 1) * Number(l.rate)).toFixed(2));
    if (amount === null || amount === undefined) return null;
    sum += amount;
  }
  return sum > ZERO && !t.body.discount
    ? { amount: formatUnits(sum), currency: companyCurrency(fyo) }
    : null;
}
