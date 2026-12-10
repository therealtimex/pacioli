/**
 * ui r153 (issue 70, Product/UX's older S3): a decision refused because the
 * request was already decided, on another screen or by someone else. The
 * server (agent r197) says so with 409 CONFLICT and `details.reason`
 * ALREADY_DECIDED: the decision, who decided (`decidedBy.name`), when
 * (`decidedAt`, and `decidedOn`: its wall clock in the company's zone,
 * with `timeZone`), and `sameSignIn`. The page says it in words: no code,
 * no ISO instant, and no "ask the agent" when the decision was this
 * sign-in's own.
 */
import { ApiError } from './api';
import { zonedParts, zoneLabel } from './zone';

export interface AlreadyDecided {
  decision: 'approved' | 'rejected';
  name: string;
  /** YYYY-MM-DD and HH:mm in `zone`. */
  date: string;
  time: string;
  zone: string;
  sameSignIn: boolean;
}

type Translate = (key: string, vars?: Record<string, string>) => string;

const WALL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;

/** The refusal's details, or null when it isn't ALREADY_DECIDED. */
export function alreadyDecidedOf(
  err: unknown,
  companyZone: string
): AlreadyDecided | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  if (d.reason !== 'ALREADY_DECIDED') return null;
  const decision =
    d.decision === 'approved' || d.decision === 'rejected'
      ? d.decision
      : d.status === 'approved' || d.status === 'rejected'
      ? d.status
      : null;
  if (!decision) return null;
  const by = (d.decidedBy ?? {}) as Record<string, unknown>;
  const zone =
    typeof d.timeZone === 'string' && d.timeZone ? d.timeZone : companyZone;
  // The company's wall clock as the server gives it; else the instant,
  // read in that zone.
  let wall = typeof d.decidedOn === 'string' ? WALL.exec(d.decidedOn) : null;
  if (!wall && typeof d.decidedAt === 'string') {
    const p = zonedParts(d.decidedAt, zone);
    if (p) wall = WALL.exec(`${p.date}T${p.time}`);
  }
  return {
    decision,
    name: typeof by.name === 'string' && by.name ? by.name : '',
    date: wall?.[1] ?? '',
    time: wall?.[2] ?? '',
    zone,
    sameSignIn: d.sameSignIn === true,
  };
}

/**
 * In words: "Already approved by Lan at 07:31 (Ho Chi Minh), on another
 * screen. Decisions are final." ("by you" for this sign-in's own). The
 * date too when it isn't today; the agent's part only when someone else
 * decided.
 */
export function alreadyDecidedWords(
  a: AlreadyDecided,
  t: Translate,
  lang: string,
  today: string
): string {
  const on = a.date && a.date !== today ? 'On' : '';
  // ui r154 (Product/UX r153 S4-1): the same sign-in's own decision is
  // "by you", as the status line after says "You approved …".
  const you = a.sameSignIn ? 'You' : '';
  const line = t(`decide.already.${a.decision}${on}${you}`, {
    name: a.name,
    date: a.date,
    // ui r154 (Product/UX r153 S4-3): the time and zone as `when` writes
    // them on the status line (vi "07:31 (giờ Việt Nam)").
    when: t('time.zoned', { time: a.time, zone: zoneLabel(a.zone, lang) }),
  });
  return a.sameSignIn ? line : `${line} ${t('decide.already.askAgent')}`;
}
