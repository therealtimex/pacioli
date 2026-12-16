/**
 * Pacioli (#109 part 4, task 109q, preview): `get_fct_return`, Vietnam's
 * foreign contractor tax return, Mẫu số 01/NTNN Part I: the VAT and CIT the
 * Vietnamese party withholds and pays for a foreign contractor (the direct
 * method), for a month, from the payments to the contractors the caller
 * names, tied to 3331 and 3334. Read-only; Pacioli never files or submits it.
 *
 * The form and the procedure: Circular 89/2026/TT-BTC (in force 1 July
 * 2026), read in the signed text:
 * - Art. 30.2(a), pp. 72–73: under the direct method the Vietnamese party
 *   withholds and declares on each payment, or by month when it pays a
 *   contractor several times in a month;
 * - Appendix I point 15.2 (p. 229): the dossier is 01/NTNN;
 * - 01/NTNN, pp. 475–477: [01a] a payment or [01b] a month; Part I columns
 *   (1)–(14), one row per contractor and business line (note (*));
 * - Art. 99.3(b), p. 197: Circular 103/2014 (the old FCT circular, with its
 *   rate tables) is repealed.
 *
 * The rates, read in reproductions of the texts (the Công báo copy of
 * Circular 69/2025 on vnuf.edu.vn; Decree 320/2025 on luatnguyen.vn;
 * Circular 20/2026 on expertis.vn), not the gazette itself:
 * - VAT % on revenue: Circular 69/2025/TT-BTC Art. 9.6(a) → VAT Law Art.
 *   12.2(b) and Appendix I: groups 1% / 5% / 3% / 2%;
 * - CIT % on revenue: Decree 320/2025/NĐ-CP Art. 12.3 (a)–(k), applied by
 *   Circular 20/2026/TT-BTC Art. 7.5;
 * - the base: the whole revenue before the taxes (Circular 69 Art. 9.4(a);
 *   Circular 20 Art. 7.3), so both taxes have one base. A price that
 *   excludes the taxes is grossed up once: base = net / (1 − VAT% − CIT%),
 *   the one amount that satisfies Circular 69 Art. 9.5(a) and Circular 20
 *   Art. 7.4(a) together.
 *
 * The books can't tell who is a foreign contractor, its business line,
 * whether its price includes the taxes, or a treaty relief, so the caller
 * names each contractor with them; a contractor missing any is listed in
 * `undecided` with no figures, and an unnamed supplier in a foreign
 * currency that was paid in the month in `possibleContractors`.
 *
 * Per contractor, from the posted documents dated in the month that debit
 * its payable (a line with the contractor as party on a Payable account):
 * - a payment: the document also credits bank or cash; (5) is the money
 *   paid, (6) its date;
 * - a withholding: the document credits 3331 (and sub-accounts) or 3334;
 *   that credit is the contractor's tax in the ledger.
 * The base is the payable settled (payments and withholdings) for a price
 * that includes the taxes, and the money paid, grossed up, for one that
 * excludes them.
 *
 * #111 P4 (task p111): a party's stored defaults (`foreignContractor` and
 * its fct* fields on the Vietnamese Party, models/regionalModels/vn/
 * fctParty.ts). Every party with `foreignContractor` on is in the return
 * even when `contractors` leaves it out, and a default the call leaves out
 * is read from the party; a value given in the call wins. A document that
 * settles one contractor's foreign-currency payable (its payable rows carry
 * a foreign amount) adds back its exchange difference (Dr the exchange loss
 * account, less Cr the exchange gain account, AccountingSettings): the core
 * posts the payable at the invoice's book value, while the tax was
 * withheld on the đồng at the payment's rate (create_draft_payment's
 * voucher, ../fct/fctVoucher.ts). VND documents are unchanged.
 */
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { requireVietnam } from './payroll';
import { TAX_RETURN_PREVIEW_NOTE } from './pitReturn';
import { accountKinds, taxMoney as money } from './taxLedger';
import { vatPeriod } from './taxPeriod';
import { companyCurrency } from '../helpers';
import { ledgerDateToISO } from '../money';
import { fctVndDocuments } from '../fct/vndFigures';
import { vndToBooks, unitDecimals } from '../payroll/vndPosting';
import {
  fctDefaultsOf,
  FCT_PARTY_FIELDS,
  hasFctFields,
} from 'models/regionalModels/vn/fctParty';

export const FCT_RETURN_FORM_FROM = '2026-07-01';

/** A dated rate: `from` the first day it applies. */
export interface Rate {
  from: string;
  percent: number;
  source: string;
  read: string;
}

const VAT_READ =
  'read in the Công báo copy of Circular 69/2025/TT-BTC (Số 923+924, 18 July 2025), a reproduction on a private host (vnuf.edu.vn), not the gazette; in force 1 July 2025 (Art. 10.1)';
const CIT_READ =
  'read in a reproduction of Decree 320/2025/NĐ-CP (15 December 2025) on a private host (luatnguyen.vn), not the gazette; it applies from the 2025 CIT period (Art. 24.1); Circular 20/2026/TT-BTC Art. 7.5(a) (expertis.vn reproduction) applies it to foreign contractors';

/**
 * The lead, 2026-12-16 (H-111-11): Decree 174/2025 Art. 1(2)(b) cuts a
 * percentage-of-revenue VAT by 20% until 31 December 2026 "when issuing an
 * invoice", and doesn't mention foreign contractors. Said for periods in
 * 2026 only; the figures stay at the full rate until an accountant answers.
 */
export const FCT_VAT_CUT_NOTE =
  "The VAT here is at the full rate. Until 31 December 2026 some goods and services have a temporary VAT cut (Decree 174/2025). Whether it reaches a foreign contractor whose tax is withheld isn't settled: ask your accountant.";

/**
 * Circular 69/2025 Appendix I: the groups of VAT Law Art. 12.2(b), and the
 * case where VAT under this tax doesn't apply (Art. 9.2), for the
 * accountant to choose.
 */
export const FCT_VAT_RATES: Record<string, Rate[]> = {
  goods: [
    {
      from: '2025-07-01',
      percent: 1,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 1',
      read: VAT_READ,
    },
  ],
  services: [
    {
      from: '2025-07-01',
      percent: 5,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 2',
      read: VAT_READ,
    },
  ],
  productionTransportConstructionWithMaterials: [
    {
      from: '2025-07-01',
      percent: 3,
      source:
        'Circular 69/2025/TT-BTC, Appendix I, group 3 (and Art. 9.6(b)–(c): an unsplit construction or machinery-with-service contract is 3%)',
      read: VAT_READ,
    },
  ],
  other: [
    {
      from: '2025-07-01',
      percent: 2,
      source: 'Circular 69/2025/TT-BTC, Appendix I, group 4',
      read: VAT_READ,
    },
  ],
  notSubject: [
    {
      from: '2025-07-01',
      percent: 0,
      source:
        'Circular 69/2025/TT-BTC, Art. 9.2 (cases outside this VAT) or a VAT-exempt supply: the accountant’s reading',
      read: VAT_READ,
    },
  ],
};

const cit = (percent: number, point: string, what: string): Rate[] => [
  {
    from: '2025-01-01',
    percent,
    source: `Decree 320/2025/NĐ-CP, Art. 12.3(${point}): ${what}`,
    read: CIT_READ,
  },
];

/** Decree 320/2025 Art. 12.3, (a)–(k). */
export const FCT_CIT_RATES: Record<string, Rate[]> = {
  services: cit(5, 'a', 'services'),
  hotelRestaurantCasinoManagement: cit(
    10,
    'a',
    'management of restaurants, hotels, casinos'
  ),
  servicesWithGoodsUnsplit: cit(
    2,
    'a',
    'services with goods, the values not split'
  ),
  goods: cit(
    1,
    'b',
    'goods supplied and distributed in Vietnam (on-the-spot import or export, Incoterms)'
  ),
  royalties: cit(10, 'c', 'royalties'),
  aircraftShipLease: cit(
    2,
    'd',
    'leasing aircraft, helicopters, gliders (engines, parts), ships'
  ),
  machineryLease: cit(
    5,
    'đ',
    'leasing drilling rigs, machinery, equipment, vehicles'
  ),
  interest: cit(5, 'e', 'loan interest'),
  securitiesReinsurance: cit(
    0.1,
    'g',
    'securities transfers; reinsurance ceded abroad'
  ),
  derivatives: cit(2, 'h', 'derivative financial services'),
  capitalTransfer: cit(2, 'i', 'capital transfers'),
  constructionTransportOther: cit(
    2,
    'k',
    'construction, transport and other activities'
  ),
  notSubject: cit(
    0,
    'a–k',
    'none: income outside this CIT (Decree 320/2025 Art. 2), the accountant’s reading'
  ),
};

export const rateOn = (table: Rate[], date: string) => {
  let found: Rate | undefined;
  for (const r of table) if (r.from <= date) found = r;
  return found;
};

export const FCT_VAT_GROUPS = Object.keys(FCT_VAT_RATES) as [
  string,
  ...string[]
];
export const FCT_CIT_LINES = Object.keys(FCT_CIT_RATES) as [
  string,
  ...string[]
];

export const contractorSpec = s.object({
  party: s.string({
    min: 1,
    max: 140,
    description:
      'The foreign contractor: an existing Party, by its exact name.',
  }),
  vatGroup: s.optional(
    s.enum(
      FCT_VAT_GROUPS,
      'The VAT group of what it supplies (Circular 69/2025 Appendix I): goods 1%, services 5%, productionTransportConstructionWithMaterials 3%, other 2%; notSubject when VAT under this tax doesn’t apply (Art. 9.2) or the supply is exempt. A contract whose activities aren’t split takes the highest (Art. 9.6(b)). Missing: undecided.'
    )
  ),
  citLine: s.optional(
    s.enum(
      FCT_CIT_LINES,
      'The CIT line (Decree 320/2025 Art. 12.3): services 5%, hotelRestaurantCasinoManagement 10%, servicesWithGoodsUnsplit 2%, goods 1%, royalties 10%, aircraftShipLease 2%, machineryLease 5%, interest 5%, securitiesReinsurance 0.1%, derivatives 2%, capitalTransfer 2%, constructionTransportOther 2%; notSubject when none applies. Missing: undecided.'
    )
  ),
  priceIncludesTax: s.optional(
    s.boolean(
      'Whether the contract price includes the Vietnamese taxes (the contractor bears them), or not (the company bears them, so the price is grossed up). Missing: undecided.'
    )
  ),
  treatyCitReliefPercent: s.optional(
    s.int({
      min: 0,
      max: 100,
      description:
        'The share of the CIT relieved under a double tax treaty (0 for none; 100 for a full exemption), as notified on 01/HTQT (Circular 89/2026 Art. 62 ff.). Missing: undecided.',
    })
  ),
});

const input = s.object({
  period: s.string({
    max: 7,
    description:
      'The month declared, "YYYY-MM" (the form’s [01b]; a contractor paid once in the month reads its one payment row as [01a]). From 2026-07.',
  }),
  contractors: s.optional(
    s.array(contractorSpec, {
      min: 0,
      max: 200,
      description:
        'The foreign contractors the company withholds for, with what the books can’t decide. Optional (#111 P4): every party marked as a foreign contractor is included with its stored defaults; a value given here wins over the stored one.',
    })
  ),
  vatAccount: s.optional(
    s.string({
      max: 40,
      description:
        'The VAT withheld: this account and its sub-accounts by code; default 3331.',
    })
  ),
  citAccount: s.optional(
    s.string({
      max: 40,
      description: 'The CIT withheld: default 3334.',
    })
  ),
});
type Args = InferShape<typeof input.shape>;
type Contractor = NonNullable<Args['contractors']>[number];
const DECIDED = [
  'vatGroup',
  'citLine',
  'priceIncludesTax',
  'treatyCitReliefPercent',
] as const;

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
/** #111 P4: the Party form's labels (Product/UX R1). */
const FIELD_WORDS: Record<typeof DECIDED[number], string> = {
  vatGroup: 'VAT rate',
  citLine: 'CIT rate',
  priceIncludesTax: 'contract price',
  treatyCitReliefPercent: 'treaty relief',
};
const CALL_NOTE = 'As given in this request.';
/** A percent as parts per million (0.1% → 1,000). */
const ppm = (percent: number) => BigInt(Math.round(percent * 10_000));
/** v × percent, to whole đồng, half away from zero. */
export const pct = (v: Units, percent: number) =>
  roundHalfAwayFromZero((v * ppm(percent)) / 1_000_000n);
/** v / (1 − percent), to whole đồng, half away from zero. */
export const grossUp = (v: Units, percent: number) =>
  roundHalfAwayFromZero((v * 1_000_000n) / ppm(100 - percent));
const WHOLE_DONG = parseUnits('1')!;
/** Down to whole đồng (a share of a shared entry; v2). */
const wholeDown = (v: Units) => v - (v % WHOLE_DONG);

interface Ale {
  account: string;
  party: string | null;
  debit: unknown;
  credit: unknown;
  foreignDebit?: unknown;
  foreignCredit?: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

export const getFctReturnTool: ReadTool = {
  name: 'get_fct_return',
  kind: 'read',
  description:
    'Vietnam (#109, preview): the foreign contractor tax return, 01/NTNN Part I (Circular 89/2026/TT-BTC form): the VAT and CIT the company withholds and pays for foreign contractors under the direct method, for a month "YYYY-MM" from 2026-07 (the form’s [01b]; one payment row is [01a]). Read-only, from the posted documents in the month that debit each named contractor’s payable: payments (crediting bank or cash; (5) paid, (6) date) and withholdings (crediting 3331 or 3334). `contractors` (input) names each foreign party with what the books can’t decide: `vatGroup` (Circular 69/2025 Appendix I), `citLine` (Decree 320/2025 Art. 12.3), `priceIncludesTax`, `treatyCitReliefPercent`; one missing any is in `undecided` with no figures (issue FCT_UNDECIDED). Per contractor the form’s columns (5), (7) VAT base, (8) VAT %, (9) VAT, (10) CIT base, (11) CIT %, (12) treaty relief, (13) CIT, (14) total, with each rate’s `source` and how it was `read` (reproductions of the texts, named). Both taxes have one base, the revenue before them; a price that excludes them is grossed up once, net / (1 − VAT% − CIT%) (`grossUp`). `totals` (9), (12), (13), (14). Every named contractor is listed, one with nothing in the month at zero (`movement` false). An entry settling several contractors shares its money and tax credits by their payable lines (whole đồng, the remainder to the last; `shared` on the row, issue FCT_SHARED_ENTRY). `possibleContractors`: unnamed suppliers in a foreign currency paid in the month (never guessed into the return). `ledger`: per contractor the credits on 3331 (with sub-accounts) and 3334 in documents on its payable, against (9) and (13) (LEDGER_DIFFERS); 3334 credits in the month in journal entries naming no contractor and not against 821 in `unattributed` (FCT_TAX_UNATTRIBUTED). `preview` in every answer: a Vietnamese accountant must review it; Pacioli never files or submits. Vietnamese companies: the form stays VND. On foreign-currency books each settlement document supplies its own VND figures and rate, while the ledger comparison stays in the books currency. `vatCut` (periods in 2026 only): the VAT is at the full rate, and whether the temporary cut reaches a withheld contractor isn’t settled; tell the owner. Missing rates refuse together; vndFrom.documents includes source histories and changed rates are named. A quarter or year: BUSINESS_RULE_VIOLATION, details.reason FCT_RETURN_MONTHLY_ONLY; a month before 2026-07: FCT_RETURN_FORM_NOT_VERIFIED.',
  input,
  async run(ctx, args: Args) {
    const { fyo } = ctx;
    await requireVietnam(
      fyo,
      'The foreign contractor tax return 01/NTNN',
      true
    );
    const foreignBooks = companyCurrency(fyo) !== 'VND';
    if (/^\d{4}(-Q[1-4])?$/.test(args.period))
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${
          args.period
        } is not a month: 01/NTNN declares a payment ([01a]) or, for a company paying a contractor several times in a month, the month ([01b]) (Circular 89/2026 Art. 30.2(a)). Ask for a month, e.g. ${args.period.slice(
          0,
          4
        )}-08.`,
        {
          field: 'period',
          reason: 'FCT_RETURN_MONTHLY_ONLY',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );
    const p = vatPeriod(args.period);
    if (p.kind !== 'month')
      throw fieldError('period', `${args.period} is not a month "YYYY-MM"`);
    if (p.fromDate < FCT_RETURN_FORM_FROM)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.period} is before 2026-07: its return uses the forms in force before Circular 89/2026 (Art. 100.1), with Circular 103/2014 (repealed by Art. 99.3(b)), which Pacioli has not checked against their text, so it gives no return for it.`,
        {
          field: 'period',
          reason: 'FCT_RETURN_FORM_NOT_VERIFIED',
          preview: TAX_RETURN_PREVIEW_NOTE,
        }
      );

    // The contractors, as named.
    const issues: FieldIssue[] = [];
    const named = new Map<string, Contractor>();
    const given = args.contractors ?? [];
    for (const [i, c] of given.entries()) {
      if (named.has(c.party)) {
        issues.push({
          field: `contractors[${i}].party`,
          message: `${c.party} is named twice; one contractor, one line (give the line of the contract’s main activity, or its highest rate when they aren’t split)`,
        });
        continue;
      }
      if (!(await fyo.db.exists('Party', c.party))) {
        issues.push({
          field: `contractors[${i}].party`,
          message: `no party "${c.party}"`,
        });
        continue;
      }
      named.set(c.party, c);
    }
    if (issues.length) throw validationError(issues);
    // #111 P4: the parties' stored defaults; the call's values win.
    const defaultsFrom = new Map<string, 'call' | 'party' | 'both'>();
    // Product/UX R5: where a row's values came from, in words.
    const defaultsNote = new Map<string, string>();
    if (hasFctFields(fyo)) {
      const stored = (await fyo.db.getAllRaw('Party', {
        fields: ['name', ...FCT_PARTY_FIELDS],
      })) as Record<string, unknown>[];
      for (const row of stored) {
        const party = row.name as string;
        const d = fctDefaultsOf(row);
        const c = named.get(party);
        // Only a party marked as a foreign contractor has defaults.
        if (!d.foreignContractor) continue;
        const fromParty: Partial<Contractor> = {
          ...(d.vatGroup && FCT_VAT_RATES[d.vatGroup]
            ? { vatGroup: d.vatGroup }
            : {}),
          ...(d.citLine && FCT_CIT_RATES[d.citLine]
            ? { citLine: d.citLine }
            : {}),
          ...(d.priceIncludesTax !== null
            ? { priceIncludesTax: d.priceIncludesTax }
            : {}),
          treatyCitReliefPercent: d.treatyCitReliefPercent,
        };
        const merged = { party, ...fromParty } as Contractor;
        if (c)
          for (const k of DECIDED)
            if (c[k] !== undefined)
              (merged as Record<string, unknown>)[k] = c[k];
        const usedParty = DECIDED.some(
          (k) => (!c || c[k] === undefined) && fromParty[k] !== undefined
        );
        const usedCall = !!c && DECIDED.some((k) => c[k] !== undefined);
        defaultsFrom.set(
          party,
          usedParty && usedCall ? 'both' : usedParty ? 'party' : 'call'
        );
        const fromCall = c ? DECIDED.filter((k) => c[k] !== undefined) : [];
        defaultsNote.set(
          party,
          usedParty && usedCall
            ? `Set on the party; ${fromCall
                .map((k) => FIELD_WORDS[k])
                .join(', ')} as given in this request.`
            : usedParty
            ? 'Set on the party.'
            : CALL_NOTE
        );
        named.set(party, merged);
      }
    }

    // The accounts.
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'accountType', 'rootType'],
    })) as {
      name: string;
      accountNumber?: string;
      accountType?: string;
      rootType?: string;
    }[];
    const vatCode = args.vatAccount ?? '3331';
    const citCode = args.citAccount ?? '3334';
    const byCode = (code: string, withSubs: boolean) =>
      new Set(
        accounts
          .filter((a) =>
            withSubs
              ? (a.accountNumber ?? '').startsWith(code)
              : a.accountNumber === code
          )
          .map((a) => a.name)
      );
    const vatAccounts = byCode(vatCode, true);
    const citAccounts = byCode(citCode, false);
    if (!vatAccounts.size)
      throw fieldError(
        'vatAccount',
        `no account ${vatCode} in this company's chart`,
        'NOT_FOUND'
      );
    if (!citAccounts.size)
      throw fieldError(
        'citAccount',
        `no account ${citCode} in this company's chart`,
        'NOT_FOUND'
      );
    const payables = new Set(
      accounts.filter((a) => a.accountType === 'Payable').map((a) => a.name)
    );
    const citExpense = byCode('821', true);
    const kinds = await accountKinds(fyo);
    // #111 P4: the exchange difference a foreign payable's settlement posts.
    const settings = fyo.singles.AccountingSettings;
    const fxLoss = (settings?.exchangeLossAccount as string) || null;
    const fxGain = (settings?.exchangeGainAccount as string) || null;
    const fxAccounts = [fxLoss, fxGain].filter((a): a is string => !!a);

    // The month's ledger, by document: only the accounts read here (v2,
    // agent-dev's S3-1): the payables, bank and cash, the two tax accounts
    // and 821.
    const wanted = [
      ...payables,
      ...kinds.money,
      ...vatAccounts,
      ...citAccounts,
      ...citExpense,
      ...fxAccounts,
    ];
    const rows = (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: [
          'account',
          'party',
          'debit',
          'credit',
          'referenceType',
          'referenceName',
          'date',
          'foreignDebit',
          'foreignCredit',
        ],
        filters: { account: ['in', wanted], reverted: false } as never,
      })) as unknown as Ale[]
    ).filter((r) => {
      const d = ledgerDateToISO(r.date) ?? '';
      return d >= p.fromDate && d <= p.toDate;
    });
    const docs = new Map<string, { date: string; rows: Ale[] }>();
    for (const r of rows) {
      const key = `${r.referenceType}\u0000${r.referenceName}`;
      const d = docs.get(key) ?? {
        date: ledgerDateToISO(r.date) ?? '',
        rows: [],
      };
      d.rows.push(r);
      docs.set(key, d);
    }

    const vnd = foreignBooks
      ? await fctVndDocuments(fyo, docs, {
          named: new Set(named.keys()),
          payable: payables,
          cit: citAccounts,
          citExpense,
        })
      : null;

    interface Seen {
      payments: Record<string, unknown>[];
      withholdings: Record<string, unknown>[];
      settled: Units;
      paid: Units;
      vatLedger: Units;
      citLedger: Units;
      bookVat: Units;
      bookCit: Units;
      rated: { settled: Units; paid: Units; rate: string }[];
    }
    const seen = new Map<string, Seen>();
    const at = (party: string) => {
      const s0: Seen = seen.get(party) ?? {
        payments: [],
        withholdings: [],
        settled: ZERO,
        paid: ZERO,
        vatLedger: ZERO,
        citLedger: ZERO,
        bookVat: ZERO,
        bookCit: ZERO,
        rated: [],
      };
      seen.set(party, s0);
      return s0;
    };
    const unattributed: Record<string, unknown>[] = [];
    const sharedEntries: Record<string, unknown>[] = [];
    const sorted = [...docs.entries()].sort(
      ([ka, a], [kb, b]) => a.date.localeCompare(b.date) || ka.localeCompare(kb)
    );
    for (const [key, original] of sorted) {
      const converted = vnd?.get(key);
      if (foreignBooks && !converted) continue;
      const doc = { ...original, rows: converted?.rows ?? original.rows };
      const bookNet = (accounts: Set<string>) =>
        original.rows
          .filter((r) => accounts.has(r.account))
          .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
      const ref = doc.rows[0];
      const sum = (pred: (r: Ale) => boolean, side: 'debit' | 'credit') =>
        doc.rows
          .filter(pred)
          .reduce(
            (a, r) =>
              a +
              (side === 'credit'
                ? u(r.credit) - u(r.debit)
                : u(r.debit) - u(r.credit)),
            ZERO
          );
      const money_ = sum((r) => kinds.money.has(r.account), 'credit');
      const vat = sum((r) => vatAccounts.has(r.account), 'credit');
      const citC = sum((r) => citAccounts.has(r.account), 'credit');
      const parties = new Set(
        doc.rows
          .filter((r) => r.party && payables.has(r.account))
          .map((r) => r.party as string)
      );
      // v2 (the verifier's S3-1): an entry that settles several parties'
      // payables gives each its share of the money and the tax credits,
      // by its payable lines; whole đồng, the remainder to the last party.
      const settledBy = [...parties]
        .map((party) => ({
          party,
          settled: sum(
            (r) => r.party === party && payables.has(r.account),
            'debit'
          ),
        }))
        .filter((x) => x.settled > ZERO);
      const shared = settledBy.length > 1;
      // #111 P4: one contractor's foreign payable, settled at the payment's
      // rate: its book value plus the exchange difference posted with it.
      const foreignPayable = doc.rows.some(
        (r) =>
          payables.has(r.account) &&
          r.party &&
          (u(r.foreignDebit) !== ZERO || u(r.foreignCredit) !== ZERO)
      );
      if (!foreignBooks && !shared && settledBy.length && foreignPayable) {
        // One account for both (the settings allow it): its net debit, once
        // (verifier v1 S3-1).
        const fx =
          fxLoss && fxLoss === fxGain
            ? sum((r) => r.account === fxLoss, 'debit')
            : sum((r) => r.account === fxLoss, 'debit') -
              sum((r) => r.account === fxGain, 'credit');
        settledBy[0].settled += fx;
      }
      // On foreign books the payable's historical USD value is not its
      // payment-date VND base. Money paid plus taxes withheld supplies it;
      // currency-only exchange rows are not counted again.
      if (foreignBooks && settledBy.length && money_ + vat + citC > ZERO) {
        const weights = settledBy.reduce((n, x) => n + x.settled, ZERO);
        const economic = money_ + vat + citC;
        let given = ZERO;
        for (const [i, x] of settledBy.entries()) {
          const share =
            i === settledBy.length - 1
              ? economic - given
              : wholeDown((economic * x.settled) / weights);
          x.settled = share;
          given += share;
        }
      }
      const totalSettled = settledBy.reduce((a, x) => a + x.settled, ZERO);
      const given = { money: ZERO, vat: ZERO, cit: ZERO };
      const bookGiven = { vat: ZERO, cit: ZERO };
      const shareOf = (
        x: Units,
        settled: Units,
        last: boolean,
        k: keyof typeof given
      ) => {
        const part = last
          ? x - given[k]
          : wholeDown((x * settled) / totalSettled);
        given[k] += part;
        return part;
      };
      for (const [i, { party, settled }] of settledBy.entries()) {
        const last = i === settledBy.length - 1;
        const paid = shareOf(money_, settled, last, 'money');
        const vatShare = shareOf(vat, settled, last, 'vat');
        const citShare = shareOf(citC, settled, last, 'cit');
        const booksShare = (amount: Units, k: keyof typeof bookGiven) => {
          const step = parseUnits('1')! / 10n ** BigInt(unitDecimals(fyo));
          const raw = last
            ? amount - bookGiven[k]
            : (amount * settled) / totalSettled;
          const value = last ? raw : raw - (raw % step);
          bookGiven[k] += value;
          return value;
        };
        const row = {
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          settled: money(settled),
          ...(shared ? { shared: true } : {}),
        };
        const s0 = at(party);
        if (converted) {
          s0.bookVat += booksShare(bookNet(vatAccounts), 'vat');
          s0.bookCit += booksShare(bookNet(citAccounts), 'cit');
          if (money_ > ZERO || vat > ZERO || citC > ZERO)
            s0.rated.push({ settled, paid, rate: converted.source.rate });
        }
        if (money_ > ZERO) {
          s0.paid += paid;
          s0.settled += settled;
          s0.payments.push({ ...row, paid: money(paid) });
        }
        if (vat > ZERO || citC > ZERO) {
          if (money_ <= ZERO) s0.settled += settled;
          s0.vatLedger += vatShare;
          s0.citLedger += citShare;
          s0.withholdings.push({
            ...row,
            vat: money(vatShare),
            cit: money(citShare),
          });
        }
      }
      if (shared && (money_ > ZERO || vat > ZERO || citC > ZERO))
        sharedEntries.push({
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          parties: settledBy.map((x) => x.party),
        });
      if (
        !parties.size &&
        citC > ZERO &&
        ref.referenceType === 'JournalEntry' &&
        !doc.rows.some((r) => citExpense.has(r.account))
      )
        unattributed.push({
          schemaName: ref.referenceType,
          name: ref.referenceName,
          date: doc.date,
          amount: money(foreignBooks ? bookNet(citAccounts) : citC),
          ...(foreignBooks ? { vndAmount: money(citC) } : {}),
          account: citCode,
        });
    }

    // The return, per contractor.
    const contractors: Record<string, unknown>[] = [];
    const undecided: Record<string, unknown>[] = [];
    const differs: string[] = [];
    let t9 = ZERO;
    let t12 = ZERO;
    let t13 = ZERO;
    for (const c of named.values()) {
      // v2 (S4-1): a named contractor with nothing in the month is listed
      // at zero, not dropped.
      const movement = seen.has(c.party);
      const s0: Seen = seen.get(c.party) ?? {
        payments: [],
        withholdings: [],
        settled: ZERO,
        paid: ZERO,
        vatLedger: ZERO,
        citLedger: ZERO,
        bookVat: ZERO,
        bookCit: ZERO,
        rated: [],
      };
      const missing = DECIDED.filter((k) => c[k] === undefined);
      if (missing.length) {
        undecided.push({
          party: c.party,
          movement,
          defaultsFrom: defaultsFrom.get(c.party) ?? 'call',
          defaultsNote: defaultsNote.get(c.party) ?? CALL_NOTE,
          missing,
          paid: money(s0.paid),
          payments: s0.payments,
          withholdings: s0.withholdings,
        });
        continue;
      }
      const vatRate = rateOn(FCT_VAT_RATES[c.vatGroup!], p.fromDate)!;
      const citRate = rateOn(FCT_CIT_RATES[c.citLine!], p.fromDate)!;
      const base = c.priceIncludesTax
        ? s0.settled
        : grossUp(s0.paid, vatRate.percent + citRate.percent);
      const vat = pct(base, vatRate.percent);
      const citGross = pct(base, citRate.percent);
      const relief = pct(citGross, c.treatyCitReliefPercent!);
      const citNet = citGross - relief;
      t9 += vat;
      t12 += relief;
      t13 += citNet;
      const actualVat = foreignBooks ? s0.bookVat : s0.vatLedger;
      const actualCit = foreignBooks ? s0.bookCit : s0.citLedger;
      // Reconcile the exact monthly form amount. Rounding a tax for each
      // document first could invent or lose whole dong before conversion.
      const weights = s0.rated
        .map((d) => ({
          rate: d.rate,
          weight: c.priceIncludesTax ? d.settled : d.paid,
        }))
        .filter((d) => d.weight > ZERO);
      const totalWeight = weights.reduce((n, d) => n + d.weight, ZERO);
      const inBooks = (tax: Units) => {
        if (tax !== ZERO && totalWeight === ZERO)
          throw new Error(
            'Nonzero FCT tax has no contributing payment document'
          );
        let allocated = ZERO,
          result = ZERO;
        for (const [i, d] of weights.entries()) {
          const part =
            i === weights.length - 1
              ? tax - allocated
              : wholeDown((tax * d.weight) / totalWeight);
          allocated += part;
          result += vndToBooks(part, d.rate, unitDecimals(fyo));
        }
        return result;
      };
      const expectedVat = foreignBooks ? inBooks(vat) : vat;
      const expectedCit = foreignBooks ? inBooks(citNet) : citNet;
      const ties = actualVat === expectedVat && actualCit === expectedCit;
      if (!ties) {
        const parts: string[] = [];
        if (actualVat !== expectedVat)
          parts.push(
            `VAT credited ${money(actualVat)} against ${money(expectedVat)}${
              foreignBooks ? ' ' + companyCurrency(fyo) : ''
            }`
          );
        if (actualCit !== expectedCit)
          parts.push(
            `CIT credited ${money(actualCit)} against ${money(expectedCit)}${
              foreignBooks ? ' ' + companyCurrency(fyo) : ''
            }`
          );
        differs.push(`${c.party}: ${parts.join(', ')}`);
      }
      contractors.push({
        party: c.party,
        movement,
        defaultsFrom: defaultsFrom.get(c.party) ?? 'call',
        defaultsNote: defaultsNote.get(c.party) ?? CALL_NOTE,
        vatGroup: c.vatGroup,
        citLine: c.citLine,
        priceIncludesTax: c.priceIncludesTax,
        grossUp: c.priceIncludesTax
          ? null
          : `net / (1 − ${vatRate.percent}% − ${citRate.percent}%)`,
        columns: {
          '5': money(s0.paid),
          '7': money(base),
          '8': vatRate.percent,
          '9': money(vat),
          '10': money(base),
          '11': citRate.percent,
          '12': money(relief),
          '13': money(citNet),
          '14': money(vat + citNet),
        },
        vatRate,
        citRate,
        payments: s0.payments,
        withholdings: s0.withholdings,
        ledger: {
          vat: money(actualVat),
          cit: money(actualCit),
          ...(foreignBooks
            ? {
                currency: companyCurrency(fyo),
                basis:
                  'For this preview, allocate the monthly whole-VND form tax by each document’s VND settlement (net paid when the price excludes tax), give the whole-VND remainder to the last document, then convert each share at its own rate.',
                expectedVat: money(expectedVat),
                expectedCit: money(expectedCit),
                vndVat: money(s0.vatLedger),
                vndCit: money(s0.citLedger),
              }
            : {}),
          ties,
        },
      });
    }

    // Suppliers in a foreign currency, paid and not named.
    const possibleContractors: Record<string, unknown>[] = [];
    for (const [party, s0] of seen) {
      if (named.has(party) || s0.paid <= ZERO) continue;
      const currency = (await fyo.getValue('Party', party, 'currency')) as
        | string
        | undefined;
      if (currency && currency !== 'VND')
        possibleContractors.push({
          party,
          currency,
          paid: money(s0.paid),
          payments: s0.payments,
        });
    }

    const out: Record<string, unknown>[] = [];
    if (vnd) {
      const changed = [...vnd.values()]
        .map((d) => d.source)
        .filter((d) => d.history.length > 1);
      if (changed.length)
        out.push({
          code: 'VND_RATE_CHANGED',
          entries: changed.map((d) => d.referenceName),
          message: changed
            .map(
              (d) =>
                `${d.referenceName}: the VND rate was ${d.history[0].rate} (${
                  d.history[0].source
                }); it is now ${d.rate} (${d.source ?? d.basis}).`
            )
            .join(' '),
        });
    }
    if (undecided.length)
      out.push({
        code: 'FCT_UNDECIDED',
        parties: undecided.map((x) => x.party),
        message: `Not in the return until the accountant decides: ${undecided
          .map(
            (x) => `${String(x.party)} (${(x.missing as string[]).join(', ')})`
          )
          .join('; ')}.`,
      });
    if (differs.length)
      out.push({
        code: 'LEDGER_DIFFERS',
        message: `The ledger differs from the return: ${differs.join('; ')}.`,
      });
    if (sharedEntries.length)
      out.push({
        code: 'FCT_SHARED_ENTRY',
        entries: sharedEntries.map((d) => d.name),
        message: `Settling several contractors in one entry, so its money and tax credits are shared by each one's payable line (whole đồng, the remainder to the last): ${sharedEntries
          .map(
            (d) =>
              `${String(d.name)} (${String(d.date)}: ${(
                d.parties as string[]
              ).join(', ')})`
          )
          .join(
            '; '
          )}. One contractor per entry keeps each one's figures exact.`,
      });
    if (unattributed.length)
      out.push({
        code: 'FCT_TAX_UNATTRIBUTED',
        entries: unattributed.map((d) => d.name),
        message: `Credited to ${citCode} in ${
          args.period
        } with no contractor on the entry and not against 821: ${unattributed
          .map(
            (d) => `${String(d.name)} (${String(d.date)}, ${String(d.amount)})`
          )
          .join(
            '; '
          )}. If it is a contractor’s tax, put the contractor’s payable on the entry.`,
      });

    return {
      preview: TAX_RETURN_PREVIEW_NOTE,
      form: '01/NTNN',
      part: 'I',
      method: 'direct',
      source: {
        form: 'Mẫu số 01/NTNN, Circular 89/2026/TT-BTC (30/06/2026), Appendix II',
        inForceFrom: FCT_RETURN_FORM_FROM,
        read: 'the signed text: Art. 30.2(a) pp. 72–73 (direct method, per payment or by month); Appendix I point 15.2 p. 229; the form pp. 475–477; Art. 99.3(b) p. 197 (Circular 103/2014 repealed)',
        rates: `VAT: ${VAT_READ}. CIT: ${CIT_READ}.`,
      },
      period: args.period,
      periodLabel: p.label,
      fromDate: p.fromDate,
      toDate: p.toDate,
      currency: 'VND',
      ...(vnd
        ? {
            vndFrom: {
              documents: [...vnd.values()].map((d) => d.source),
              note:
                'VND figures come from each settlement document. The ledger comparison remains in ' +
                companyCurrency(fyo) +
                '.',
            },
          }
        : {}),
      contractors,
      totals: {
        9: money(t9),
        12: money(t12),
        13: money(t13),
        14: money(t9 + t13),
      },
      undecided,
      possibleContractors,
      ledger: {
        ...(foreignBooks ? { currency: companyCurrency(fyo) } : {}),
        vatAccount: vatCode,
        citAccount: citCode,
        ties: !differs.length && !unattributed.length,
        unattributed,
        sharedEntries,
      },
      issues: out,
      ...(args.period.startsWith('2026') ? { vatCut: FCT_VAT_CUT_NOTE } : {}),
      note: `From the named contractors and the ledger. ${TAX_RETURN_PREVIEW_NOTE}`,
    };
  },
};
