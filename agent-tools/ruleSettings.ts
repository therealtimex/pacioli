/**
 * Issue 359, part 5: the approval rules for the owner's own page: what is in
 * force, who can be named, and what saving other rules would do.
 *
 * `previewRules` saves them for real, looks at the company under them, and
 * undoes it all: so the owner reads what saving does, not what a second piece
 * of code thinks it does.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { lapseOf } from './approvalEvents';
import { OWNER } from './approvalRuleShape';
import {
  approvalRules,
  approvedWithoutRules,
  mayBeNamed,
  namedPeople,
  ownerCanSign,
  passkeyMode,
  rulesHistory,
  rulesToConfirm,
  saveApprovalRules,
  wentOnWithOlderFile,
} from './approvalRules';
import type { PreviewPass } from './approvalRules';
import type { ApprovalRecord } from './approvals';
import {
  actionMismatch,
  AGENT_APPROVAL,
  POSTABLE_SCHEMAS,
  rowToApproval,
} from './approvals';
import type { BatchItem, BatchRecord } from './batches';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  getBatchItems,
  rowToBatch,
  rowToItem,
} from './batches';
import { openApprovalsOf } from './openApprovals';
import type { PostingLine } from './postingPreview';
import type { Judged } from './ruleCounted';
import { covers, INVOICES, movesMoney } from './ruleCounted';
import type { Decided, RulesInForce } from './ruleJudgement';
import {
  judge,
  refusalUnder,
  rulesInForce,
  whoCanApproveAll,
} from './ruleJudgement';
import { bankAccounts, NEWLY_COVERED_WORDS } from './ruleMoney';
import { moneyMark, rulesNameOf } from './ruleMoneyOnce';
import type {
  ApprovalRule,
  NewlyCovered,
  RuleAction,
  RulesPageView,
  RulesPreview,
  StoppedRequest,
} from './ruleViewTypes';
import { ownerApproverName } from './selfApproval';

const LOOK_BACK_DAYS = 30;
/** So that looking never keeps the server from anybody else for long. */
export const LOOK_BACK_AT_MOST = 2000;
const SHOWN = 20;
const DAY = 86_400_000;
type Raw = Record<string, unknown>;

export async function rulesPage(fyo: Fyo): Promise<RulesPageView> {
  const state = await approvalRules(fyo);
  const none = state.state === 'none';
  return {
    state: state.state,
    inForce:
      state.state === 'inForce'
        ? {
            version: state.version,
            hash: state.hash,
            rules: state.rules,
            setBy: state.setBy,
            setAt: state.setAt,
            cause: state.cause,
            confirmedHere: state.confirmedHere,
            people: await namedPeople(fyo, state.people),
          }
        : null,
    toConfirm: await toConfirm(fyo),
    mayBeNamed: await mayBeNamed(fyo),
    ownerName: await ownerApproverName(fyo),
    history: none ? [] : await rulesHistory(fyo),
    withoutRules: none
      ? { decisions: [], more: 0 }
      : await approvedWithoutRules(fyo),
    currency: String(fyo.singles.SystemSettings?.currency ?? ''),
    hasTill: await hasTill(fyo),
    noChange: await noChange(fyo),
    ...(state.state === 'inForce'
      ? {
          newlyCovered: await newlyCoveredOf(fyo),
          moneyAccounts: [...(await bankAccounts(fyo))].sort(),
        }
      : {}),
  };
}

/**
 * Issue 375: told once, until the owner saves the rules again: what the
 * rules on payments count since this version, and what was approved before
 * that now needs somebody else.
 */
export async function newlyCoveredOf(fyo: Fyo): Promise<NewlyCovered | null> {
  const mark = await moneyMark(fyo);
  if (!mark?.rules) return null;
  const inForce = await rulesInForce(fyo);
  if (!inForce || rulesNameOf(inForce.rules) !== mark.rules) return null;
  const waiting: StoppedRequest[] = [];
  for (const { request, decision, documents } of await openRequests(fyo)) {
    if (!decision) continue;
    for (const d of documents)
      if (await refusalUnder(fyo, inForce, [d], decision)) {
        waiting.push({ ...request, schemaName: d.schemaName, name: d.name });
        break;
      }
  }
  return {
    since: mark.since,
    words: NEWLY_COVERED_WORDS,
    waiting: few(waiting),
  };
}

async function noChange(fyo: Fyo): Promise<RulesPageView['noChange']> {
  if (!(await passkeyMode(fyo)) || (await ownerCanSign(fyo))) return null;
  return (await wentOnWithOlderFile(fyo)) ? 'older_file' : 'no_passkey';
}

async function toConfirm(fyo: Fyo): Promise<RulesPageView['toConfirm']> {
  const shown = await rulesToConfirm(fyo);
  if (!shown) return null;
  const { revokedBefore, ...view } = shown;
  let lapses = 0;
  for (const { id } of [
    ...view.endsSignIns,
    ...view.endsAgain,
    ...revokedBefore,
  ])
    lapses += (await openApprovalsOf(fyo, id)).length;
  return { ...view, lapses };
}

const hasTill = async (fyo: Fyo) =>
  (await fyo.db.count(ModelNameEnum.TillSession)) > 0 ||
  (await fyo.db.count(ModelNameEnum.POSProfile)) > 0;

class Undo extends Error {
  constructor(readonly found: unknown) {
    super('undo');
  }
}

/** What saving `rules` would do. Refused as saving them would be. */
export async function previewRules(
  fyo: Fyo,
  act: Pick<Parameters<typeof saveApprovalRules>[1], 'rules' | 'from'>
): Promise<RulesPreview> {
  const before = await rulesInForce(fyo);
  // Without a passkey, as nothing of it is kept.
  const pass: PreviewPass = { version: null };
  try {
    await withDbTransaction(fyo, async () => {
      const { changed } = await saveApprovalRules(
        fyo,
        {
          ...act,
          approverId: OWNER,
          approverKind: 'human',
          credential: OWNER,
          reason: 'preview',
        },
        pass
      );
      const after = await rulesInForce(fyo, pass);
      throw new Undo(after ? await outlook(fyo, before, after, changed) : null);
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
    // No rules before and none now.
    return (error.found as RulesPreview | null) ?? NOTHING;
  }
  throw new Error('unreachable');
}

const NOTHING: RulesPreview = {
  rules: [],
  changed: false,
  wouldBlock: { requests: [], more: 0 },
  forNobody: { requests: [], more: 0 },
  nobodyInAll: [],
  tillNobodyInAll: null,
  lookBack: {
    days: LOOK_BACK_DAYS,
    looked: 0,
    cut: false,
    documents: 0,
    byRule: [],
  },
};

async function outlook(
  fyo: Fyo,
  before: RulesInForce | null,
  after: RulesInForce,
  changed: boolean
): Promise<RulesPreview> {
  const { rules } = after.rules;
  const wouldBlock: StoppedRequest[] = [];
  const forNobody: StoppedRequest[] = [];
  for (const { request, decision, documents } of await openRequests(fyo)) {
    if (!decision) {
      const nobody = async (r: RulesInForce) =>
        !whoCanApproveAll(await judge(fyo, r, documents)).length;
      if ((await nobody(after)) && !(before && (await nobody(before))))
        forNobody.push(request);
      continue;
    }
    // Only what these rules stop, not what couldn't post before either.
    if (before && (await refusalUnder(fyo, before, documents, decision)))
      continue;
    for (const d of documents)
      if (await refusalUnder(fyo, after, [d], decision)) {
        const { schemaName, name } = d;
        wouldBlock.push({ ...request, schemaName, name });
        break;
      }
  }
  return {
    rules,
    changed,
    wouldBlock: few(wouldBlock),
    forNobody: few(forNobody),
    nobodyInAll: nobodyInAll(rules),
    tillNobodyInAll: (await hasTill(fyo)) ? tillNobodyInAll(rules) : null,
    lookBack: await lookBack(fyo, after),
  };
}

const few = (requests: StoppedRequest[]) => ({
  requests: requests.slice(0, SHOWN),
  more: Math.max(0, requests.length - SHOWN),
});

/* ------------------------------------------------------------------ */
/* Requests that are open                                              */
/* ------------------------------------------------------------------ */

/** Can't be counted, so above every limit, as `together` counts it. */
const UNKNOWN = [{ debit: '?' }] as unknown as PostingLine[];

const judgedApproval = (a: ApprovalRecord): Judged => ({
  schemaName: a.schemaName,
  name: a.name,
  action: a.action,
  content: a.snapshot,
  posting: () => a.posting ?? UNKNOWN,
  asked: { at: a.requestedAt ?? '', id: a.id },
});
const judgedItem = (i: BatchItem): Judged => ({
  schemaName: i.schemaName,
  name: i.name,
  action: 'submit',
  content: i.snapshot,
  posting: () => i.posting ?? UNKNOWN,
  asked: { at: i.requestedAt ?? '', id: i.id },
});

interface OpenRequest {
  request: StoppedRequest;
  /** Null while it waits. */
  decision: Decided | null;
  documents: Judged[];
}

/** Waiting, or approved and not posted, and still able to. */
async function openRequests(fyo: Fyo): Promise<OpenRequest[]> {
  const out: OpenRequest[] = [];
  const add = async (
    kind: StoppedRequest['kind'],
    r: ApprovalRecord | BatchRecord,
    documents: Judged[]
  ) => {
    if (!documents.length || (await lapseOf(fyo, r.id))) return;
    const [{ schemaName, name, action }] = documents;
    if (!(await fyo.db.exists(schemaName, name))) return;
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    if (actionMismatch(doc, action)) return;
    out.push({
      request: { kind, id: r.id, schemaName, name },
      decision: r.status === 'approved' ? r : null,
      documents,
    });
  };
  const open = { status: ['in', ['pending', 'approved']] as never };
  for (const r of (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['*'],
    filters: { ...open, consumedAt: null },
  })) as Raw[]) {
    const a = rowToApproval(r);
    await add('approval', a, [judgedApproval(a)]);
  }
  for (const r of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['*'],
    filters: { ...open, supersededBy: null },
  })) as Raw[]) {
    const items = await getBatchItems(fyo, String(r.name));
    await add(
      'batch',
      rowToBatch(r),
      items.filter((i) => !i.consumedAt).map(judgedItem)
    );
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Rules that nobody can meet together                                 */
/* ------------------------------------------------------------------ */

export interface Kind {
  schemaName: string;
  action: RuleAction;
  /** Of a payment. */
  type?: string;
}
export const KINDS: Kind[] = [
  ...POSTABLE_SCHEMAS.flatMap((schemaName) =>
    (['submit', 'cancel'] as const).flatMap((action): Kind[] =>
      schemaName === 'Payment'
        ? ['pay', 'receive'].map((type) => ({ schemaName, action, type }))
        : // Issue 375: an invoice, and its notes, which their own kind covers.
        INVOICES.includes(schemaName) && action === 'submit'
        ? [
            { schemaName, action },
            { schemaName, action, type: 'return' },
          ]
        : [{ schemaName, action }]
    )
  ),
  { schemaName: ModelNameEnum.PurchaseOrder, action: 'confirm' },
];
/**
 * Issue 375: a journal entry may move money either way, even both in one
 * entry; a payment goes by its type, as before.
 */
const MAY_MOVE = { out: null, in: null };
const mayMove = (k: Kind) =>
  movesMoney(k) && k.schemaName === ModelNameEnum.JournalEntry
    ? MAY_MOVE
    : null;
const covering = (rules: ApprovalRule[], k: Kind) =>
  rules.filter((r) => r.kinds.some((x) => covers(x, k, k.type, mayMove(k))));
const nobodyIn = (rules: ApprovalRule[]) =>
  rules.length > 1 &&
  !rules[0].approvers.some((a) => rules.every((r) => r.approvers.includes(a)));

/** A document above every amount meets all the rules of its kind at once. */
function nobodyInAll(rules: ApprovalRule[]): RulesPreview['nobodyInAll'] {
  const out = new Map<string, RulesPreview['nobodyInAll'][number]>();
  for (const k of KINDS) {
    const all = covering(rules, k);
    if (!nobodyIn(all)) continue;
    const { schemaName, action } = k;
    out.set(JSON.stringify([schemaName, action]), {
      schemaName,
      action,
      rules: all.map((r) => r.id),
    });
  }
  return [...out.values()];
}

/** One decision posts a whole till session, whatever is in it. */
function tillNobodyInAll(rules: ApprovalRule[]): string[] | null {
  const inSession: string[] = [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.Payment,
    ModelNameEnum.Shipment,
    ModelNameEnum.JournalEntry,
  ];
  const all = rules.filter((r) =>
    KINDS.some(
      (k) =>
        k.action === 'submit' &&
        inSession.includes(k.schemaName) &&
        covering([r], k).length
    )
  );
  return nobodyIn(all) ? all.map((r) => r.id) : null;
}

/* ------------------------------------------------------------------ */
/* Looking back                                                        */
/* ------------------------------------------------------------------ */

/** What was asked for in the last days, had these rules applied then. */
async function lookBack(
  fyo: Fyo,
  inForce: RulesInForce
): Promise<RulesPreview['lookBack']> {
  const since = new Date(Date.now() - LOOK_BACK_DAYS * DAY).toISOString();
  const latest = {
    fields: ['*'],
    filters: { created: ['>=', since] as never },
    orderBy: 'created',
    order: 'desc' as const,
    limit: LOOK_BACK_AT_MOST + 1,
  };
  const replaced = new Set(
    (
      (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
        fields: ['name', 'status', 'supersededBy'],
        filters: latest.filters,
      })) as Raw[]
    )
      .filter((b) => b.supersededBy || b.status === 'rejected')
      .map((b) => String(b.name))
  );
  const approvals = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    ...latest,
    filters: {
      ...latest.filters,
      status: ['in', ['pending', 'approved']] as never,
    },
  })) as Raw[];
  const items = (await fyo.db.getAllRaw(
    AGENT_APPROVAL_BATCH_ITEM,
    latest
  )) as Raw[];
  const asked = [
    ...approvals.map(rowToApproval).map(judgedApproval),
    ...items
      .map(rowToItem)
      .filter((i) => !replaced.has(i.batch))
      .map(judgedItem),
  ].sort((a, b) => (a.asked!.at < b.asked!.at ? 1 : -1));
  // Each document once, as it was asked for last.
  const documents = [
    ...new Map(
      [...asked]
        .reverse()
        .map((d) => [JSON.stringify([d.schemaName, d.name, d.action]), d])
    ).values(),
  ];
  const looked = documents.slice(-LOOK_BACK_AT_MOST);
  const js = await judge(fyo, inForce, looked);
  return {
    days: LOOK_BACK_DAYS,
    looked: looked.length,
    // Also when a read stopped at its limit and some of it wasn't counted.
    cut: [approvals, items, documents].some(
      (x) => x.length > LOOK_BACK_AT_MOST
    ),
    documents: js.filter((j) => j.applies.length).length,
    byRule: inForce.rules.rules.map(({ id: rule }) => {
      const applied = js.flatMap((j) =>
        j.applies.filter((a) => a.rule === rule)
      );
      return {
        rule,
        documents: applied.length,
        onlyTogether: applied.filter((a) => a.together).length,
      };
    }),
  };
}
