/**
 * Pacioli (#48, lead r15 option A): an account's label, apart from its key.
 *
 * `Account.name` stays the key: the ledger, documents, approvals and their
 * hashes name accounts by it. `Account.label` is what statements, prints
 * and pages show in its place (else the name). Relabelling changes no hash,
 * ledger row or approval, so it needs no approval: it is a recorded
 * configuration change (AuditRecord `AccountRelabelled`, before and after).
 *
 * A label is trimmed and NFC-normalised. It is refused when it equals,
 * ignoring case, another account's name or label (lead r16: as budget
 * names), so no statement shows two accounts under one name.
 *
 * Renaming the key itself (renumbering) is not this: see
 * team/core-dev-2/design-48-account-rename.md, option B, for later.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { uniqueRunStamp } from 'models/auditRun';

export const RELABEL_AUDIT_SOURCE = 'core:relabelAccount';

/** Trimmed and NFC-normalised; null when empty. */
export function normaliseLabel(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).normalize('NFC').trim();
  return s ? s : null;
}

/**
 * The comparison key: the same fold as budget names and principals
 * (agent-tools/selfApproval.ts principalKey: NFKC, format characters
 * dropped, spaces collapsed, lower case), so it doesn't follow the server's
 * locale (verifier-2 r45 note 1).
 */
const fold = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

/**
 * Why `label` can't be `account`'s label (another account's name or label,
 * ignoring case), or null.
 */
export async function accountLabelProblem(
  fyo: Fyo,
  account: string,
  label: string | null
): Promise<string | null> {
  if (!label) return null;
  const key = fold(label);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'label'],
  })) as { name: string; label: string | null }[];
  for (const r of rows) {
    if (r.name === account) continue;
    if (fold(r.name) === key) {
      return `label "${label}" is the name of account "${r.name}"; a label can't name another account.`;
    }
    if (r.label && fold(r.label) === key) {
      return `label "${label}" is already the label of account "${r.name}".`;
    }
  }
  return null;
}

/**
 * The other side (verifier-2 r45): why `name` can't be an account's name
 * (new, or renamed to it): it equals, ignoring case, another account's
 * label. `self` is the account itself (its own label may equal its name).
 */
export async function accountNameProblem(
  fyo: Fyo,
  self: string | null,
  name: string
): Promise<string | null> {
  const key = fold(name);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'label'],
  })) as { name: string; label: string | null }[];
  for (const r of rows) {
    if (r.name === self || !r.label) continue;
    if (fold(r.label) === key) {
      return `name "${name}" is the label of account "${r.name}"; an account can't be named as another account is labelled.`;
    }
  }
  return null;
}

/** Every account's label (only those that have one), by name. */
export async function accountLabels(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'label'],
  })) as { name: string; label: string | null }[];
  return new Map(
    rows
      .filter((r) => normaliseLabel(r.label))
      .map((r) => [r.name, normaliseLabel(r.label)!])
  );
}

/** What to show for `name`: its label, else the name itself. */
export function labelOf(
  labels: Map<string, string>,
  name: string | null | undefined
): string {
  if (!name) return '';
  return labels.get(name) ?? name;
}

export interface Relabelled {
  account: string;
  before: string | null;
  after: string | null;
  changed: boolean;
  auditRecord: string | null;
}

/**
 * Set (or clear, with an empty label) `account`'s label, and record it.
 * The same label again: changed false, nothing written.
 */
export async function relabelAccount(
  fyo: Fyo,
  input: {
    account: string;
    label: string | null;
    by: string;
    reason: string;
    at?: string;
  }
): Promise<Relabelled> {
  if (!(await fyo.db.exists(ModelNameEnum.Account, input.account))) {
    throw new ValidationError(`account "${input.account}" does not exist.`);
  }
  const after = normaliseLabel(input.label);
  const doc = await fyo.doc.getDoc(ModelNameEnum.Account, input.account, {
    skipDocumentCache: true,
  });
  const before = normaliseLabel(doc.label);
  if (before === after) {
    return {
      account: input.account,
      before,
      after,
      changed: false,
      auditRecord: null,
    };
  }
  const problem = await accountLabelProblem(fyo, input.account, after);
  if (problem) throw new ValidationError(problem);

  // Unique per call, also within one millisecond (lead r18's fix for the
  // ledger migrations, models/auditRun.ts).
  const run = `${RELABEL_AUDIT_SOURCE}@${uniqueRunStamp(
    input.at ? new Date(input.at) : new Date()
  )}`;
  const name = `${run}#${input.account}`;
  await withDbTransaction(fyo, async () => {
    await doc.setAndSync({ label: after });
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name,
        run,
        source: RELABEL_AUDIT_SOURCE,
        kind: 'AccountRelabelled',
        targetType: ModelNameEnum.Account,
        targetName: input.account,
        before: JSON.stringify({ label: before }),
        after: JSON.stringify({ label: after }),
        note: JSON.stringify({ by: input.by, reason: input.reason }),
      })
      .sync();
  });
  return {
    account: input.account,
    before,
    after,
    changed: true,
    auditRecord: name,
  };
}
