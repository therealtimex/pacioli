/**
 * Task co1 (issue 265), for get_period_close_check: the approved income
 * distributions dated in the period that posting would refuse now
 * (DISTRIBUTION_STALE). Each is a draft with an open approval, so it keeps
 * the period not ready, and an approved draft can only be discarded once a
 * submit under its approval was refused (lapse.ts). Named with the reason,
 * so the owner knows why it stays and what ends it.
 *
 * Only those posting would refuse: one that is still right isn't listed,
 * because trying to post it would post it. Read only; `ready` is the
 * check's own.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { distributionStaleView, DistributionStaleView } from './approvals';

export interface ApprovedDistribution {
  /** The approval or batch it was approved in. */
  approvalId: string;
  name: string;
  date: string;
}

export interface DistributionNotPosting extends ApprovedDistribution {
  stale: DistributionStaleView;
}

export async function distributionsNotPosting(
  fyo: Fyo,
  approved: ApprovedDistribution[]
): Promise<DistributionNotPosting[]> {
  if (!approved.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      name: ['in', approved.map((a) => a.name)],
      referenceNumber: ['like', 'Income distribution %'],
    } as never,
  })) as { name: string }[];
  const distributions = new Set(rows.map((r) => String(r.name)));
  const out: DistributionNotPosting[] = [];
  for (const a of approved) {
    if (!distributions.has(a.name)) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, a.name);
    const stale = await distributionStaleView(fyo, doc);
    if (stale) out.push({ ...a, stale });
  }
  return out;
}
