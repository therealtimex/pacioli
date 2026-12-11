/**
 * core2 r169 piece 4 (#90 P5, r116's follow-up; Product/UX
 * words-core2-r169 W1): what a release does, for its approval card. A
 * release is a journal entry debiting the release account (4800) on a line
 * naming a restriction (create_draft_restriction_release). The card says:
 * "Releases 1,000.00 from "R" on 2026-08-31: 3,000.00 is left now,
 * 2,000.00 after this release. The 1,000.00 moves from net assets with
 * donor restrictions to net assets without donor restrictions. Total net
 * assets stay the same." With others waiting: "Another release of 500.00
 * from it is waiting for approval." (or "2 other releases (800.00) …"),
 * and when they come to more than is left after this one: "Together they
 * come to more than is left after this release, so whichever posts last
 * will be refused."
 *
 * Read live when the card opens. `leftNow` is what's left on the release's
 * date from posted entries, as create_draft_restriction_release's
 * `leftAfter` reads it; `leftAfter` = leftNow − amount; `otherPending`
 * counts the other open release drafts naming it (this one left out).
 * Only from the models, so approvals.ts can read it without a cycle.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  isReleaseAccount,
  leftOf,
  restrictionRows,
} from 'models/baseModels/DonorRestriction/restrictions';
import { calendarDateString } from 'models/posting/postingContent';
import {
  centsToString,
  toCents,
} from 'models/regionalModels/us/donorAcknowledgment';
import { ModelNameEnum } from 'models/types';

export interface RestrictionReleaseFacts {
  restriction: string;
  amount: string;
  date: string;
  leftNow: string;
  leftAfter: string;
  otherPending: { count: number; amount: string; moreThanLeftAfter: boolean };
}

/** The release `doc` makes (one restriction), or null when it is none. */
export async function restrictionReleaseFacts(
  fyo: Fyo,
  doc: Doc
): Promise<RestrictionReleaseFacts | null> {
  if (doc.schemaName !== ModelNameEnum.JournalEntry) return null;
  const date = calendarDateString(doc.date);
  if (!date) return null;
  const cache = new Map();
  const released = new Map<string, bigint>();
  for (const row of (doc.accounts as Doc[] | undefined) ?? []) {
    const name = String(row.donorRestriction ?? '');
    const debit = toCents(row.debit);
    if (!name || debit <= 0n) continue;
    if (!(await isReleaseAccount(fyo, String(row.account ?? ''), cache)))
      continue;
    released.set(name, (released.get(name) ?? 0n) + debit);
  }
  if (released.size !== 1) return null;
  const [[restriction, cents]] = [...released];
  const rows =
    (await restrictionRows(fyo, [restriction])).get(restriction) ?? [];
  const leftNow = leftOf(rows, date);
  const leftAfter = leftNow - cents;
  const others = await otherPendingReleases(
    fyo,
    restriction,
    String(doc.name ?? ''),
    cache
  );
  return {
    restriction,
    amount: centsToString(cents),
    date,
    leftNow: centsToString(leftNow),
    leftAfter: centsToString(leftAfter),
    otherPending: {
      count: others.count,
      amount: centsToString(others.amount),
      moreThanLeftAfter: others.count > 0 && others.amount > leftAfter,
    },
  };
}

/**
 * core2 r169b (verifier-2's S3 via ui r145; the lead): of these unposted
 * journal entries, the ones waiting for approval: a submit approval that is
 * pending, or approved and not yet used, on its own or as an item of a batch
 * pending or approved (not superseded). A rejected one, or a draft never
 * asked for, isn't waiting. Table names as strings: approvals.ts imports
 * this module.
 */
async function waitingForApproval(
  fyo: Fyo,
  names: string[]
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!names.length) return out;
  const live = (status: unknown, consumedAt: unknown) =>
    status === 'pending' || (status === 'approved' && !consumedAt);
  // Rows written before Spike 03 have no action: they are submit approvals.
  const submitAction = (action: unknown) => !action || action === 'submit';
  for (const a of (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['referenceName', 'action', 'status', 'consumedAt'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', names],
    },
  })) as Record<string, unknown>[])
    if (submitAction(a.action) && live(a.status, a.consumedAt))
      out.add(String(a.referenceName));
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['batch', 'referenceName', 'consumedAt'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', names],
    },
  })) as Record<string, unknown>[];
  const batchIds = [...new Set(items.map((i) => String(i.batch)))];
  if (batchIds.length) {
    const batches = new Map(
      (
        (await fyo.db.getAllRaw('AgentApprovalBatch', {
          fields: ['name', 'action', 'status', 'supersededBy'],
          filters: { name: ['in', batchIds] },
        })) as Record<string, unknown>[]
      ).map((b) => [String(b.name), b])
    );
    for (const i of items) {
      const b = batches.get(String(i.batch));
      if (
        b &&
        !b.supersededBy &&
        submitAction(b.action) &&
        live(b.status, null) &&
        !i.consumedAt
      )
        out.add(String(i.referenceName));
    }
  }
  return out;
}

/**
 * Release drafts naming `restriction`, other than `self`, waiting for
 * approval.
 */
async function otherPendingReleases(
  fyo: Fyo,
  restriction: string,
  self: string,
  cache: Map<string, unknown>
): Promise<{ count: number; amount: bigint }> {
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'debit'],
    filters: { donorRestriction: restriction },
  })) as Record<string, unknown>[];
  const parents = [
    ...new Set(lines.map((l) => String(l.parent)).filter((p) => p !== self)),
  ];
  if (!parents.length) return { count: 0, amount: 0n };
  const unposted = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: { name: ['in', parents], submitted: false, cancelled: false },
    })) as Record<string, unknown>[]
  ).map((r) => String(r.name));
  // core2 r169b (verifier-2's S3 via ui r145; the lead): only the drafts
  // waiting for approval, as the card's words say.
  const drafts = await waitingForApproval(fyo, unposted);
  const counted = new Set<string>();
  let amount = 0n;
  for (const l of lines) {
    const parent = String(l.parent);
    if (!drafts.has(parent)) continue;
    const debit = toCents(l.debit);
    if (debit <= 0n) continue;
    if (!(await isReleaseAccount(fyo, String(l.account), cache as never)))
      continue;
    amount += debit;
    counted.add(parent);
  }
  return { count: counted.size, amount };
}
