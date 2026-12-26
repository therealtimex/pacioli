/** Issue128: document-based VND inputs for the Vietnamese CIT previews. */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import {
  booksCurrency,
  DocumentVnd,
  refKey,
  toVnd,
  vndFiguresFor,
} from 'models/regionalModels/vn/vndFigures';
import { storedOrganizationType } from 'models/organizationType';
import { findForm } from 'regional/forms';
import type { FormDefinition } from 'regional/forms/types';
import { booksStartDate, OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { evaluateForm, TbRow } from '../forms/engine';
import { ledgerDateToISO } from '../money';
import type { ToolContext } from '../types';
import { assertFormForCompany } from '../tools/forms';
import { Dong, dongFigures } from '../finance/tax/dong';
import { moneyOut, taxDocs, TaxDoc } from '../tools/taxLedger';

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
type Account = {
  name: string;
  accountNumber: string | null;
  rootType: string;
  isGroup: boolean;
  accountType: string;
};
type Row = {
  account: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
};
type Head = {
  name: string;
  entryType: string;
  date: unknown;
  revaluationBasis?: unknown;
};
type SourceLine = Record<string, unknown> & { parent: string; account: string };
const generated = (line: SourceLine, head?: Head) =>
  !!head?.revaluationBasis || !!line.isExchangeDifference;
export class CitVndFigures {
  readonly documents = new Map<string, DocumentVnd>();
  readonly dates = new Map<string, string>();
  readonly excluded: Record<string, unknown>[] = [];
  readonly priorExcluded: Record<string, unknown>[] = [];
  readonly accounts: Account[];
  readonly taxAccount: string;
  private readonly tax: TaxDoc[];
  private readonly openingNames: Set<string>;
  /**
   * Issue 400: what a payment paid of the tax, by document: its share of the
   * đồng that left. The tax was booked at another day's rate, so the dollars it
   * takes off at this entry's rate aren't what was paid.
   */
  readonly paid = new Map<string, Dong>();
  private readonly gross214 = new Map<
    string,
    Map<string, { debit: Units; credit: Units }>
  >();
  constructor(
    private readonly fyo: Fyo,
    accounts: Account[],
    taxAccount: string,
    tax: TaxDoc[],
    openingNames: Set<string>,
    private readonly closingRefs: Set<string>
  ) {
    this.accounts = accounts;
    this.taxAccount = taxAccount;
    this.tax = tax;
    this.openingNames = openingNames;
  }
  /** A period's source movements, retaining the same chart metadata as B02. */
  tb(from: string, to: string): TbRow[] {
    const sums = new Map<string, { debit: Units; credit: Units }>();
    const add = (account: string, debit: Units, credit: Units) => {
      const s = sums.get(account) ?? { debit: ZERO, credit: ZERO };
      s.debit += debit;
      s.credit += credit;
      sums.set(account, s);
    };
    for (const [key, d] of this.documents) {
      const date = this.dates.get(key) ?? '';
      if (
        date < from ||
        date > to ||
        this.openingNames.has(key) ||
        this.closingRefs.has(key)
      )
        continue;
      for (const [account, amount] of Object.entries(d.byAccount)) {
        const gross = this.gross214.get(key)?.get(account);
        if (gross) {
          add(account, gross.debit, gross.credit);
          continue;
        }
        const net = u(amount);
        add(account, net > ZERO ? net : ZERO, net < ZERO ? -net : ZERO);
      }
      for (const [account, gross] of this.gross214.get(key) ?? [])
        if (!(account in d.byAccount)) add(account, gross.debit, gross.credit);
    }
    return this.accounts
      .filter((a) => {
        const amount = sums.get(a.name);
        return (
          !a.isGroup &&
          !!amount &&
          (amount.debit !== ZERO || amount.credit !== ZERO)
        );
      })
      .map((a) => {
        const s = sums.get(a.name) ?? { debit: ZERO, credit: ZERO };
        const net = s.debit - s.credit;
        return {
          account: a.name,
          label: a.name,
          accountNumber: a.accountNumber,
          rootType: a.rootType,
          openingDebit: '0',
          openingCredit: '0',
          debit: formatUnits(s.debit),
          credit: formatUnits(s.credit),
          closingDebit: formatUnits(net > ZERO ? net : ZERO),
          closingCredit: formatUnits(net < ZERO ? -net : ZERO),
        };
      });
  }
  taxDocuments(from: string, to: string): TaxDoc[] {
    return this.tax
      .filter((d) => d.date >= from && d.date <= to)
      .map((d) => {
        const key = refKey({
          referenceType: d.schemaName,
          referenceName: d.name,
        });
        const source = this.documents.get(key);
        const paid = this.paid.get(key);
        if (!source)
          throw new Error(`Missing preflighted CIT source ${d.name}`);
        return {
          ...d,
          owed: paid ? -paid.vnd : -u(source.byAccount[this.taxAccount]),
          ...(paid ? { within: paid.within, sharedWith: paid.sharedWith } : {}),
          other: new Map(
            Object.entries(source.byAccount)
              .filter(([a]) => a !== this.taxAccount)
              .map(([a, v]) => [a, u(v)])
          ),
        };
      })
      .filter((d) => d.owed !== ZERO);
  }
  opening(before: string): Units {
    return this.taxDocuments('0001-01-01', before)
      .filter((d) => d.date < before)
      .reduce((n, d) => n + d.owed, ZERO);
  }
  summary() {
    const documents = [...this.documents.entries()].map(([key, d]) => ({
      ...d,
      date: this.dates.get(key),
    }));
    return {
      asEntered: documents.filter((d) => d.basis === 'asEntered').length,
      converted: documents.filter((d) => d.basis !== 'asEntered').length,
      documents,
      excluded: this.excluded,
      priorExcluded: this.priorExcluded,
      note:
        'VND form and tax-payment allocations come from individual documents. The books ledger check stays in ' +
        booksCurrency(this.fyo) +
        '. Exchange differences listed separately are left out pending an accountant’s confirmation.',
    };
  }
  add(
    key: string,
    source: DocumentVnd,
    date: string,
    lines: SourceLine[],
    head?: Head,
    needsDepreciation = false
  ) {
    // The general reader separates configured exchange accounts. CIT follows
    // fx111 instead: manual financial items count, only generated FX is apart.
    const ordinary = new Map<string, Units>();
    const exchange = new Map<string, Units>();
    const gross = new Map<string, { debit: Units; credit: Units }>();
    const add = (map: Map<string, Units>, account: string, amount: Units) =>
      map.set(account, (map.get(account) ?? ZERO) + amount);
    if (source.referenceType === 'JournalEntry') {
      for (const l of lines) {
        const isFx = generated(l, head);
        const amount = (side: 'debit' | 'credit') =>
          l.currency === 'VND' && !l.fxAdjustment && !l.isExchangeDifference
            ? u(l[side === 'debit' ? 'foreignDebit' : 'foreignCredit'])
            : u(String(toVnd(this.fyo, String(l[side] ?? 0), source.rate)));
        const debit = amount('debit'),
          credit = amount('credit');
        add(isFx ? exchange : ordinary, l.account, debit - credit);
        if (
          needsDepreciation &&
          !isFx &&
          this.accounts.some(
            (a) =>
              a.name === l.account && (a.accountNumber ?? '').startsWith('214')
          )
        ) {
          const g = gross.get(l.account) ?? { debit: ZERO, credit: ZERO };
          g.debit += debit;
          g.credit += credit;
          gross.set(l.account, g);
        }
      }
    } else {
      for (const map of [source.byAccount, source.exchange])
        for (const [account, amount] of Object.entries(map))
          add(ordinary, account, u(amount));
    }
    const strings = (map: Map<string, Units>) =>
      Object.fromEntries(
        [...map].map(([account, amount]) => [account, formatUnits(amount)])
      );
    this.documents.set(key, {
      ...source,
      byAccount: strings(ordinary),
      exchange: strings(exchange),
    });
    this.dates.set(key, date);
    this.gross214.set(key, gross);
  }
}

/** Gather every rate needed by this preview before evaluating any form. */
export async function prepareCitVnd(
  ctx: ToolContext,
  year: number,
  opts: { annual?: boolean; citAccount?: string } = {}
) {
  const fyo = ctx.fyo;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'isGroup', 'accountType'],
  })) as Account[];
  const taxAccount = await getAccountByCode(fyo, opts.citAccount ?? '3334');
  if (!taxAccount)
    throw fieldError(
      'citAccount',
      `no account ${opts.citAccount ?? '3334'} in this company's chart`,
      'NOT_FOUND'
    );
  const payable = new Set(
    accounts.filter((a) => a.accountType === 'Payable').map((a) => a.name)
  );
  const taxes = await taxDocs(
    fyo,
    taxAccount.name,
    '0001-01-01',
    `${year + 1}-12-31`,
    payable
  );
  const pl = new Set(
    accounts
      .filter((a) => ['Income', 'Expense'].includes(a.rootType))
      .map((a) => a.name)
  );
  const depreciation = new Set(
    accounts
      .filter((a) => (a.accountNumber ?? '').startsWith('214'))
      .map((a) => a.name)
  );
  const heads = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['name', 'entryType', 'date', 'revaluationBasis'],
  })) as Head[];
  const headMap = new Map(heads.map((h) => [h.name, h]));
  const sourceLines = new Map<string, SourceLine[]>();
  for (let i = 0; i < heads.length; i += 500) {
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: [
        'name',
        'parent',
        'account',
        'debit',
        'credit',
        'currency',
        'foreignDebit',
        'foreignCredit',
        'fxAdjustment',
        'isExchangeDifference',
      ],
      filters: {
        parent: ['in', heads.slice(i, i + 500).map((h) => h.name)],
      } as never,
    })) as SourceLine[];
    for (const line of lines) {
      const list = sourceLines.get(line.parent) ?? [];
      list.push(line);
      sourceLines.set(line.parent, list);
    }
  }
  const closingRefs = new Set(
    heads
      .filter((h) => h.entryType === CLOSING_ENTRY_TYPE)
      .map((h) =>
        refKey({ referenceType: 'JournalEntry', referenceName: h.name })
      )
  );
  const closingAccounts = accounts
    .filter((a) => (a.accountNumber ?? '').startsWith('911'))
    .map((a) => a.name);
  if (closingAccounts.length)
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['referenceType', 'referenceName'],
      filters: { account: ['in', closingAccounts], reverted: false } as never,
    })) as { referenceType: string; referenceName: string }[])
      closingRefs.add(refKey(r));
  const start = await booksStartDate(fyo);
  const openers = new Set(
    heads
      .filter(
        (h) =>
          h.entryType === OPENING_ENTRY_TYPE &&
          ledgerDateToISO(h.date) === start
      )
      .map((h) =>
        refKey({ referenceType: 'JournalEntry', referenceName: h.name })
      )
  );
  const prepared = new CitVndFigures(
    fyo,
    accounts,
    taxAccount.name,
    taxes,
    openers,
    closingRefs
  );
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: {
      account: ['in', [...pl, ...depreciation, taxAccount.name]],
      reverted: false,
    } as never,
  })) as unknown as Row[];
  const refs = new Map<
    string,
    { referenceType: string; referenceName: string; date: string }
  >();
  const depreciationRefs = new Set<string>();
  const first = `${year - 1}-01-01`,
    last = `${opts.annual ? year : year - 1}-12-31`;
  for (const r of rows) {
    const date = ledgerDateToISO(r.date) ?? '';
    const key = refKey(r);
    const inIncome =
      date >= first &&
      date <= last &&
      pl.has(r.account) &&
      !openers.has(key) &&
      !closingRefs.has(key);
    const inDep =
      !!opts.annual &&
      date >= `${year}-01-01` &&
      date <= `${year}-12-31` &&
      depreciation.has(r.account) &&
      !openers.has(key) &&
      !closingRefs.has(key);
    if (inDep) depreciationRefs.add(key);
    const inTax = r.account === taxAccount.name && date <= `${year + 1}-12-31`;
    const lines =
      r.referenceType === 'JournalEntry'
        ? (sourceLines.get(r.referenceName) ?? []).filter(
            (l) => l.account === r.account
          )
        : [];
    const head = headMap.get(r.referenceName);
    const ordinary =
      r.referenceType !== 'JournalEntry' ||
      !lines.length ||
      lines.some((l) => !generated(l, head));
    if (inIncome)
      for (const line of lines.filter((l) => generated(l, head))) {
        const lineKey = String(line.name);
        const excluded =
          date < `${year}-01-01` ? prepared.priorExcluded : prepared.excluded;
        if (excluded.some((e) => e.line === lineKey)) continue;
        excluded.push({
          line: lineKey,
          schemaName: r.referenceType,
          name: r.referenceName,
          date,
          account: r.account,
          currency: booksCurrency(fyo),
          amount: formatUnits(u(line.debit) - u(line.credit), 2),
          kind:
            accounts.find((a) => a.name === r.account)?.rootType === 'Income'
              ? 'gain'
              : 'loss',
          why: 'Generated exchange differences are not included in the VND CIT figures pending accountant confirmation.',
        });
      }
    if ((inIncome && ordinary) || (inDep && ordinary) || inTax)
      refs.set(key, {
        referenceType: r.referenceType,
        referenceName: r.referenceName,
        date,
      });
  }
  const sorted = [...refs.entries()].sort(
    ([ka, a], [kb, b]) => a.date.localeCompare(b.date) || ka.localeCompare(kb)
  );
  const figures = await vndFiguresFor(
    fyo,
    sorted.map(([, r]) => r)
  );
  if (figures.missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `These CIT source documents have no VND rate: ${figures.missing
        .slice(0, 10)
        .map((d) => d.referenceName)
        .join(', ')}${
        figures.missing.length > 10
          ? ` and ${figures.missing.length - 10} more`
          : ''
      }. Record each rate and its source with set_vnd_rates, then open the preview again.`,
      {
        reason: 'VND_RATE_MISSING',
        documents: figures.missing,
        count: figures.missing.length,
      }
    );
  for (const [key, r] of sorted) {
    const d = figures.documents.get(key);
    if (!d) throw new Error(`Missing checked CIT document ${r.referenceName}`);
    prepared.add(
      key,
      d,
      r.date,
      sourceLines.get(r.referenceName) ?? [],
      headMap.get(r.referenceName),
      depreciationRefs.has(key)
    );
  }
  const moneyAccounts = new Set(
    accounts
      .filter((a) => ['Bank', 'Cash'].includes(a.accountType))
      .map((a) => a.name)
  );
  const payments = taxes.filter(
    (d) => d.owed < ZERO && moneyOut(d, moneyAccounts) > ZERO
  );
  const share = await dongFigures(fyo, payments);
  for (const d of payments) {
    const its = await share.part(d, [taxAccount.name], d.owed);
    if (its)
      prepared.paid.set(
        refKey({ referenceType: d.schemaName, referenceName: d.name }),
        its
      );
  }
  return prepared;
}

/** Keep the established B02 formulas; CIT consumes only the current column. */
export async function citVndIncomeStatement(
  ctx: ToolContext,
  from: string,
  to: string,
  figures: CitVndFigures
) {
  const tt99 = (await storedOrganizationType(ctx.fyo)) === 'tt99';
  const def = findForm(tt99 ? 'VN-B02-DN' : 'VN-B02-DNN');
  if (!def) throw new Error('Missing Vietnamese income-statement definition');
  await assertFormForCompany(ctx.fyo, def, def.id, to);
  const current: FormDefinition = { ...def, columns: ['current'] };
  const out = await evaluateForm(
    ctx,
    current,
    { fromDate: from, toDate: to },
    {
      translate: (span) => figures.tb(span.fromDate, span.toDate),
      differences: new Map(),
      summary: () => ({ basis: 'perDocument', ...figures.summary() }),
    }
  );
  return { def: current, out };
}

/** Changed sources and the explicitly deferred exchange treatment. */
export function citVndIssues(
  figures: CitVndFigures
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const changed = [...figures.documents.values()].filter(
    (d) => d.history.length > 1
  );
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
  if (figures.excluded.length)
    out.push({
      code: 'CIT_EXCHANGE_LEFT_OUT',
      entries: [...new Set(figures.excluded.map((d) => String(d.name)))],
      message:
        'The exchange differences listed in vndFrom.excluded are left out of the VND financial figures, exemption check and interest cap until an accountant confirms their tax treatment. The excluded amounts are shown in the books currency.',
    });
  return out;
}
