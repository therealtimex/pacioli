/**
 * Task 70b (#70 part 2): whose name "Deciding as <name>" shows, and the
 * Human decision records. One function, so #95 (named approvers) can feed
 * it the sign-in's own name in one place. Today: the name given at sign-in.
 */
import { session } from './session';

export function deciderName(): string {
  return session.name;
}
