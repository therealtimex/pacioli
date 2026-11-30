/**
 * Pacioli (#18 follow-up, lead core2-task r9 item 1): a group account holds
 * accounts, not entries. Frappe Books filters groups out of the account
 * pickers but never refused one at posting, so a line, a setting (stock in
 * hand, cost of goods sold, round off) or an import could post into one.
 *
 * - `assertNoGroupAccounts`: called by `LedgerPosting.post()` for every
 *   posting document (POSTING_SCHEMAS) before anything is written. It names
 *   the account and where the document took it from. A reversal (cancel) is
 *   not refused, so an entry already on a group can still be undone.
 * - `entriesOnGroupAccounts`: a read-only list of live ledger entries on
 *   accounts that are groups now. Nothing is changed.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export class GroupAccountError extends ValidationError {
  code = 'GROUP_ACCOUNT_POSTING' as const;
  accounts: string[];
  constructor(message: string, accounts: string[]) {
    super(message);
    this.name = 'GroupAccountError';
    this.accounts = accounts;
  }
}

/** Where a document names an account: its fields and its table rows. */
function placesOf(doc: Doc, account: string): string[] {
  const places: string[] = [];
  for (const field of doc.schema.fields) {
    if (
      field.fieldtype === 'Link' &&
      field.target === ModelNameEnum.Account &&
      doc[field.fieldname] === account
    ) {
      places.push(`field ${field.label ?? field.fieldname}`);
    }
    if (field.fieldtype !== 'Table') {
      continue;
    }
    const rows = (doc[field.fieldname] ?? []) as Doc[];
    rows.forEach((row, i) => {
      for (const rf of row.schema?.fields ?? []) {
        if (
          rf.fieldtype === 'Link' &&
          rf.target === ModelNameEnum.Account &&
          row[rf.fieldname] === account
        ) {
          places.push(
            `${field.label ?? field.fieldname} row ${i + 1} (${
              rf.label ?? rf.fieldname
            })`
          );
        }
      }
    });
  }
  return places;
}

export async function assertNoGroupAccounts(
  fyo: Fyo,
  doc: Doc,
  accounts: string[]
): Promise<void> {
  const names = [...new Set(accounts.filter(Boolean))];
  if (!names.length) {
    return;
  }
  const groups = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { name: ['in', names], isGroup: true },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!groups.length) {
    return;
  }
  const parts = groups.map((g) => {
    const places = placesOf(doc, g);
    const where = places.length
      ? places.join(', ')
      : 'not on a line: from a setting (e.g. Inventory Settings or the round-off account)';
    return `${g} (${where})`;
  });
  throw new GroupAccountError(
    `${doc.schemaName} ${String(doc.name ?? '')} posts to ${
      groups.length === 1 ? 'a group account' : 'group accounts'
    }: ${parts.join('; ')}. A group holds accounts, not entries: use one of ` +
      `its accounts. Nothing was posted.`,
    groups
  );
}

export interface EntryOnGroupAccount {
  account: string;
  referenceType: string;
  referenceName: string;
  debit: string;
  credit: string;
}

/**
 * Live ledger entries (not reverted) on accounts that are groups now, one
 * row per document and account, oldest first. Read-only.
 */
export async function entriesOnGroupAccounts(
  fyo: Fyo
): Promise<EntryOnGroupAccount[]> {
  const groups = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: true },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!groups.length) {
    return [];
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'referenceType',
      'referenceName',
      'debit',
      'credit',
      'reverted',
    ],
    filters: { account: ['in', groups] },
    orderBy: 'date',
    order: 'asc',
  })) as Record<string, unknown>[];
  const out = new Map<string, EntryOnGroupAccount>();
  for (const r of rows) {
    if (Number(r.reverted)) {
      continue;
    }
    const key = `${String(r.referenceType)}\u0000${String(
      r.referenceName
    )}\u0000${String(r.account)}`;
    const e = out.get(key) ?? {
      account: String(r.account),
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
      debit: '0',
      credit: '0',
    };
    e.debit = fyo.pesa(e.debit).add(String(r.debit ?? 0)).store;
    e.credit = fyo.pesa(e.credit).add(String(r.credit ?? 0)).store;
    out.set(key, e);
  }
  return [...out.values()];
}

export interface GroupAccountReference {
  /** `AccountingSettings`, `Item`, `PaymentMethod`, `Party` or `Tax`. */
  schemaName: string;
  /** The record (a single's schema name for settings). */
  name: string;
  fieldname: string;
  account: string;
}

/** Masters whose accounts a posting takes: [schema, fields, parent field]. */
const MASTER_ACCOUNTS: [string, string[], string][] = [
  [ModelNameEnum.Item, ['incomeAccount', 'expenseAccount'], 'name'],
  [ModelNameEnum.PaymentMethod, ['account'], 'name'],
  [ModelNameEnum.Party, ['defaultAccount'], 'name'],
  // A tax row's payment account takes the tax when the invoice is paid
  // (verifier-2 r33 item 1).
  [ModelNameEnum.TaxDetail, ['account', 'payment_account'], 'parent'],
  // Masters whose accounts drafts take: a redemption (loyalty), a
  // depreciation (fixed asset), an allocation (verifier-2 r33).
  [ModelNameEnum.LoyaltyProgram, ['expenseAccount'], 'name'],
  [
    ModelNameEnum.FixedAsset,
    [
      'assetAccount',
      'accumulatedDepreciationAccount',
      'depreciationExpenseAccount',
    ],
    'name',
  ],
  [
    ModelNameEnum.AllocationSchedule,
    ['balanceAccount', 'targetAccount'],
    'name',
  ],
];

/**
 * Settings and masters that name a group account (read-only): a posting
 * that takes one is refused (assertNoGroupAccounts), so they are what to
 * point at one of the group's accounts. Every Account link on a single
 * (Accounting, Inventory, POS settings…), and the item, payment method,
 * party, tax-row (account and payment account), loyalty program, fixed
 * asset and allocation schedule accounts.
 */
export async function groupAccountReferences(
  fyo: Fyo
): Promise<GroupAccountReference[]> {
  const groups = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: true },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  return groups.size ? await referencesTo(fyo, groups) : [];
}

/** Settings and masters naming any of `accounts` (read-only). */
async function referencesTo(
  fyo: Fyo,
  accounts: Set<string>
): Promise<GroupAccountReference[]> {
  const out: GroupAccountReference[] = [];
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema?.isSingle) {
      continue;
    }
    const fields = schema.fields
      .filter((f) => f.fieldtype === 'Link' && f.target === 'Account')
      .map((f) => f.fieldname);
    if (!fields.length) {
      continue;
    }
    const rows = (await fyo.db.getAllRaw('SingleValue', {
      fields: ['fieldname', 'value'],
      filters: { parent: schema.name, fieldname: ['in', fields] },
    })) as { fieldname: string; value: string }[];
    for (const r of rows) {
      if (accounts.has(r.value)) {
        out.push({
          schemaName: schema.name,
          name: schema.name,
          fieldname: r.fieldname,
          account: r.value,
        });
      }
    }
  }
  for (const [schemaName, fields, nameField] of MASTER_ACCOUNTS) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: [nameField, ...fields],
    })) as Record<string, string>[];
    for (const r of rows) {
      for (const f of fields) {
        if (r[f] && accounts.has(r[f])) {
          out.push({
            schemaName:
              schemaName === ModelNameEnum.TaxDetail ? 'Tax' : schemaName,
            name: r[nameField],
            fieldname: f,
            account: r[f],
          });
        }
      }
    }
  }
  return out;
}

/** Posting documents (not submitted, not cancelled) naming `account`. */
export async function draftsNaming(
  fyo: Fyo,
  account: string
): Promise<{ schemaName: string; name: string; fieldname: string }[]> {
  const out: { schemaName: string; name: string; fieldname: string }[] = [];
  const seen = new Set<string>();
  const add = (schemaName: string, name: string, fieldname: string) => {
    const k = `${schemaName}\u0000${name}\u0000${fieldname}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ schemaName, name, fieldname });
    }
  };
  for (const schemaName of POSTING_DOCUMENTS) {
    const schema = fyo.schemaMap[schemaName];
    if (!schema) continue;
    const drafts = new Set(
      (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['name'],
          filters: { submitted: false, cancelled: false },
        })) as { name: string }[]
      ).map((r) => r.name)
    );
    if (!drafts.size) continue;
    const own = schema.fields
      .filter((f) => f.fieldtype === 'Link' && f.target === 'Account')
      .map((f) => f.fieldname);
    if (own.length) {
      const rows = (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', ...own],
      })) as Record<string, string>[];
      for (const r of rows) {
        for (const f of own) {
          if (drafts.has(r.name) && r[f] === account)
            add(schemaName, r.name, f);
        }
      }
    }
    for (const table of schema.fields.filter((f) => f.fieldtype === 'Table')) {
      const child = fyo.schemaMap[(table as { target: string }).target];
      const fields = (child?.fields ?? [])
        .filter((f) => f.fieldtype === 'Link' && f.target === 'Account')
        .map((f) => f.fieldname);
      if (!child || !fields.length) continue;
      const rows = (await fyo.db.getAllRaw(child.name, {
        fields: ['parent', ...fields],
        filters: { parentSchemaName: schemaName },
      })) as Record<string, string>[];
      for (const r of rows) {
        for (const f of fields) {
          if (drafts.has(r.parent) && r[f] === account) {
            add(schemaName, r.parent, `${table.fieldname}.${f}`);
          }
        }
      }
    }
  }
  return out;
}

const POSTING_DOCUMENTS = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

export interface Repointed {
  /** Moved to the new account. */
  moved: GroupAccountReference[];
  /** Left: a tax template a posted invoice line names (it is frozen). */
  kept: GroupAccountReference[];
  /** Drafts naming the old account: not touched (refused at submit). */
  drafts: { schemaName: string; name: string; fieldname: string }[];
}

/**
 * Pacioli (lead core2-task r10 item 2): `from` became a group with `to` as
 * its only leaf (createSubAccount): the settings and masters naming `from`
 * name `to` now, each logged once. Drafts are not touched, only listed. A
 * tax template that a posted invoice line names is left (its rows are read
 * again whenever that invoice is synced).
 */
export async function repointReferences(
  fyo: Fyo,
  from: string,
  to: string,
  // eslint-disable-next-line no-console
  log: (message: string) => void = (m) => console.info(`[pacioli] ${m}`)
): Promise<Repointed> {
  const refs = await referencesTo(fyo, new Set([from]));
  const moved: GroupAccountReference[] = [];
  const kept: GroupAccountReference[] = [];
  const usedTaxes = await taxesOnPostedLines(fyo);
  for (const r of refs) {
    if (r.schemaName === 'Tax' && usedTaxes.has(r.name)) {
      kept.push(r);
      log(
        `${from} became a group: Tax ${r.name} still names it (a posted invoice uses the template); make a new template`
      );
      continue;
    }
    if (fyo.schemaMap[r.schemaName]?.isSingle) {
      const doc = await fyo.doc.getDoc(r.schemaName);
      await doc.setAndSync(r.fieldname, to);
    } else if (r.schemaName === 'Tax') {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
        fields: ['name'],
        filters: { parent: r.name, [r.fieldname]: from },
      })) as { name: string }[];
      for (const row of rows) {
        await fyo.db.update(ModelNameEnum.TaxDetail, {
          name: row.name,
          [r.fieldname]: to,
        });
      }
      fyo.doc.removeFromCache('Tax', r.name);
    } else {
      await fyo.db.update(r.schemaName, { name: r.name, [r.fieldname]: to });
      fyo.doc.removeFromCache(r.schemaName, r.name);
    }
    moved.push({ ...r, account: to });
    log(
      `${from} became a group: ${r.schemaName} ${
        r.name === r.schemaName ? '' : `${r.name} `
      }${r.fieldname} → ${to}`
    );
  }
  return { moved, kept, drafts: await draftsNaming(fyo, from) };
}

async function taxesOnPostedLines(fyo: Fyo): Promise<Set<string>> {
  const out = new Set<string>();
  for (const [parent, child] of [
    [ModelNameEnum.SalesInvoice, ModelNameEnum.SalesInvoiceItem],
    [ModelNameEnum.PurchaseInvoice, ModelNameEnum.PurchaseInvoiceItem],
  ]) {
    const posted = new Set(
      (
        (await fyo.db.getAllRaw(parent, {
          fields: ['name'],
          filters: { submitted: true },
        })) as { name: string }[]
      ).map((r) => r.name)
    );
    if (!posted.size) continue;
    const rows = (await fyo.db.getAllRaw(child, {
      fields: ['parent', 'tax'],
    })) as { parent: string; tax?: string }[];
    for (const r of rows) {
      if (r.tax && posted.has(r.parent)) out.add(r.tax);
    }
  }
  return out;
}
