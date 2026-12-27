/**
 * Issue 250: the assets that a month's depreciation draft leaves out though
 * they need depreciation in it. Until now only the agent's answer named them.
 * By drafting's own rule (depreciationDue), so an asset that is fully
 * depreciated, disposed of, not in use yet, or booked elsewhere for the month
 * isn't named. Pacioli can't tell when an asset is left out on purpose.
 *
 * Only for a draft shaped as create_draft_depreciation makes it. Read live
 * beside the draft and its approval, for display only: not in what is
 * signed, never a refusal. When the books can't be read, it says nothing:
 * the fixed asset warnings beside it read the same and say so.
 */
import type { Fyo } from 'fyo';
import {
  DepreciationDue,
  FixedAssetRow,
  depreciationDue,
} from 'models/fixedAssets/fixedAssets';
import {
  FiscalYear,
  fiscalYearOf,
  nextFiscalYearStartOn,
} from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import {
  WarningScope,
  monthlyDraftOf,
  warningScope,
} from './fixedAssetDraftWarnings';
import { moneyToString } from './money';
import type { DepreciationLeftOutView } from './viewTypes';

type Left = DepreciationLeftOutView['assets'][number];
const LISTED = 100;

const NOTES: Record<Left['kind'], (month: string) => string> = {
  missing: (month) =>
    `If the Human says it isn't on purpose, draft ${month} again (create_draft_depreciation): it drafts only what is missing, and this draft can stay.`,
  soldLater: (month) =>
    `While an asset with a later posted disposal misses it, ${month} can't be drafted again for any asset: an accountant cancels that disposal, the month is drafted again, approved and posted, and then the disposal is entered again.`,
  disposalDrafted: (month) =>
    `If a drafted disposal isn't going ahead, discard it and draft ${month} again.`,
  draftedLater: (month) =>
    `A later draft has the depreciation for ${month} of assets with kind draftedLater. To have it in ${month}, discard that draft, draft ${month} again, and then what you discarded.`,
  heldLater: (month) =>
    `If what the entries dated later hold belongs in ${month}, the accountant corrects them.`,
};

function leftOut(
  asset: FixedAssetRow,
  d: DepreciationDue,
  together: Set<string>,
  nextYear: FiscalYear
): Left | null {
  const base = { asset: asset.name, name: asset.assetName };
  if (d.skip) {
    if (d.skip.reason !== 'disposalDrafted') return null;
    const { disposal } = d.skip;
    // Decided together with this draft, it brings the depreciation itself.
    if (together.has(disposal.entry)) return null;
    return { ...base, kind: 'disposalDrafted', amount: null, disposal };
  }
  if (!d.due.isPositive()) return null;
  if (!d.missing.isPositive())
    return {
      ...base,
      // A draft can be discarded; what is posted needs an accountant.
      kind: d.later.some((e) => e.submitted) ? 'heldLater' : 'draftedLater',
      amount: moneyToString(d.due),
      ...(d.later.length &&
      d.later.every((e) => e.date >= nextYear.start && e.date <= nextYear.end)
        ? { nextYear: true }
        : {}),
      entries: d.later.map((e) => e.entry).slice(0, 5),
    };
  const amount = moneyToString(d.missing);
  return d.laterPostedDisposal
    ? { ...base, kind: 'soldLater', amount, disposal: d.laterPostedDisposal }
    : { ...base, kind: 'missing', amount };
}

async function viewOf(
  fyo: Fyo,
  name: string,
  scope: WarningScope,
  together: Set<string>
): Promise<DepreciationLeftOutView | null> {
  const draft = await monthlyDraftOf(fyo, name, scope);
  if (!draft) return null;
  const nextYear = await fiscalYearOf(
    fyo,
    await nextFiscalYearStartOn(fyo, draft.date)
  );
  const found: Left[] = [];
  for (const asset of scope.assets.values()) {
    if (draft.assets.has(asset.name)) continue;
    const d = await depreciationDue(fyo, asset, draft.date, scope.book);
    const left = leftOut(asset, d, together, nextYear);
    if (left) found.push(left);
  }
  if (!found.length) return null;
  const month = draft.date.slice(0, 7);
  const kinds = [...new Set(found.map((a) => a.kind))];
  return {
    month,
    date: draft.date,
    assets: found.slice(0, LISTED),
    count: found.length,
    note: [
      `This draft leaves out ${found.length} asset${
        found.length === 1 ? '' : 's'
      } (\`assets\`). Tell the Human before they decide.`,
      ...kinds.map((k) => NOTES[k](month)),
      ...(found.some((a) => a.nextYear)
        ? [
            `Where \`nextYear\` is true, those entries are in the next fiscal year: the cost of the year with ${month} is too low by the amount, and the next year's too high.`,
          ]
        : []),
    ].join(' '),
  };
}

interface Asked {
  schemaName: string;
  name: string;
  action?: string;
  status?: string;
}

async function depreciationsLeftOut(fyo: Fyo, asked: Asked[]) {
  const names = asked
    .filter(
      ({ schemaName, action, status }) =>
        schemaName === ModelNameEnum.JournalEntry &&
        (!action || action === 'submit') &&
        status !== 'rejected' &&
        status !== 'superseded'
    )
    .map((d) => d.name);
  if (!names.length) return [];
  const drafts = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      name: ['in', names],
      entryType: 'Depreciation Entry',
      submitted: false,
      cancelled: false,
    },
  })) as { name: string }[];
  if (!drafts.length) return [];
  const found = [];
  try {
    const scope = await warningScope(fyo);
    const together = new Set(names);
    for (const { name } of drafts) {
      const depreciationLeftOut = await viewOf(fyo, name, scope, together);
      if (depreciationLeftOut)
        found.push({
          schemaName: ModelNameEnum.JournalEntry as string,
          name,
          depreciationLeftOut,
        });
    }
  } catch {
    return [];
  }
  return found.sort((a, b) =>
    a.depreciationLeftOut.date.localeCompare(b.depreciationLeftOut.date)
  );
}

/** Beside one draft or its approval. */
export async function withDepreciationLeftOut(
  fyo: Fyo,
  doc: Asked
): Promise<{ depreciationLeftOut?: DepreciationLeftOutView }> {
  const [found] = await depreciationsLeftOut(fyo, [doc]);
  return found ? { depreciationLeftOut: found.depreciationLeftOut } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchDepreciationsLeftOut(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
) {
  if (status !== 'pending') return {};
  const found = await depreciationsLeftOut(
    fyo,
    items.map(({ schemaName, name }) => ({ schemaName, name }))
  );
  return found.length ? { depreciationsLeftOut: found } : {};
}
