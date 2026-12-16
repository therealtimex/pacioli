/**
 * Pacioli (#31, preview): what a US company paid each 1099 payee in a
 * calendar year, for Forms 1099-NEC and 1099-MISC.
 *
 * **What counts (lead r28):**
 * - **Payments**, by payment date, from the live ledger (`reverted` false,
 *   so a cancelled payment drops out). A payment's amount is its cash side:
 *   credits less debits on its Cash and Bank accounts, the money that moved
 *   (`amountPaid`, a write-off left out). Money paid out counts; money
 *   coming back from the payee (a refund) is netted, and listed per payee.
 *   The direction is read from the ledger, not from `paymentType`, which
 *   upstream resets from the party's role.
 * - **Journal entries that pay the payee:** an entry with a live row on a
 *   Cash or Bank account counts its rows naming the payee, debits less
 *   credits, netted per party, less what the other parties' nets on the
 *   other side offset
 *   (#62, `journalPartyAmounts`): a reclass to or from another supplier
 *   isn't a payment, and a payment netted against another supplier counts
 *   its net. Rows without a party (withholding) offset nothing, so it stays
 *   gross. An entry with no Cash or Bank row (a contra, a debit note
 *   offset) moves no money and doesn't count.
 * - **Invoices never count**, nor their dates: a January payment for a
 *   December invoice counts in January's year.
 * - **Card payments count too** (v1): the IRS has card processors report
 *   them on Form 1099-K, but Pacioli's payment methods don't mark a card.
 * - **Withholding:** reported gross. No payment carries backup withholding
 *   in Pacioli today (a payment's `taxes` move tax between tax accounts,
 *   never through Cash or Bank), so the cash side is the gross amount.
 *
 * **Thresholds** are per box and per year, from the IRS's Instructions for
 * Forms 1099-MISC and 1099-NEC, revision 12/2026
 * (https://www.irs.gov/instructions/i1099mec), for payments made in 2026.
 * Other years aren't in the table: from 2027 the amounts may be adjusted
 * for inflation and aren't published, and the 12/2026 revision doesn't state
 * 2025's. For those, every box in use needs a threshold given.
 *
 * Pacioli doesn't file with the IRS or print the forms.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { BOXES_1099, Form1099 } from 'models/regionalModels/us/payee1099';
import { isPartyLedgerAccount } from 'models/baseModels/JournalEntry/journalParty';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';

/** A box's key: `NEC-1a`, `MISC-2`. */
export type BoxKey = string;
export const boxKey = (form: string, box: string): BoxKey => `${form}-${box}`;
export const BOX_KEYS: BoxKey[] = (
  Object.keys(BOXES_1099) as Form1099[]
).flatMap((form) => Object.keys(BOXES_1099[form]).map((b) => boxKey(form, b)));

export const THRESHOLD_SOURCE =
  'IRS Instructions for Forms 1099-MISC and 1099-NEC, revision 12/2026 (https://www.irs.gov/instructions/i1099mec)';

/**
 * Each box's threshold in dollars, by the year the payments were made, as
 * the instructions above state it (verbatim: NEC box 1a "of $2,000 or
 * more"; MISC box 1 rents "$2,000 or more", box 2 royalties "$10 or more",
 * box 3 other income "$2,000 or more", box 6 medical "$2,000 or more",
 * box 10 gross proceeds to an attorney "$600 or more").
 */
export const THRESHOLDS_1099: Record<number, Record<BoxKey, string>> = {
  2026: {
    'NEC-1a': '2000.00',
    'MISC-1': '2000.00',
    'MISC-2': '10.00',
    'MISC-3': '2000.00',
    'MISC-6': '2000.00',
    'MISC-10': '600.00',
  },
};

export const FORM_1099_NOTE =
  'Preview: check each box threshold and total against the IRS instructions before filing. Every payment counts, card payments too (the IRS has card processors report those on Form 1099-K). Pacioli does not file with the IRS or print the forms.';

export interface Form1099Input {
  year: number;
  /** Per box (`NEC-1a`, `MISC-2`, …), in dollars; overrides the table. */
  thresholds?: Record<BoxKey, string>;
}

export interface Form1099Document {
  referenceType: 'Payment' | 'JournalEntry';
  name: string;
  date: string;
  /** Paid out positive; a refund from the payee negative. */
  amount: string;
}

export interface Form1099Payee {
  party: string;
  form: Form1099;
  box: string;
  boxLabel: string;
  /** The TIN's last four; the TIN itself is never returned. */
  tinLast4: string | null;
  missingTin: boolean;
  threshold: string;
  /** Paid in the year, refunds netted. */
  total: string;
  /** Payments and journal entries paying out. */
  payments: number;
  /** Money back from the payee in the year (positive), already netted. */
  refunds: string;
  documents: Form1099Document[];
}

export interface Form1099Warning {
  code: 'TIN_MISSING' | 'CURRENCY_NOT_USD' | 'NEGATIVE_TOTAL';
  message: string;
  party?: string;
}

export interface Form1099Result {
  year: number;
  currency: string;
  /** Per box: the threshold used, and where it came from. */
  thresholds: Record<BoxKey, { amount: string; source: string }>;
  reportable: Form1099Payee[];
  belowThreshold: Form1099Payee[];
  /** Suppliers paid in the year that aren't 1099 payees, by name. */
  nonPayeesPaid: string[];
  /** The same suppliers with what each was paid, refunds taken off. */
  nonPayeeTotals: { party: string; total: string }[];
  warnings: Form1099Warning[];
  note: string;
}

const MONEY = /^\d+(\.\d+)?$/;

/** The threshold of each box in use, or the boxes that have none. */
function thresholdsFor(
  fyo: Fyo,
  year: number,
  used: BoxKey[],
  given: Record<BoxKey, string> | undefined
): Record<BoxKey, { amount: Money; source: string }> {
  for (const [k, v] of Object.entries(given ?? {})) {
    if (!BOX_KEYS.includes(k)) {
      throw new ValidationError(
        `thresholds: ${k} is not a box Pacioli totals (${BOX_KEYS.join(', ')})`
      );
    }
    if (!MONEY.test(v)) {
      throw new ValidationError(
        `thresholds.${k}: a decimal amount in dollars, e.g. "2000.00"`
      );
    }
  }
  const table = THRESHOLDS_1099[year] ?? {};
  const out: Record<BoxKey, { amount: Money; source: string }> = {};
  const missing: BoxKey[] = [];
  for (const k of used) {
    if (given?.[k] !== undefined) {
      out[k] = { amount: fyo.pesa(given[k]), source: 'given' };
    } else if (table[k] !== undefined) {
      out[k] = { amount: fyo.pesa(table[k]), source: THRESHOLD_SOURCE };
    } else {
      missing.push(k);
    }
  }
  if (missing.length) {
    throw new ValidationError(
      `thresholds: Pacioli has no IRS threshold for ${year} (it has ${Object.keys(
        THRESHOLDS_1099
      ).join(
        ', '
      )}, from the ${THRESHOLD_SOURCE}; from 2027 the amounts may be adjusted for inflation). Give one for each box in use: ${missing.join(
        ', '
      )}.`
    );
  }
  return out;
}

/**
 * #62 (lead r34; verifier-2 r29): what each party's rows in one journal
 * entry come to. Each party is netted first (its debits less its credits in
 * the entry), then the parties' nets offset each other: the parties with a
 * debit net are offset by those with a credit net, shared among them by
 * their nets, and no party is offset past its own net (the other way round
 * too). Rows without a party (cash, bank, withholding, an expense) offset
 * nothing, so a payment with withholding stays gross.
 *
 * So the debit nets come to `pos × (1 − neg / pos)` and the credit nets to
 * nothing when `pos ≥ neg` (and the other way round), where `pos` and `neg`
 * are the sums of the debit and credit nets. In an entry of party rows and
 * cash rows, the amounts add up to the cash paid out.
 *
 * - A reclass between two suppliers (Dr A 5,000 / Cr B 5,000) is 0 for both,
 *   whatever else the entry holds (a bank charge on the same entry).
 * - A payment netted against another supplier (Dr A 1,000 / Cr Bank 600 /
 *   Cr B 400): A 600.
 * - A refund (Dr Bank 300 / Cr A 300): A −300, nothing offsetting it.
 * - Two parties paid (Dr A 1,000, Dr C 500 / Cr Bank 1,200, Cr B 300):
 *   A 800, C 400.
 * - A party's own correction (Dr B 500 / Cr B 500) nets to nothing and
 *   offsets no one.
 *
 * `rows` are the entry's party rows off the cash accounts.
 */
export function journalPartyAmounts(
  rows: { party: string; debit: Money; credit: Money }[],
  zero: Money
): Map<string, Money> {
  const nets = new Map<string, Money>();
  for (const r of rows) {
    nets.set(r.party, (nets.get(r.party) ?? zero).add(r.debit).sub(r.credit));
  }
  let pos = zero;
  let neg = zero;
  for (const net of nets.values()) {
    if (net.isPositive()) pos = pos.add(net);
    else if (net.isNegative()) neg = neg.sub(net);
  }
  // The side with the larger total keeps the part the other doesn't offset;
  // the other side is offset in full.
  const out = new Map<string, Money>();
  for (const [party, net] of nets) {
    const mine = net.isPositive() ? pos : neg;
    const theirs = net.isPositive() ? neg : pos;
    out.set(
      party,
      net.isZero() || theirs.gte(mine)
        ? zero
        : net.sub(net.mul(theirs.float).div(mine.float))
    );
  }
  return out;
}

export async function getForm1099Totals(
  fyo: Fyo,
  input: Form1099Input
): Promise<Form1099Result> {
  const { year } = input;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ValidationError(`year: a calendar year, e.g. 2026`);
  }
  const currency = fyo.singles.SystemSettings?.currency ?? '';
  const zero = fyo.pesa(0);
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;

  type PayeeRow = {
    name: string;
    form1099: Form1099;
    box1099: string;
    tin: string | null;
  };
  const payees = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', 'form1099', 'box1099', 'tin'],
    filters: { is1099Payee: true },
    orderBy: 'name',
    order: 'asc',
  })) as PayeeRow[];
  const payeeOf = new Map(payees.map((p) => [p.name, p]));

  const used = [
    ...new Set(payees.map((p) => boxKey(p.form1099, p.box1099))),
  ].sort((a, b) => BOX_KEYS.indexOf(a) - BOX_KEYS.indexOf(b));
  const thresholds = thresholdsFor(fyo, year, used, input.thresholds);

  const cash = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: ['in', ['Cash', 'Bank']] },
      })) as { name: string }[]
    ).map((a) => a.name)
  );

  // #91 v3 (core-dev P2): only the party rows a journal entry could carry
  // before #91. A donor's row on a contribution (Income) account is a gift,
  // not a refund from a payee.
  const partySide = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountType', 'rootType'],
      })) as { name: string; accountType?: string; rootType?: string }[]
    )
      .filter((a) => isPartyLedgerAccount(a.accountType, a.rootType))
      .map((a) => a.name)
  );

  type Row = {
    account: string;
    party: string | null;
    debit: unknown;
    credit: unknown;
    referenceType: string;
    referenceName: string;
    date: unknown;
  };
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'account',
        'party',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
        'date',
      ],
      filters: {
        reverted: false,
        referenceType: ['in', ['Payment', 'JournalEntry']],
      },
    })) as Row[]
  )
    .map((r) => ({ ...r, day: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.day >= from && r.day <= to);

  // Each document's rows, and each payment's party.
  const byDoc = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = `${r.referenceType}\0${r.referenceName}`;
    byDoc.set(k, [...(byDoc.get(k) ?? []), r]);
  }
  const paymentNames = [
    ...new Set(
      rows
        .filter((r) => r.referenceType === 'Payment')
        .map((r) => r.referenceName)
    ),
  ];
  const paymentParty = new Map(
    (
      (paymentNames.length
        ? await fyo.db.getAllRaw(ModelNameEnum.Payment, {
            fields: ['name', 'party'],
            filters: { name: ['in', paymentNames] },
          })
        : []) as { name: string; party: string | null }[]
    ).map((p) => [p.name, p.party])
  );
  const supplier = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Party, {
        fields: ['name'],
        filters: { role: ['in', ['Supplier', 'Both']] },
      })) as { name: string }[]
    ).map((p) => p.name)
  );

  const money = (v: unknown) => fyo.pesa((v as string | number) ?? 0);
  const docs = new Map<string, Form1099Document[]>();
  const nonPayees = new Set<string>();
  const nonPayeeTotal = new Map<string, Money>();
  const add = (party: string, d: Form1099Document) =>
    docs.set(party, [...(docs.get(party) ?? []), d]);
  // A supplier that isn't a payee: listed once something was paid to it,
  // its total as a payee's is (refunds taken off).
  const notPayee = (party: string, paid: Money) => {
    if (paid.isPositive()) nonPayees.add(party);
    nonPayeeTotal.set(
      party,
      (nonPayeeTotal.get(party) ?? zero).add(money(paid.round(decimals)))
    );
  };

  for (const [k, docRows] of byDoc) {
    const [referenceType, name] = k.split('\0') as [
      'Payment' | 'JournalEntry',
      string
    ];
    const date = docRows.map((r) => r.day).sort()[0];
    const onCash = docRows.filter((r) => cash.has(r.account));
    if (!onCash.length) continue; // no money moved (a contra)
    if (referenceType === 'Payment') {
      const party = paymentParty.get(name);
      if (!party) continue;
      const paid = onCash.reduce(
        (sum: Money, r) => sum.add(money(r.credit)).sub(money(r.debit)),
        zero
      );
      if (paid.isZero()) continue;
      if (payeeOf.has(party)) {
        add(party, { referenceType, name, date, amount: paid.round(decimals) });
      } else if (supplier.has(party)) {
        notPayee(party, paid);
      }
      continue;
    }
    // A journal entry: its rows naming a party, off the cash accounts, each
    // party netted, then offset by the other parties' nets (#62).
    const perParty = journalPartyAmounts(
      docRows
        .filter(
          (r) => r.party && !cash.has(r.account) && partySide.has(r.account)
        )
        .map((r) => ({
          party: r.party as string,
          debit: money(r.debit),
          credit: money(r.credit),
        })),
      zero
    );
    for (const [party, paid] of perParty) {
      if (paid.isZero()) continue;
      if (payeeOf.has(party)) {
        add(party, { referenceType, name, date, amount: paid.round(decimals) });
      } else if (supplier.has(party)) {
        notPayee(party, paid);
      }
    }
  }

  const warnings: Form1099Warning[] = [];
  if (currency !== 'USD') {
    warnings.push({
      code: 'CURRENCY_NOT_USD',
      message: `The company's currency is ${
        currency || 'not set'
      }; the IRS thresholds are in US dollars, and the totals are in ${
        currency || 'the company currency'
      }.`,
    });
  }
  const reportable: Form1099Payee[] = [];
  const belowThreshold: Form1099Payee[] = [];
  for (const p of payees) {
    const key = boxKey(p.form1099, p.box1099);
    const threshold = thresholds[key].amount;
    const list = (docs.get(p.name) ?? []).sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.referenceType.localeCompare(b.referenceType) ||
        a.name.localeCompare(b.name)
    );
    const total = list.reduce((s: Money, d) => s.add(money(d.amount)), zero);
    const refunds = list
      .filter((d) => d.amount.startsWith('-'))
      .reduce((s: Money, d) => s.sub(money(d.amount)), zero);
    const tin = p.tin || null;
    const row: Form1099Payee = {
      party: p.name,
      form: p.form1099,
      box: p.box1099,
      boxLabel: BOXES_1099[p.form1099]?.[p.box1099] ?? '',
      tinLast4: tin ? tin.slice(-4) : null,
      missingTin: !tin,
      threshold: threshold.round(decimals),
      total: total.round(decimals),
      payments: list.filter((d) => !d.amount.startsWith('-')).length,
      refunds: refunds.round(decimals),
      documents: list,
    };
    if (total.isNegative()) {
      warnings.push({
        code: 'NEGATIVE_TOTAL',
        party: p.name,
        message: `${p.name}: refunds in ${year} exceed what was paid (${row.total}).`,
      });
    }
    if (total.gte(threshold) && !total.isZero()) {
      reportable.push(row);
      if (!tin) {
        warnings.push({
          code: 'TIN_MISSING',
          party: p.name,
          message: `${p.name} is reportable for ${year} but has no TIN (set_party_1099).`,
        });
      }
    } else {
      belowThreshold.push(row);
    }
  }
  const order = (a: Form1099Payee, b: Form1099Payee) =>
    BOX_KEYS.indexOf(boxKey(a.form, a.box)) -
      BOX_KEYS.indexOf(boxKey(b.form, b.box)) || a.party.localeCompare(b.party);
  reportable.sort(order);
  belowThreshold.sort(order);

  return {
    year,
    currency,
    thresholds: Object.fromEntries(
      Object.entries(thresholds).map(([k, v]) => [
        k,
        { amount: v.amount.round(decimals), source: v.source },
      ])
    ),
    reportable,
    belowThreshold,
    nonPayeesPaid: [...nonPayees].sort(),
    nonPayeeTotals: [...nonPayees].sort().map((party) => ({
      party,
      total: (nonPayeeTotal.get(party) ?? zero).round(decimals),
    })),
    warnings,
    note: FORM_1099_NOTE,
  };
}
