/**
 * Pacioli (#109/#111, task vn11; the lead, 2026-12-17 and 2026-12-18,
 * team/task/vn11/LEAD-OK-tax-link.md): the owner says which payment a
 * contractor's tax entry is for, on the payment's page of the contractor
 * tax return.
 *
 * When the price includes the taxes, a payment's base is what it settled:
 * the money and its tax. If the tax is in an entry of its own, the books
 * don't say which payment it is for, and the payment has no figures (never
 * a guessed split). The saved answer links that entry to one payment.
 * It posts nothing and changes no entry; get_fct_return reads it:
 * - the payment's return takes the entry's tax as its own;
 * - an entry posted in the month after the payment counts in the payment's
 *   month (the tax arises when the payment is made), named in both months
 *   with the day the link was saved, since the owner may have filed one.
 *
 * Only an entry that withholds one contractor's tax and pays nothing can be
 * linked, to one payment of that contractor: an entry that pays keeps its
 * tax with its payment, and one holding several contractors' tax would be
 * a split. The entry is dated from the payment's day to the end of the
 * month after it.
 *
 * Saved with POST /api/approvals/settings `fctTaxForPayment`, the settings'
 * owner gate: one approver action per change and one FctReturnChoice row,
 * in one transaction. The agent can't save it, and the approval gate
 * doesn't read it.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  DocRef,
  docKey,
  FCT_RETURN_CHOICE,
  savedTaxLinks,
  TAX_FOR_PAYMENT,
} from 'models/regionalModels/vn/fctReturnChoices';
import { parseUnits, Units, ZERO } from './decimal';
import { fieldError } from './errors';
import { ledgerDateToISO } from './money';
import { recordApproverAction } from './selfApproval';
import { accountKinds } from './tools/taxLedger';
import { addDays, afterWeekend } from 'regional/vnTaxDeadlines';

export const SET_TAX_FOR_PAYMENT_ACTION = 'set_fct_tax_for_payment';
/** The form's first month (Circular 89/2026, in force 1 July 2026). */
const FIRST_DAY = '2026-07-01';
const NOTHING = 'Nothing was saved.';
const PREFIX = 'fctTaxForPayment.';
const KINDS = ['JournalEntry', 'Payment'];
/** The rule the due date follows (fctReturn.ts's FCT_DUE_NOTE). */
const DUE_RULE =
  'the 10th day counted from the day after it, Circular 89/2026 Art. 30.2(a) and Decree 252/2026 Art. 10(1); the tax the same day, Law 108/2025 Art. 14(1)(a)';

const u = (v: unknown): Units => parseUnits(String(v ?? '0')) ?? ZERO;
/** The last day of the month after `date`'s. */
export function linkLimit(date: string): string {
  const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) + 1;
  const y = Math.floor(months / 12);
  const m = (months % 12) + 1;
  return addDays(`${y}-${String(m).padStart(2, '0')}-01`, -1);
}

/** What one posted document does to the contractor accounts. */
export interface EntryShape {
  ref: DocRef;
  date: string;
  /** Parties whose payable it debits. */
  parties: string[];
  money: Units;
  tax: Units;
}

/** Each named document, as posted (null: not posted, or cancelled). */
export async function entryShapes(
  fyo: Fyo,
  refs: DocRef[]
): Promise<Map<string, EntryShape | null>> {
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType'],
  })) as { name: string; accountNumber?: string; accountType?: string }[];
  const payables = new Set(
    accounts.filter((a) => a.accountType === 'Payable').map((a) => a.name)
  );
  const taxes = new Set(
    accounts
      .filter(
        (a) =>
          (a.accountNumber ?? '').startsWith('3331') ||
          a.accountNumber === '3334'
      )
      .map((a) => a.name)
  );
  const kinds = await accountKinds(fyo);
  const out = new Map<string, EntryShape | null>();
  for (const ref of refs) {
    out.set(docKey(ref), null);
    if (!KINDS.includes(ref.schemaName)) continue;
    const doc = (await fyo.db.getAllRaw(ref.schemaName, {
      fields: ['name', 'submitted', 'cancelled'],
      filters: { name: ref.name },
    })) as Record<string, unknown>[];
    if (!doc.length || !doc[0].submitted || doc[0].cancelled) continue;
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'debit', 'credit', 'date'],
      filters: {
        referenceType: ref.schemaName,
        referenceName: ref.name,
        reverted: false,
      } as never,
    })) as Record<string, unknown>[];
    if (!rows.length) continue;
    const net = (pred: (r: Record<string, unknown>) => boolean) =>
      rows.filter(pred).reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
    out.set(docKey(ref), {
      ref,
      date: ledgerDateToISO(rows[0].date as string) ?? '',
      parties: [
        ...new Set(
          rows
            .filter(
              (r) =>
                r.party &&
                payables.has(String(r.account)) &&
                u(r.debit) > u(r.credit)
            )
            .map((r) => String(r.party))
        ),
      ],
      money: net((r) => kinds.money.has(String(r.account))),
      tax: net((r) => taxes.has(String(r.account))),
    });
  }
  return out;
}

const refIn = (v: { schemaName: string; name: string }): DocRef => ({
  schemaName: v.schemaName.trim(),
  name: v.name.trim(),
});

export async function setFctTaxForPayment(
  fyo: Fyo,
  input: {
    party: string;
    withholding: { schemaName: string; name: string };
    payment: { schemaName: string; name: string } | null;
  },
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  before: DocRef | null;
  after: DocRef | null;
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[FCT_RETURN_CHOICE]
  )
    throw fieldError(
      'fctTaxForPayment',
      `Which payment a contractor's tax is for is saved for a company in Vietnam only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const party = input.party.trim();
  const withholding = refIn(input.withholding);
  const payment = input.payment ? refIn(input.payment) : null;
  const linked = (await savedTaxLinks(fyo)).find(
    (l) => docKey(l.withholding) === docKey(withholding)
  );
  const before = linked ? linked.payment : null;

  const shapes = await entryShapes(
    fyo,
    payment ? [withholding, payment] : [withholding]
  );
  const w = shapes.get(docKey(withholding));
  if (payment) {
    if (!w)
      throw fieldError(
        `${PREFIX}withholding`,
        `${withholding.name} isn't a posted journal entry or payment: only a posted entry's tax can be linked. ${NOTHING}`
      );
    if (
      w.parties.length !== 1 ||
      w.parties[0] !== party ||
      w.money !== ZERO ||
      w.tax <= ZERO
    )
      throw fieldError(
        `${PREFIX}withholding`,
        w.money !== ZERO && w.parties.includes(party)
          ? `${withholding.name} pays ${party} too, so its tax stays with that payment. Only an entry that withholds the tax and pays nothing can be linked. ${NOTHING}`
          : w.parties.length > 1
          ? `${withholding.name} holds the tax of ${w.parties.join(
              ', '
            )}: linking it to one payment would split it. Record each contractor's tax in its own entry. ${NOTHING}`
          : `${withholding.name} doesn't withhold ${party}'s tax (it should debit their payable and credit 3331 or 3334, and pay nothing). ${NOTHING}`
      );
    if (docKey(payment) === docKey(withholding))
      throw fieldError(
        `${PREFIX}payment`,
        `An entry can't be linked to itself. ${NOTHING}`
      );
    const pay = shapes.get(docKey(payment));
    if (!pay || !pay.parties.includes(party) || pay.money <= ZERO)
      throw fieldError(
        `${PREFIX}payment`,
        `${payment.name} isn't a posted payment to ${party} (it should debit their payable and credit bank or cash). ${NOTHING}`
      );
    if (pay.date < FIRST_DAY)
      throw fieldError(
        `${PREFIX}payment`,
        `${payment.name} is dated ${pay.date}, before July 2026: Pacioli gives no contractor return for it (Circular 89/2026 Art. 100.1). ${NOTHING}`
      );
    const limit = linkLimit(pay.date);
    if (w.date < pay.date || w.date > limit) {
      const due = afterWeekend(addDays(pay.date, 10));
      const today = await companyToday(fyo);
      throw fieldError(
        `${PREFIX}withholding`,
        `${withholding.name} is dated ${w.date}: a tax entry can be linked to ${
          payment.name
        } only from its day, ${
          pay.date
        }, to ${limit}, the end of the month after it.${
          today > due
            ? ` The payment's return was due on ${due} (${DUE_RULE}), and that has passed.`
            : ` The payment's return is due on ${due} (${DUE_RULE}).`
        } To file it, the owner asks the accountant which payment the tax is for; the form can be filled in from these entries. To see the figures here, cancel the entries and record the payment with its own tax in one entry; each step needs approval, and a closed month must be reopened first. ${NOTHING}`
      );
    }
  } else if (!before) {
    return {
      before,
      after: null,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${withholding.name} isn't linked to a payment.`,
    };
  }
  if (before && payment && docKey(before) === docKey(payment))
    return {
      before,
      after: payment,
      changed: false,
      actionId: null,
      words: `Nothing changed: ${withholding.name}'s tax is already for ${payment.name}.`,
    };

  const today = await companyToday(fyo);
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_TAX_FOR_PAYMENT_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { party, withholding, before, after: payment },
    });
    await fyo.doc
      .getNewDoc(FCT_RETURN_CHOICE, {
        choice: TAX_FOR_PAYMENT,
        year: (w?.date || today).slice(0, 4),
        value: JSON.stringify({ party, withholding, payment }),
        approverId: who.approverId,
        reason: who.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return {
    before,
    after: payment,
    changed: true,
    actionId,
    words: payment
      ? `Saved: the tax in ${withholding.name} is for ${party}'s payment ${
          payment.name
        }${
          before ? ` (it was for ${before.name})` : ''
        }. Recorded as ${actionId}.`
      : `Saved: the tax in ${withholding.name} is no longer linked to ${
          before!.name
        }. Recorded as ${actionId}.`,
  };
}
