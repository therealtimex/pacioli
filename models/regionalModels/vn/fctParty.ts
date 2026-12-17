/**
 * Pacioli (#111 P4, task p111, a preview): a Vietnamese party's foreign
 * contractor tax (FCT) defaults, the inputs get_fct_return took per call:
 * - `foreignContractor`: this company withholds FCT when it pays the party
 *   (the direct method), so create_draft_payment drafts the tax with the
 *   payment (agent-tools/fct/fctVoucher.ts);
 * - `fctVatGroup`, `fctCitLine`: the keys of FCT_VAT_RATES / FCT_CIT_RATES
 *   (agent-tools/tools/fctReturn.ts; the Selects in schemas/regional/vn/
 *   Party.json list the same keys);
 * - `fctSecuritiesKind` (task vn11): which of the two the CIT line
 *   `securitiesReinsurance` is, 'reinsurance' or 'securitiesTransfer';
 *   empty is not decided. Reinsurance is on 01/TBH, not 01/NTNN (Circular
 *   89/2026 Art. 30.2(đ)). It changes no rate, and means nothing beside
 *   another line: read as empty there;
 * - `fctPriceIncludesTax`: 'includes' or 'excludes' (a Select so that "not
 *   decided" stays empty);
 * - `fctTreatyCitReliefPercent`: 0–100. An Int is stored as 0 when it is
 *   left empty, so 0 reads as "no relief": the conservative default (no
 *   relief without a treaty notice, never less tax withheld);
 * - `fctBorneTaxAccount`: where the tax this company bears is debited when
 *   the price excludes it (H-111-8 asks the accountant which account).
 * Checked on every save (Party.ts): the percent's range and the account's
 * kind. The defaults themselves are the accountant's choice.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export const FCT_PARTY_FIELDS = [
  'foreignContractor',
  'fctVatGroup',
  'fctCitLine',
  'fctSecuritiesKind',
  'fctPriceIncludesTax',
  'fctTreatyCitReliefPercent',
  'fctBorneTaxAccount',
] as const;

/** The CIT line that takes in both securities transfers and reinsurance. */
export const SECURITIES_LINE = 'securitiesReinsurance';
export const SECURITIES_KINDS = ['reinsurance', 'securitiesTransfer'] as const;
export type SecuritiesKind = typeof SECURITIES_KINDS[number];

export interface FctPartyDefaults {
  foreignContractor: boolean;
  vatGroup: string | null;
  citLine: string | null;
  /** Only for SECURITIES_LINE; null: not decided. */
  securitiesKind: SecuritiesKind | null;
  /** null: not decided. */
  priceIncludesTax: boolean | null;
  /** 0 when not set: no relief. */
  treatyCitReliefPercent: number;
  borneTaxAccount: string | null;
}

const text = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** An Int read from the database or a doc; null when empty. */
export function percentOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The stored values as defaults (from a raw row or a doc's values). */
export function fctDefaultsOf(row: Record<string, unknown>): FctPartyDefaults {
  const price = text(row.fctPriceIncludesTax);
  const kind = SECURITIES_KINDS.find((k) => k === text(row.fctSecuritiesKind));
  return {
    foreignContractor: Boolean(Number(row.foreignContractor ?? 0)),
    vatGroup: text(row.fctVatGroup),
    citLine: text(row.fctCitLine),
    securitiesKind: (text(row.fctCitLine) === SECURITIES_LINE && kind) || null,
    priceIncludesTax:
      price === 'includes' ? true : price === 'excludes' ? false : null,
    treatyCitReliefPercent: percentOf(row.fctTreatyCitReliefPercent) ?? 0,
    borneTaxAccount: text(row.fctBorneTaxAccount),
  };
}

/** Whether this company's Party has the FCT fields (a Vietnamese company). */
export function hasFctFields(fyo: Fyo): boolean {
  return Boolean(
    fyo.schemaMap[ModelNameEnum.Party]?.fields.some(
      (f) => f.fieldname === 'foreignContractor'
    )
  );
}

/** A party's stored defaults; null outside a Vietnamese company. */
export async function fctDefaultsFor(
  fyo: Fyo,
  party: string
): Promise<FctPartyDefaults | null> {
  if (!hasFctFields(fyo)) return null;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', ...FCT_PARTY_FIELDS],
    filters: { name: party },
  })) as Record<string, unknown>[];
  return row ? fctDefaultsOf(row) : null;
}

/** Account kinds that can't take the borne tax, in words (Product/UX R1). */
const NOT_BORNE: Record<string, string> = {
  Payable: 'payable',
  Receivable: 'receivable',
  Cash: 'cash',
  Bank: 'bank',
};
const NOT_SAVED = 'Nothing was saved.';

/** Checked on every save (models/regionalModels/vn/Party.ts). */
export async function assertFctDefaults(
  fyo: Fyo,
  row: Record<string, unknown>
): Promise<void> {
  const f = fctDefaultsOf(row);
  const raw = row.fctTreatyCitReliefPercent;
  if (
    f.treatyCitReliefPercent < 0 ||
    f.treatyCitReliefPercent > 100 ||
    !Number.isInteger(f.treatyCitReliefPercent)
  )
    throw new ValidationError(
      `Treaty relief on CIT must be a whole percent from 0 to 100%, not ${String(
        raw
      )}%. ${NOT_SAVED}`
    );
  if (!f.borneTaxAccount) return;
  const [account] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'isGroup', 'accountType', 'disabled'],
    filters: { name: f.borneTaxAccount },
  })) as Record<string, unknown>[];
  if (!account)
    throw new ValidationError(
      `There is no account "${f.borneTaxAccount}" for the tax this company bears. ${NOT_SAVED}`
    );
  const type = (account.accountType as string) || '';
  if (Number(account.isGroup))
    throw new ValidationError(
      `${f.borneTaxAccount} is a group of accounts: choose one of the accounts under it. ${NOT_SAVED}`
    );
  if (NOT_BORNE[type])
    throw new ValidationError(
      `The tax this company bears can't be recorded on ${f.borneTaxAccount}: it's a ${NOT_BORNE[type]} account. Choose the account your accountant names, usually an expense account. ${NOT_SAVED}`
    );
  if (Number(account.disabled))
    throw new ValidationError(
      `${f.borneTaxAccount} is disabled: choose another account. ${NOT_SAVED}`
    );
}
