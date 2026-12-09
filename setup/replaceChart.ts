/**
 * #107/#98 (core r95): replace a company's chart with another, as setup
 * makes it, while nothing uses the accounts.
 *
 * An organization type's change (agent-tools/organizationType.ts) that
 * changes the chart calls this, inside its transaction, only after it has
 * found no posted entry and nothing that names an account (`accountUsers`):
 * no document of any status, no item, party, payment method, tax template
 * or any other record. The settings that name an account (AccountingSettings'
 * defaults, InventorySettings, POSSettings, Defaults) are cleared and set
 * again by setup's own steps (the chart, the country's regional records,
 * the inventory and till accounts), so the result is a fresh setup's chart.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { createRegionalRecords } from 'regional';
import { createAccountRecords, updateInventorySettings } from './setupInstance';

/** Each Link to Account in the schemas: [schema, field, single]. */
function accountLinks(
  fyo: Fyo
): { schema: string; field: string; single: boolean }[] {
  const out: { schema: string; field: string; single: boolean }[] = [];
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema || schema.name === ModelNameEnum.Account) continue;
    for (const f of schema.fields) {
      if (
        f.fieldtype === 'Link' &&
        (f as { target?: string }).target === ModelNameEnum.Account
      )
        out.push({
          schema: schema.name,
          field: f.fieldname,
          single: !!schema.isSingle,
        });
    }
  }
  return out;
}

/**
 * What names an account, outside the settings setup itself fills: each
 * record type (its label) with how many, in schema order. Empty: nothing.
 */
export async function accountUsers(
  fyo: Fyo
): Promise<{ schema: string; label: string; count: number }[]> {
  const bySchema = new Map<string, string[]>();
  for (const l of accountLinks(fyo)) {
    if (l.single) continue;
    bySchema.set(l.schema, [...(bySchema.get(l.schema) ?? []), l.field]);
  }
  // A child table's rows count as their documents (a journal entry's lines
  // as one journal entry), under the document's own label.
  const records = new Map<string, Set<string>>();
  for (const [schema, fields] of bySchema) {
    const child = !!fyo.schemaMap[schema]?.isChild;
    const rows = (await fyo.db.getAllRaw(schema, {
      fields: [
        'name',
        ...fields,
        ...(child ? ['parent', 'parentSchemaName'] : []),
      ],
    })) as Record<string, unknown>[];
    for (const r of rows) {
      if (!fields.some((f) => r[f])) continue;
      const owner = child ? String(r.parentSchemaName ?? schema) : schema;
      const id = child ? String(r.parent) : String(r.name);
      records.set(owner, (records.get(owner) ?? new Set()).add(id));
    }
  }
  return [...records].map(([schema, ids]) => ({
    schema,
    label: fyo.schemaMap[schema]?.label ?? schema,
    count: ids.size,
  }));
}

/**
 * Replace the chart: every account removed, the settings that name one
 * cleared, then setup's chart, bank account, discount account, default and
 * inventory and till accounts, and the chart's reporting pack. Returns how
 * many accounts went and came. The caller holds the transaction.
 */
export async function replaceChart(
  fyo: Fyo,
  chartOfAccounts: string
): Promise<{ accountsRemoved: number; accountsAdded: number }> {
  const users = await accountUsers(fyo);
  if (users.length)
    throw new Error(
      `replaceChart: accounts in use (${users
        .map((u) => `${u.count} ${u.label}`)
        .join(', ')})`
    );

  // The settings that name an account, cleared: setup's steps fill only
  // empty ones. Removed as stored values (a required one, the till's cash
  // account, can't be saved empty), then each settings doc read again.
  // The chart's reporting pack goes with it; the new chart sets its own.
  const singles = new Set<string>([ModelNameEnum.AccountingSettings]);
  for (const l of accountLinks(fyo)) {
    if (!l.single) continue;
    await fyo.db.deleteAll('SingleValue', {
      parent: l.schema,
      fieldname: l.field,
    });
    singles.add(l.schema);
  }
  await fyo.db.deleteAll('SingleValue', {
    parent: ModelNameEnum.AccountingSettings,
    fieldname: 'reportingPack',
  });
  for (const schema of singles) {
    await (await fyo.doc.getDoc(schema)).load();
    await (
      fyo.singles as Record<string, { load(): Promise<void> } | undefined>
    )[schema]?.load();
  }
  const settings = fyo.singles.AccountingSettings!;

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount'],
  })) as { name: string; parentAccount: string | null }[];
  // A parent can't go before its children (parentAccount is ON DELETE
  // RESTRICT): leaves first, a level at a time.
  let left = rows;
  while (left.length) {
    const parents = new Set(left.map((r) => r.parentAccount).filter(Boolean));
    const leaves = left.filter((r) => !parents.has(r.name)).map((r) => r.name);
    if (!leaves.length)
      throw new Error('replaceChart: the accounts form a cycle');
    await fyo.db.deleteAll(ModelNameEnum.Account, { name: ['in', leaves] });
    left = left.filter((r) => !leaves.includes(r.name));
  }
  const names = rows.map((r) => r.name);
  for (const name of names)
    fyo.doc.removeFromCache(ModelNameEnum.Account, name);

  const country = String(settings.country);
  const bankName = String(settings.bankName ?? '') || fyo.t`Bank`;
  // The chart is made as setup makes it, before setup is complete (a
  // root account has no parent then: Account's parentAccount is required
  // once it is). Set back whatever happens; the caller's transaction
  // undoes the rest on a failure.
  await settings.setAndSync('setupComplete', false);
  try {
    await createAccountRecords(bankName, country, chartOfAccounts, fyo);
    // core-verify r58 S2-1: setup's regional step, in setup's order
    // (setupInstance): Vietnam's VAT templates and its round-off, write-off
    // and exchange accounts. Templates that exist are left as they are.
    await createRegionalRecords(country, fyo);
    await updateInventorySettings(fyo);
  } finally {
    await settings.setAndSync('setupComplete', true);
  }

  const added = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
  })) as unknown[];
  return { accountsRemoved: names.length, accountsAdded: added.length };
}
