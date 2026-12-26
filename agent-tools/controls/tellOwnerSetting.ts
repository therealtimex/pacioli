/**
 * Issue 308: the owner chooses which new control findings their agent tells
 * them of each working morning. Off until they choose; an act of theirs,
 * recorded. No agent tool has the field, and the model refuses any other
 * change of it (fyo/models/SystemSettings.ts).
 *
 * What is open when they start to hear of a kind is set aside, never told: a
 * first morning that lists a year is read by nobody. So it is with a wider
 * choice, for what it adds, and after a time off. Only what no agent ever told
 * them: what they heard of and has got worse still comes.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, fieldError } from '../errors';
import {
  dayOf,
  LastReport,
  lastReport,
  Notice,
  noticesOf,
  setAside,
} from '../ownerNotices';
import { recordApproverAction } from '../selfApproval';
import { AGENT_TOOL_CALL } from '../store';
import { serialized } from '../writeQueue';
import { DUPLICATE_BILL, DUPLICATE_PAYMENT } from './duplicates';
import {
  isNew,
  readFindings,
  readTellOwner,
  Tell,
  TELL_OWNER,
  TellLanguage,
  TellOwner,
  Told,
  wasTold,
} from './morning';

const KIND = 'controlFinding' as const;
export const TELL_CHOICES = ['off', 'paidTwice', 'all'] as const;
export const TELL_LANGUAGES = ['en', 'vi'] as const;

export interface TellOwnerChoice {
  what: typeof TELL_CHOICES[number];
  language?: TellLanguage;
}
export interface TellOwnerState {
  what: typeof TELL_CHOICES[number];
  language: TellLanguage | null;
  /** The file says something that isn't a choice: it counts as off. */
  unreadable: boolean;
  /** The last report an agent took; `confirmed`: it said it gave it. */
  last: LastReport | null;
  /**
   * The day an agent last looked for new findings since it was turned on;
   * null: none has, so no message can come yet. Pacioli can't see whether the
   * agent has a scheduled task, only that it asked.
   */
  lookedDay: string | null;
  /** How many were set aside, until the first confirmed message since. */
  setAside: number;
}

/** For the settings' GET, on the Control findings page. */
export async function tellOwnerSettings(
  fyo: Fyo
): Promise<{ tellOwner: TellOwnerState }> {
  const { tell, unreadable } = await readTellOwner(fyo);
  const notices: Notice[] = [...(await noticesOf(fyo, KIND)).values()];
  const isTold = notices.some(
    (n) => n.state === 'told' && isSince(n.givenAt, tell)
  );
  return {
    tellOwner: {
      what: tell?.what ?? 'off',
      language: tell?.language ?? null,
      unreadable,
      last: lastReport(fyo, notices),
      lookedDay: tell && (await lookedDay(fyo, tell)),
      setAside: isTold ? 0 : tell?.aside ?? 0,
    },
  };
}

const isSince = (at: unknown, tell: TellOwner | null) =>
  !!at && new Date(at as string) >= new Date(tell?.since ?? 0);

/** From the kept agent calls: the last that did look (not a failed check). */
async function lookedDay(fyo: Fyo, tell: TellOwner): Promise<string | null> {
  const calls = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['response', 'completedAt'],
    filters: { tool: 'take_new_findings', status: 'completed' },
    orderBy: 'completedAt',
    order: 'desc',
    limit: 20,
  })) as { response: string; completedAt: string }[];
  const look = calls.find(
    (c) =>
      isSince(c.completedAt, tell) &&
      /"status":"(report|nothing|alreadyGiven)"/.test(c.response)
  );
  return look ? dayOf(fyo, look.completedAt) : null;
}

/** What a choice adds to what the owner hears already, and is open now. */
export interface OpenBefore {
  was: Tell | null;
  found: Told[];
}

/**
 * Before the write's turn: reading a year would hold the queue for all of it.
 * What is found between this and the write is new, and told the first morning.
 */
export async function openBefore(
  fyo: Fyo,
  { what }: TellOwnerChoice
): Promise<OpenBefore> {
  const { tell } = await serialized(() => readTellOwner(fyo));
  const was = tell?.what ?? null;
  if (what === 'off' || what === was || was === 'all')
    return { was, found: [] };
  try {
    const found = await readFindings(fyo, what);
    const isAdded = ({ finding: { rule } }: Told) =>
      was === null || ![DUPLICATE_BILL, DUPLICATE_PAYMENT].includes(rule);
    return { was, found: found.filter(isAdded) };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[pacioli] tellOwner: not checked', error);
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'Pacioli couldn’t check which findings are open now, so your agent would tell you old ones as new. Nothing was changed.',
      { reason: 'findings_not_read', field: TELL_OWNER }
    );
  }
}

export interface TellOwnerChange {
  changed: boolean;
  actionId: string | null;
  /** How many open findings were set aside. */
  setAside: number;
}

/** In the settings' own turn and transaction. */
export async function setTellOwner(
  fyo: Fyo,
  choice: TellOwnerChoice,
  before: OpenBefore,
  by: { approverId: string; approverKind: 'human' | 'delegate'; reason: string }
): Promise<TellOwnerChange> {
  const { tell, unreadable } = await readTellOwner(fyo);
  if ((tell?.what ?? null) !== before.was)
    throw new AgentToolError(
      'CONFLICT',
      'This choice was changed meanwhile. Load the page again and choose. Nothing was changed.',
      { reason: 'tell_owner_changed', field: TELL_OWNER }
    );
  const next = toStore(choice, tell);
  if (
    !unreadable &&
    next?.what === tell?.what &&
    next?.language === tell?.language
  )
    return { changed: false, actionId: null, setAside: 0 };

  const { stored, ...out } = await withDbTransaction(fyo, async () => {
    const notices = await noticesOf(fyo, KIND);
    const aside = before.found.filter(
      (t) => isNew(t, notices) && !wasTold(t, notices)
    );
    await setAside(
      fyo,
      KIND,
      notices,
      aside.map((t) => t.thing)
    );
    const stored =
      next &&
      JSON.stringify({
        ...next,
        since: tell?.since ?? new Date().toISOString(),
        aside: (tell?.aside ?? 0) + aside.length,
      });
    // Past the model, which refuses every other write.
    if (stored)
      await fyo.db.update(ModelNameEnum.SystemSettings, {
        [TELL_OWNER]: stored,
      });
    else await fyo.db.delete(ModelNameEnum.SystemSettings, TELL_OWNER);
    const actionId = await recordApproverAction(fyo, {
      action: 'set_tell_owner',
      approverId: by.approverId,
      approverKind: by.approverKind,
      reason: by.reason,
      detail: {
        from: unreadable ? 'unreadable' : tell?.what ?? 'off',
        to: next?.what ?? 'off',
        language: next?.language ?? null,
        setAside: aside.length,
      },
    });
    return { stored, actionId, setAside: aside.length };
  });
  // The open settings as stored, so that saving them later changes nothing. In
  // the route's transaction still: if this fails, the choice is undone with it.
  await fyo.singles.SystemSettings?.set(TELL_OWNER, stored);
  return { changed: true, ...out };
}

function toStore(
  { what, language }: TellOwnerChoice,
  was: TellOwner | null
): TellOwner | null {
  if (what === 'off') return null;
  const its = language ?? was?.language;
  if (!its)
    throw fieldError(
      `${TELL_OWNER}.language`,
      'en or vi: the language of the messages'
    );
  return { what, language: its };
}
