/**
 * Pacioli (#111, task vn11, a preview): the owner sets a foreign
 * contractor's terms (models/regionalModels/vn/fctParty.ts) on the Foreign
 * contractor tax page.
 *
 * `POST /api/approvals/settings` with `foreignContractorTerms {party, …}`,
 * the settings' owner gate (a named approver gets OWNER_ONLY, a viewer
 * VIEWER_NOT_ALLOWED, the agent key FORBIDDEN). The agent keeps its own
 * tool, set_party_foreign_contractor; both write through `writeFctTerms`
 * (tools/fctParty.ts), so a value one refuses, the other refuses too.
 *
 * A change is one approver action (the tool's name) and the party's
 * PartyFctChanged AuditRecord tied to it, in one transaction with the
 * party; nothing changed records nothing. Nothing is posted, and a posted
 * payment keeps its tax. The terms carry no dates, so a return opened again
 * uses the new ones for every month: `returnMonths` names the months that
 * have something of the party's in them, for the page to say before saving.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { companyTimeZone, companyToday, dateIn } from 'models/companyTimeZone';
import {
  fctDefaultsOf,
  FctPartyDefaults,
  FCT_PARTY_FIELDS,
  hasFctFields,
} from 'models/regionalModels/vn/fctParty';
import {
  FCT_RETURN_CHOICE,
  namesOf,
} from 'models/regionalModels/vn/fctReturnChoices';
import { ModelNameEnum } from 'models/types';
import { parseUnits, ZERO } from './decimal';
import { AgentToolError, fieldError } from './errors';
import { ledgerDateToISO } from './money';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import { FctTermsChange, writeFctTerms } from './tools/fctParty';
import {
  FCT_CIT_RATES,
  FCT_RETURN_FORM_FROM,
  FCT_VAT_RATES,
  Rate,
  rateOn,
} from './tools/fctReturn';
import { accountKinds } from './tools/taxLedger';
import { GoodsState, goodsStates } from './fct/goodsView';

export const SET_FCT_TERMS_ACTION = 'set_party_foreign_contractor';
const PREFIX = 'foreignContractorTerms.';

type Row = Record<string, unknown>;
const u = (v: unknown) => parseUnits(String(v ?? 0)) ?? ZERO;

function requireVn(fyo: Fyo) {
  if (!hasFctFields(fyo))
    throw fieldError(
      'foreignContractorTerms',
      "A foreign contractor's terms are for a company in Vietnam. Nothing was saved.",
      'BUSINESS_RULE_VIOLATION'
    );
}

export interface FctTermsOwnerResult {
  party: string;
  before: FctPartyDefaults;
  after: FctPartyDefaults;
  changed: boolean;
  actionId: string | null;
  auditRecord: string | null;
}

export async function setFctTermsByOwner(
  fyo: Fyo,
  input: { party: string } & FctTermsChange,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<FctTermsOwnerResult> {
  requireVn(fyo);
  const party = String(input.party ?? '').trim();
  if (!party || !(await fyo.db.exists(ModelNameEnum.Party, party)))
    throw fieldError(
      `${PREFIX}party`,
      `There's no supplier named ${party || '(none)'}. Nothing was saved.`,
      'NOT_FOUND'
    );
  const { party: _party, ...change } = input;
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  });
  return await withDbTransaction(fyo, async () => {
    const { before, after, changed } = await writeFctTerms(doc, change).catch(
      (err: unknown) => {
        // The tool's field, under this member's name; its words as they are.
        const field = err instanceof AgentToolError && err.details?.field;
        if (!field) throw err;
        const { message, code } = err;
        const bare = message.startsWith(`${String(field)}: `)
          ? message.slice(String(field).length + 2)
          : message;
        throw new AgentToolError(code, bare, {
          ...err.details,
          field: `${PREFIX}${String(field)}`,
        });
      }
    );
    if (!changed)
      return {
        party,
        before,
        after,
        changed,
        actionId: null,
        auditRecord: null,
      };
    const actionId = await recordApproverAction(fyo, {
      action: SET_FCT_TERMS_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { party, before, after },
    });
    const auditRecord = `approver-action:${actionId}#${party}`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: auditRecord,
        run: `approver-action:${actionId}`,
        source: SET_FCT_TERMS_ACTION,
        kind: 'PartyFctChanged',
        referenceType: APPROVER_ACTION,
        referenceName: actionId,
        targetType: ModelNameEnum.Party,
        targetName: party,
        before: JSON.stringify(before),
        after: JSON.stringify(after),
        note: `${SET_FCT_TERMS_ACTION} by ${who.approverId} (owner): ${who.reason}`,
      })
      .sync();
    return { party, before, after, changed, actionId, auditRecord };
  });
}

/* ------------------------------------------------------------------ */
/* The page's read                                                      */
/* ------------------------------------------------------------------ */

export interface FctTermsLastChange {
  on: string | null;
  by: string | null;
  byOwner: boolean;
  reason: string | null;
}

export interface FctContractorView {
  party: string;
  terms: FctPartyDefaults;
  vatPercent: number | null;
  citPercent: number | null;
  /** The terms still to decide before its tax is drafted or returned. */
  notDecided: (
    | 'vatGroup'
    | 'citLine'
    | 'priceIncludesTax'
    | 'borneTaxAccount'
  )[];
  /** YYYY-MM, oldest first: months whose returns these terms decide. */
  returnMonths: string[];
  lastChange: FctTermsLastChange | null;
  /** Issue 382: goods and services priced separately, or not. */
  goods: GoodsState;
}

export interface ForeignContractorsView {
  contractors: FctContractorView[];
  /**
   * The suppliers that may be contractors, the likeliest first: VAT withheld
   * on their payable, or on the owner's saved list of the VAT return page
   * (so everyone that page names is here), with terms saved earlier, or
   * paid in a foreign currency. null for a viewer: only the owner and
   * approvers see other suppliers.
   */
  others:
    | {
        party: string;
        currency: string | null;
        withheld: boolean;
        onVatReturn: boolean;
        terms: FctPartyDefaults;
        returnMonths: string[];
      }[]
    | null;
  /** Everyone else paid: the months, for a name the owner types. */
  paidMonths: { party: string; returnMonths: string[] }[] | null;
  /** The books' currency: tax is drafted with a payment on VND books only. */
  booksCurrency: string;
  vatRates: { key: string; percent: number | null }[];
  citRates: { key: string; percent: number | null }[];
  /** Accounts that can take the tax the company bears. */
  borneTaxAccounts: string[];
}

/** The terms that aren't decided, as the drafted tax and the return ask. */
export function undecidedTerms(
  d: FctPartyDefaults
): FctContractorView['notDecided'] {
  return [
    ...(d.vatGroup ? [] : (['vatGroup'] as const)),
    ...(d.citLine ? [] : (['citLine'] as const)),
    ...(d.priceIncludesTax === null ? (['priceIncludesTax'] as const) : []),
    ...(d.priceIncludesTax === false && !d.borneTaxAccount
      ? (['borneTaxAccount'] as const)
      : []),
  ];
}

/**
 * By party: the months from the form's first (2026-07) with a posted
 * document that settles its payable with money or with tax withheld (what
 * get_fct_return reads), and whether VAT was withheld on one.
 */
async function settledMonths(fyo: Fyo) {
  const kinds = await accountKinds(fyo);
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
  })) as Row[];
  // get_fct_return's defaults: 3331 with its sub-accounts, and 3334.
  const coded = (is: (code: string) => boolean) =>
    new Set(
      accounts
        .filter((a) => is(String(a.accountNumber ?? '')))
        .map((a) => String(a.name))
    );
  const vat = coded((c) => c.startsWith('3331'));
  const cit = coded((c) => c === '3334');
  const wanted = [
    ...new Set([...kinds.payable, ...kinds.money, ...vat, ...cit]),
  ];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'party',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: { account: ['in', wanted], reverted: false } as never,
  })) as Row[];
  const docs = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    const list = docs.get(key);
    if (list) list.push(r);
    else docs.set(key, [r]);
  }
  const out = new Map<string, { months: Set<string>; withheld: boolean }>();
  for (const doc of docs.values()) {
    const credit = (set: Set<string>) =>
      doc
        .filter((r) => set.has(String(r.account)))
        .reduce((n, r) => n + u(r.credit) - u(r.debit), ZERO);
    const vatWithheld = credit(vat) > ZERO;
    if (credit(kinds.money) <= ZERO && !vatWithheld && credit(cit) <= ZERO)
      continue;
    const settled = new Map<string, bigint>();
    for (const r of doc)
      if (r.party && kinds.payable.has(String(r.account)))
        settled.set(
          String(r.party),
          (settled.get(String(r.party)) ?? ZERO) + u(r.debit) - u(r.credit)
        );
    const date = ledgerDateToISO(doc[0].date as never) ?? '';
    for (const [party, amount] of settled) {
      // Withheld on a bill, which settles nothing: the VAT return page names
      // the party, the returns give it no figures.
      if (amount <= ZERO && !vatWithheld) continue;
      const at = out.get(party) ?? {
        months: new Set<string>(),
        withheld: false,
      };
      if (amount > ZERO && date >= FCT_RETURN_FORM_FROM)
        at.months.add(date.slice(0, 7));
      if (vatWithheld) at.withheld = true;
      out.set(party, at);
    }
  }
  return out;
}

/** Every party on a list of contractors the owner saved on the VAT return. */
async function savedContractors(fyo: Fyo): Promise<Set<string>> {
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return new Set();
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['value'],
    filters: { choice: 'fctContractors' },
  })) as Row[];
  return new Set(rows.flatMap((r) => namesOf(r.value)));
}

/**
 * What the owner's page records when no reason was typed (an approver action
 * must have one): read back as none, so the page shows no reason the owner
 * didn't give. ui/src/lib/fctTerms.ts has the same words.
 */
export const NO_REASON_GIVEN = 'No reason given.';

/** The latest PartyFctChanged of each party, who made it and why. */
async function lastChanges(fyo: Fyo): Promise<Map<string, FctTermsLastChange>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetName', 'referenceType', 'referenceName', 'note', 'created'],
    filters: { kind: 'PartyFctChanged' },
    orderBy: 'created',
    order: 'asc',
  })) as Row[];
  const latest = new Map(rows.map((r) => [String(r.targetName), r]));
  const out = new Map<string, FctTermsLastChange>();
  if (!latest.size) return out;
  const zone = (await companyTimeZone(fyo)).timeZone;
  for (const [party, r] of latest) {
    const created = r.created ? new Date(r.created as string | Date) : null;
    const on =
      created && !Number.isNaN(created.getTime())
        ? dateIn(created, zone)
        : null;
    if (r.referenceType === APPROVER_ACTION) {
      const [a] = (await fyo.db.getAllRaw(APPROVER_ACTION, {
        fields: ['approverId', 'reason'],
        filters: { name: String(r.referenceName) },
      })) as Row[];
      out.set(party, {
        on,
        by: (a?.approverId as string) || null,
        byOwner: true,
        reason:
          a?.reason && a.reason !== NO_REASON_GIVEN ? String(a.reason) : null,
      });
      continue;
    }
    // recordConfigAudit's note: "<tool> by <agent>: <reason>".
    const m = /^\S+ by (.*?): ([\s\S]*)$/.exec(String(r.note ?? ''));
    out.set(party, {
      on,
      by: m?.[1] ?? null,
      byOwner: false,
      reason: m?.[2] || null,
    });
  }
  return out;
}

const ratesAt = (table: Record<string, Rate[]>, date: string) =>
  Object.entries(table).map(([key, rates]) => ({
    key,
    percent: rateOn(rates, date)?.percent ?? null,
  }));

export async function foreignContractorsView(
  fyo: Fyo,
  viewer: boolean
): Promise<ForeignContractorsView> {
  if (!hasFctFields(fyo))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'Foreign contractor tax is for a company in Vietnam.',
      { reason: 'FCT_NOT_VIETNAM' }
    );
  const today = await companyToday(fyo);
  const vatRates = ratesAt(FCT_VAT_RATES, today);
  const citRates = ratesAt(FCT_CIT_RATES, today);
  const percent = (list: typeof vatRates, key: string | null) =>
    list.find((r) => r.key === key)?.percent ?? null;
  const parties = (
    (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name', 'role', 'currency', ...FCT_PARTY_FIELDS],
    })) as Row[]
  ).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const settled = await settledMonths(fyo);
  const changes = viewer
    ? new Map<string, FctTermsLastChange>()
    : await lastChanges(fyo);
  const goods = await goodsStates(
    fyo,
    parties
      .filter((p) => fctDefaultsOf(p).foreignContractor)
      .map((p) => String(p.name))
  );
  const monthsOf = (party: string) =>
    [...(settled.get(party)?.months ?? [])].sort();

  const contractors: FctContractorView[] = [];
  const others: NonNullable<ForeignContractorsView['others']> = [];
  const paidMonths: NonNullable<ForeignContractorsView['paidMonths']> = [];
  const saved = viewer ? new Set<string>() : await savedContractors(fyo);
  const books = String(fyo.singles.SystemSettings?.currency ?? '');
  for (const p of parties) {
    const party = String(p.name);
    const terms = fctDefaultsOf(p);
    if (terms.foreignContractor) {
      contractors.push({
        party,
        terms,
        vatPercent: percent(vatRates, terms.vatGroup),
        citPercent: percent(citRates, terms.citLine),
        notDecided: undecidedTerms(terms),
        returnMonths: monthsOf(party),
        lastChange: changes.get(party) ?? null,
        goods: goods.get(party)!,
      });
      continue;
    }
    if (viewer) continue;
    const at = settled.get(party);
    const onVatReturn = saved.has(party);
    const earlier =
      !!terms.vatGroup ||
      !!terms.citLine ||
      terms.priceIncludesTax !== null ||
      terms.treatyCitReliefPercent > 0 ||
      !!terms.borneTaxAccount;
    const currency = (p.currency as string) || books;
    const named = !!at?.withheld || onVatReturn || earlier;
    if (named || (at && p.role !== 'Customer' && currency !== 'VND'))
      others.push({
        party,
        currency: currency || null,
        withheld: !!at?.withheld,
        onVatReturn,
        terms,
        returnMonths: monthsOf(party),
      });
    else if (at?.months.size)
      paidMonths.push({ party, returnMonths: monthsOf(party) });
  }
  const likely = (o: typeof others[number]) =>
    o.withheld ? 0 : o.onVatReturn ? 1 : 2;
  // By name within each (the parties are in name order already).
  others.sort((a, b) => likely(a) - likely(b));

  const borne = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'rootType', 'isGroup', 'disabled'],
  })) as Row[];
  return {
    contractors,
    others: viewer ? null : others,
    paidMonths: viewer ? null : paidMonths,
    booksCurrency: books,
    vatRates,
    citRates,
    borneTaxAccounts: viewer
      ? []
      : borne
          .filter(
            (a) =>
              a.rootType === 'Expense' &&
              !Number(a.isGroup) &&
              !Number(a.disabled) &&
              !['Payable', 'Receivable', 'Cash', 'Bank'].includes(
                String(a.accountType ?? '')
              )
          )
          .map((a) => String(a.name))
          .sort((a, b) => a.localeCompare(b)),
  };
}
