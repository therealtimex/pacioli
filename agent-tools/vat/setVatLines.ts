/**
 * The owner states [37] and [38] of a VAT return that isn't filed yet (issue
 * 455): POST /api/approvals/settings `vatLines`, an approver action
 * `set_vat_lines`. The owner's only, as a Human; no agent tool does it, and a
 * link that fills in the fields saves nothing. It posts nothing and changes no
 * document.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { requireApproverToken } from '../approvals';
import { parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { nextActionId, recordApproverAction } from '../selfApproval';
import { s } from '../spec';
import { AgentCallStore } from '../store';
import { vatPeriod } from '../tools/taxPeriod';
import {
  filedIn,
  getVatReturnTool,
  oneReading,
  withoutStated,
} from '../tools/vatReturn';
import type { NamedFor, NamedLine } from './namedLines';
import { SET_VAT_LINES, StatedDetail, statedLines } from './statedLines';

const KEY = 'vatLines';
const NOTHING = 'Nothing was saved.';
const LINES = ['37', '38'] as const;

const figure = () =>
  s.optional(
    s.nullable(
      s.string({
        max: 20,
        description: 'The whole line in đồng; 0 is an answer, null is none.',
      })
    )
  );
export const vatLinesInput = s.object({
  period: s.string({
    min: 7,
    max: 7,
    description: 'The return: YYYY-MM or YYYY-Qn.',
  }),
  lines: s.object({ '37': figure(), '38': figure() }),
  /** The reason is the page's: each line is exactly what Pacioli names. */
  asNamed: s.optional(
    s.boolean('The reason is the page’s: each line is exactly what is named.')
  ),
});
export interface VatLinesInput {
  period: string;
  lines: Partial<Record<NamedLine, string | null>>;
  asNamed?: boolean;
}

const refuse = (field: string, why: string) =>
  fieldError(`${KEY}.${field}`, `${why} ${NOTHING}`);

function wholeOf(line: NamedLine, given?: string | null): string | null {
  if (given === undefined || given === null) return null;
  const text = given.trim();
  if (!/^\d{1,15}$/.test(text))
    throw refuse(`lines.${line}`, `Give [${line}] in whole đồng, 0 or more.`);
  return String(BigInt(text));
}

const sumOf = (named: NamedFor | undefined): Units =>
  (named?.amounts ?? []).reduce(
    (n, x) => n + (parseUnits(x.amount) ?? ZERO),
    ZERO
  );

/** What Pacioli names for the lines of a return, as if nothing were stated. */
export async function namedNow(fyo: Fyo, period: string): Promise<NamedFor[]> {
  const ctx = { fyo, store: new AgentCallStore(fyo) };
  const { namedFor } = (await getVatReturnTool.run(withoutStated(ctx), {
    period,
  })) as { namedFor?: NamedFor[] };
  return namedFor ?? [];
}

export async function setVatLines(
  fyo: Fyo,
  input: VatLinesInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  /** Asked again where it is written: a sign-in can have ended by then. */
  stillOwner: () => void = () => undefined
) {
  if (who.approverKind !== 'human')
    throw new AgentToolError(
      'OWNER_ONLY',
      `${KEY}: only the owner states [37] and [38], with the owner's approver key as a Human; a Delegate can't. ${NOTHING}`,
      { field: 'approverKind' }
    );
  return withDbTransaction(fyo, async () => {
    stillOwner();
    const { period } = input;
    const lines = {
      '37': wholeOf('37', input.lines['37']),
      '38': wholeOf('38', input.lines['38']),
    };
    if ((await companyToday(fyo)) <= vatPeriod(period).toDate)
      throw refuse('period', `${period} isn't over yet.`);
    const ctx = oneReading({ fyo, store: new AgentCallStore(fyo) });
    if ((await filedIn(ctx)).all.some((x) => x.period === period))
      throw refuse(
        'period',
        `The return for ${period} is recorded as filed: its figures count.`
      );
    const before = (await statedLines(fyo)).get(period);
    const isNone = LINES.every((l) => lines[l] === null);
    if (isNone && !before)
      throw refuse('lines', 'Give a figure for [37] or [38].');
    const namedThen = isNone ? [] : await namedNow(fyo, period);
    for (const l of LINES) {
      if (lines[l] === null) continue;
      const named = namedThen.find((x) => x.line === l);
      const isAsNamed =
        !!named && !named.undecided && parseUnits(lines[l]) === sumOf(named);
      if (input.asNamed && !isAsNamed)
        throw refuse(
          'asNamed',
          `[${l}] isn't exactly what Pacioli names now: say why, or open the page again.`
        );
    }
    const stated: StatedDetail = { period, lines, namedThen };
    const isSame =
      !!before &&
      !before.unchecked &&
      LINES.every((l) => before.lines[l] === lines[l]) &&
      before.reason === who.reason &&
      JSON.stringify(before.namedThen) === JSON.stringify(namedThen);
    if (isSame) return { period, changed: false, actionId: before.actionId };
    const actionId = await recordApproverAction(
      fyo,
      { action: SET_VAT_LINES, ...who, detail: { stated } },
      {
        id: await nextActionId(fyo),
        token: requireApproverToken(fyo),
        rulesVersion: null,
        rulesHash: null,
      }
    );
    return { period, changed: true, actionId };
  });
}
