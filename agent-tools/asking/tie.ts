/**
 * Issue 310: whether an answer belongs to a message. Pacioli receives nothing
 * itself: the agent says from where an answer came, and Pacioli compares that
 * with the address the owner approved. Whatever doesn't fit is kept as it
 * came and the owner looks at it; nothing is refused, so that no agent mends
 * a number or an address to get it in.
 *
 * Pure: what the books say is given.
 */
import { addressOf, sameAddress } from './address';
import type { AskMessage } from './messages';
import type { AskChannel, AskPerson } from './viewTypes';

/** Why an answer isn't tied, the first that holds. */
export type NotTied =
  /** An older file: its numbers may name other messages. */
  | 'restored'
  | 'noNumber'
  | 'noSuchMessage'
  | 'notThisPerson'
  /** Removed, or their address was changed since: nothing to compare with. */
  | 'personRemoved'
  /** Their row isn't as the owner approved it, so its address says nothing. */
  | 'notApproved'
  | 'otherAddress'
  /** It is said not to have gone out: then what was answered? */
  | 'messageFailed'
  /** The owner had matched it, and took that back. */
  | 'untied';

export interface Came {
  /** As the agent named it; null: it named none. */
  number: number | null;
  /** Whose answer the agent says it is; null: it didn't say. */
  person: string | null;
  channel: AskChannel;
  fromAddress: string;
}
export interface Known {
  /** The file may be older than what was done last. */
  behind: boolean;
  message: AskMessage | undefined;
  /** Whom that message went to, as they are now. */
  to: AskPerson | undefined;
  /** The company's, "vn". */
  country: string;
}

/** `Lan <lan@client.example>`: what stands in the brackets is the address. */
const bare = (channel: AskChannel, from: string) =>
  channel === 'email' ? /^[^<>]*<([^<>]+)>\s*$/.exec(from)?.[1] ?? from : from;

/** As Pacioli writes it, or null if it isn't one person's address. */
export function cameFrom(
  channel: AskChannel,
  from: string,
  country: string
): string | null {
  try {
    return addressOf(channel, bare(channel, from), country);
  } catch {
    return null;
  }
}

/** Their own state doesn't matter, as long as the owner signed the address. */
const UNSIGNED: AskPerson['state'][] = ['entered', 'earlierKey', 'changed'];

/** Whether it came from the address of `to` that the owner approved. */
export function isFrom(
  came: Pick<Came, 'channel' | 'fromAddress'>,
  to: AskPerson | undefined,
  country: string
): boolean {
  if (!to || UNSIGNED.includes(to.state) || came.channel !== to.channel)
    return false;
  const from = cameFrom(came.channel, came.fromAddress, country);
  return from !== null && sameAddress(from) === sameAddress(to.address);
}

/** Null: it is tied. */
export function whyNotTied(came: Came, known: Known): NotTied | null {
  const { message, to } = known;
  if (known.behind) return 'restored';
  if (came.number === null) return 'noNumber';
  if (!message) return 'noSuchMessage';
  if (came.person !== null && came.person !== message.person)
    return 'notThisPerson';
  if (!to) return 'personRemoved';
  if (UNSIGNED.includes(to.state)) return 'notApproved';
  const from = cameFrom(came.channel, came.fromAddress, known.country);
  if (
    came.channel !== message.channel ||
    from === null ||
    sameAddress(from) !== sameAddress(to.address)
  )
    return 'otherAddress';
  return message.outcome === 'failed' ? 'messageFailed' : null;
}
