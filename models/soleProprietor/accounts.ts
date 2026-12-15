/**
 * Pacioli (issue 170, US-1; team/task/us1/plan.md): a sole proprietor's
 * own equity accounts on the Standard chart (#99), made at setup as
 * `sole-proprietor`, on a change to it, or (a company that already is one)
 * on first use: set_up_owner_accounts, or the year-end close.
 *
 * - **Owner's Capital** (Equity leaf beside Capital Stock): what the owner
 *   puts in; the year's result closes into it (models/closing/yearEnd.ts).
 * - **Owner's Draws** (the same): what the owner takes out, never an
 *   expense; closed into the capital at the year end.
 *
 * **Found again by links, never by name.** Each is named by a hidden
 * AccountingSettings Link (`ownerCapitalAccount`, `ownerDrawsAccount`) and
 * classified by a StatementClassification row (equity: capital /
 * contributions, capital / distributions), the statements' and Schedule
 * C's read. Both name the account, so rename_account and the delete tools
 * refuse it from then on (ACCOUNT_IN_USE).
 *
 * For each, in order:
 * 1. the stored link: used (refused when closed, or not an Equity leaf);
 * 2. no link: the one open Equity leaf the company itself classified so
 *    (#49's "Owner Capital", "Owner Drawings"), adopted: nothing is
 *    duplicated, and no balance moves;
 * 3. otherwise the default name: an open Equity leaf with it is used, one
 *    of another kind or closed is refused; none, it is made.
 * Missing links and classification rows are then written; a row the owner
 * set is never rewritten. Idempotent, in one transaction. Existing entries
 * never move.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { settingName } from 'models/statements/classification';
import { ModelNameEnum } from 'models/types';

export const SOLE_PROPRIETOR = 'sole-proprietor';
/** The names a new account takes (its key); never used to find one. */
export const OWNER_CAPITAL = "Owner's Capital";
export const OWNER_DRAWS = "Owner's Draws";
export const OWNER_CAPITAL_FIELD = 'ownerCapitalAccount';
export const OWNER_DRAWS_FIELD = 'ownerDrawsAccount';

/** What the two accounts are for, in an owner's words. */
export const OWNER_WORDS =
  'Money the owner puts in goes to the capital account; what the owner takes out goes to the draws account, never to an expense.';

export type OwnerAccountRole = 'capital' | 'draws';

export class OwnerAccountError extends Error {
  code: 'CHART_UNKNOWN' | 'ACCOUNT_CLOSED' | 'OWNER_ACCOUNT_CONFLICT';
  account: string | null;
  /** What is wrong and the way out, without "Nothing was made." */
  lead: string;
  constructor(
    code: OwnerAccountError['code'],
    lead: string,
    account: string | null = null
  ) {
    super(`${lead} Nothing was made.`);
    this.name = 'OwnerAccountError';
    this.code = code;
    this.account = account;
    this.lead = lead;
  }
}

interface Row {
  name: string;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
}

const ROLES: {
  role: OwnerAccountRole;
  field: string;
  name: string;
  movement: 'contributions' | 'distributions';
  for: string;
}[] = [
  {
    role: 'capital',
    field: OWNER_CAPITAL_FIELD,
    name: OWNER_CAPITAL,
    movement: 'contributions',
    for: "the owner's capital",
  },
  {
    role: 'draws',
    field: OWNER_DRAWS_FIELD,
    name: OWNER_DRAWS,
    movement: 'distributions',
    for: "the owner's draws",
  },
];

const article = (w: string) => (/^[AEIOU]/.test(w) ? 'an' : 'a');
const kindWords = (r: Row) =>
  r.isGroup ? 'a group' : `${article(r.rootType)} ${r.rootType} account`;

/** True when the company is a sole proprietor on `day`. */
export async function isSoleProprietorOn(
  fyo: Fyo,
  day: string
): Promise<boolean> {
  return (await organizationTypeOn(fyo, day)) === SOLE_PROPRIETOR;
}

async function storedLink(fyo: Fyo, field: string): Promise<string | null> {
  const v = (await fyo.getValue(ModelNameEnum.AccountingSettings, field)) as
    | string
    | undefined;
  return v || null;
}

/**
 * The owner's accounts as their links name them (null for one not made
 * yet, or whose account is gone). Reads only.
 */
export async function ownerAccounts(
  fyo: Fyo
): Promise<{ capital: string | null; draws: string | null }> {
  const out = { capital: null, draws: null } as {
    capital: string | null;
    draws: string | null;
  };
  for (const r of ROLES) {
    const name = await storedLink(fyo, r.field);
    if (name && (await fyo.db.exists(ModelNameEnum.Account, name)))
      out[r.role] = name;
  }
  return out;
}

export interface OwnerAccountResult {
  name: string;
  created: boolean;
  /** An account the company kept already (its own classification). */
  adopted: boolean;
}

/** Makes or finds the owner's two accounts; writes their links and rows. */
export async function ensureOwnerAccounts(
  fyo: Fyo
): Promise<{ capital: OwnerAccountResult; draws: OwnerAccountResult }> {
  return withDbTransaction(fyo, async () => {
    const rows = (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'parentAccount', 'rootType', 'isGroup', 'disabled'],
      })) as Record<string, unknown>[]
    ).map(
      (r): Row => ({
        name: String(r.name),
        parentAccount: (r.parentAccount as string) || null,
        rootType: String(r.rootType ?? ''),
        isGroup: Boolean(r.isGroup),
        disabled: Boolean(r.disabled),
      })
    );
    const settings = (await fyo.db.getAllRaw(
      ModelNameEnum.StatementClassification,
      { fields: ['account', 'statement', 'component', 'movement'] }
    )) as Record<string, unknown>[];
    const equitySetting = new Map(
      settings
        .filter((s) => s.statement === 'equity')
        .map((s) => [String(s.account), s])
    );
    const openEquityLeaf = (r: Row) =>
      !r.isGroup && !r.disabled && r.rootType === 'Equity';

    const check = (have: Row, w: typeof ROLES[number]) => {
      if (have.disabled)
        throw new OwnerAccountError(
          'ACCOUNT_CLOSED',
          `The account “${have.name}” exists but is closed. Open it again, or rename it.`,
          have.name
        );
      if (have.isGroup || have.rootType !== 'Equity')
        throw new OwnerAccountError(
          'OWNER_ACCOUNT_CONFLICT',
          `The account “${have.name}” exists but is ${kindWords(
            have
          )}, not an Equity account, so Pacioli can’t use it for ${
            w.for
          }. Rename that account, or move it under Equity.`,
          have.name
        );
    };

    // Where a new one goes: beside Capital Stock, else the top Equity group.
    const parentOf = () =>
      rows.find(
        (r) =>
          r.isGroup &&
          r.rootType === 'Equity' &&
          rows.some(
            (c) => c.name === 'Capital Stock' && c.parentAccount === r.name
          )
      ) ??
      rows.find(
        (r) => r.isGroup && r.rootType === 'Equity' && !r.parentAccount
      );

    const out = {} as Record<OwnerAccountRole, OwnerAccountResult>;
    const taken = new Set<string>();
    for (const w of ROLES) {
      const link = await storedLink(fyo, w.field);
      const linked = link ? rows.find((r) => r.name === link) : undefined;
      if (linked) {
        check(linked, w);
        out[w.role] = { name: linked.name, created: false, adopted: false };
        taken.add(linked.name);
        continue;
      }
      const own = rows.filter((r) => {
        const s = equitySetting.get(r.name);
        return (
          openEquityLeaf(r) &&
          !taken.has(r.name) &&
          s?.component === 'capital' &&
          s?.movement === w.movement
        );
      });
      if (own.length === 1) {
        out[w.role] = { name: own[0].name, created: false, adopted: true };
        taken.add(own[0].name);
        continue;
      }
      const have = rows.find((r) => r.name === w.name);
      if (have) {
        check(have, w);
        out[w.role] = { name: have.name, created: false, adopted: false };
        taken.add(have.name);
        continue;
      }
      const parent = parentOf();
      if (!parent)
        throw new OwnerAccountError(
          'CHART_UNKNOWN',
          `${w.name} goes in an equity group, and this company’s chart has none.`
        );
      if (parent.disabled)
        throw new OwnerAccountError(
          'ACCOUNT_CLOSED',
          `The account “${parent.name}” is closed, so nothing can be made under it. Open it again.`,
          parent.name
        );
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name: w.name,
          parentAccount: parent.name,
          rootType: 'Equity',
          isGroup: false,
          accountType: 'Equity',
        })
        .sync();
      rows.push({
        name: w.name,
        parentAccount: parent.name,
        rootType: 'Equity',
        isGroup: false,
        disabled: false,
      });
      out[w.role] = { name: w.name, created: true, adopted: false };
      taken.add(w.name);
    }

    for (const w of ROLES) {
      const name = out[w.role].name;
      if ((await storedLink(fyo, w.field)) !== name)
        await fyo.singles.AccountingSettings!.setAndSync(w.field, name);
      if (!equitySetting.has(name))
        await fyo.doc
          .getNewDoc(ModelNameEnum.StatementClassification, {
            name: settingName('equity', name),
            statement: 'equity',
            account: name,
            component: 'capital',
            movement: w.movement,
          })
          .sync();
    }
    return out;
  });
}
