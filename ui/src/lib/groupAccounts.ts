/**
 * r28: the settings and masters that name a group account, and the entries
 * already on groups (agent-dev r55, GET /api/view/group-account-references,
 * list_group_account_references; models/Transactional/groupAccounts.ts). A
 * group holds accounts, not entries: a posting that takes one is refused,
 * so each of these must point at one of the group's accounts. Read as
 * given; nothing here changes anything. No Vue, no DOM.
 */
export interface GroupAccountReference {
  /** A settings single (its own name), or Item, PaymentMethod, Party, Tax… */
  schemaName: string;
  name: string;
  fieldname: string;
  account: string;
  /** The tool that fixes it, or the server's words when there is none. */
  fix: string;
}
export interface EntryOnGroup {
  account: string;
  referenceType: string;
  referenceName: string;
  debit: string;
  credit: string;
}
export interface GroupAccountReferencesView {
  references: GroupAccountReference[];
  entriesOnGroups: number;
  entries: EntryOnGroup[];
}

/**
 * Where a reference lives, in words: every schema the core can name (the
 * Account links of the settings singles, and its MASTER_ACCOUNTS), pinned
 * in the suite against the server's own list. Another: as given.
 */
export const GROUP_REFERENCE_SCHEMAS = [
  'AccountingSettings',
  'InventorySettings',
  'POSSettings',
  'Defaults',
  'Item',
  'PaymentMethod',
  'Party',
  'Tax',
  'LoyaltyProgram',
  'FixedAsset',
  'AllocationSchedule',
] as const;
export function referenceSchemaKey(schemaName: string): string | null {
  return (GROUP_REFERENCE_SCHEMAS as readonly string[]).includes(schemaName)
    ? `groupRefs.schema.${schemaName}`
    : null;
}

/** A settings single: its name is its schema's (nothing more to say). */
export const isSettings = (r: GroupAccountReference): boolean =>
  r.name === r.schemaName;

/**
 * The fix, as the page says it: an agent tool (Item and Inventory Settings:
 * update_item / update_inventory_settings and the field); a tax template's
 * own rule; none yet (Accounting Settings, Party and the rest: the person
 * changes it); or, for a fix the page does not know, the server's words.
 */
export type GroupFix =
  | { kind: 'tool'; tool: string }
  | { kind: 'tax' }
  | { kind: 'none' }
  | { kind: 'given'; text: string };
export function groupFix(r: GroupAccountReference): GroupFix {
  const tool = /^(update_item|update_inventory_settings) \w+$/.exec(r.fix);
  if (tool) return { kind: 'tool', tool: r.fix };
  if (r.schemaName === 'Tax' && /^update_tax_template\b/.test(r.fix))
    return { kind: 'tax' };
  if (/^not through the tools yet\b/.test(r.fix)) return { kind: 'none' };
  return { kind: 'given', text: r.fix };
}
