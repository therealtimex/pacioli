/** Issue 310: what the owner's page reads (GET /api/asking); types only. */
export type AskChannel = 'email' | 'zalo' | 'whatsapp' | 'telegram' | 'sms';
export type AskLanguage = 'vi' | 'en' | 'pl';

/**
 * Whether the agent may ask this person now, and if not, why.
 * - `entered`: the owner typed them in and hasn't approved them;
 * - `earlierKey`: approved under another owner's key than today's;
 * - `changed`: the row isn't as the owner approved it;
 * - `partyChanged`: that customer or supplier isn't there any more, or
 *   another one has the name now;
 * - `standsForMany`: a till's customer;
 * - `accountChanged`: the same for a bank account of the company.
 */
export type AskPersonState =
  | 'approved'
  | 'entered'
  | 'earlierKey'
  | 'changed'
  | 'partyChanged'
  | 'standsForMany'
  | 'accountChanged';

export interface AskAccount {
  account: string;
  /** The last 4 digits of its number, typed by the owner; null: not named. */
  end: string | null;
}

export interface AskPerson {
  id: string;
  person: string;
  /** Null: a person of the company itself, asked about `accounts`. */
  party: string | null;
  accounts: AskAccount[];
  channel: AskChannel;
  /** Only the owner reads it whole. */
  address: string;
  addressEnd: string;
  language: AskLanguage;
  state: AskPersonState;
  /** Entered in the place of this one, who stays until it is approved. */
  replaces: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
}

export interface AskLimitValues {
  /** Messages a day in all, and to one person. */
  perDay: number;
  perPerson: number;
  /** HH:MM, in the company's time zone. */
  from: string;
  to: string;
  /** 1 Monday to 7 Sunday. */
  weekdays: number[];
  /** YYYY-MM-DD. */
  daysOff: string[];
}

/** Why nothing is given out, the first that holds. */
export type AskingStopped =
  | 'copy'
  | 'restored'
  | 'noteUnreadable'
  /** The last message is from later than now. */
  | 'clock'
  | 'earlierKey'
  | 'changed'
  | 'switchedOff';

/** One message handed to the agent, as the owner reads it. */
export interface AskMessageView {
  number: number;
  /** By name: also somebody who was removed since. */
  person: string;
  channel: AskChannel;
  addressEnd: string;
  text: string;
  givenOutAt: string;
  /** Null: the agent hasn't said. Like `unknown`, the owner settles it. */
  outcome: 'sent' | 'failed' | 'unknown' | null;
  outcomeAt: string | null;
  /** The answer that showed it was sent. */
  settledBy: number | null;
  /** The owner wants no second message about it. */
  noReminder: boolean;
  /** Documents whose number doesn't look like one: it isn't in the text. */
  withoutNumber: string[];
}

export interface AskingView {
  /** Null: questions are on. */
  stopped: AskingStopped | null;
  limits: AskLimitValues;
  timeZone: string;
  people: AskPerson[];
  /** Newest first, and the unsettled ones however old they are. */
  messages: AskMessageView[];
  /** Newest first, and what waits for the owner however old it is. */
  answers: AskAnswerView[];
  /** The company's bank accounts, to choose from. */
  bankAccounts: string[];
}

/** An answer on the owner's page. */
export interface AskAnswerView {
  number: number;
  /** Who sent it, by name; null: from nobody's approved address. */
  person: string | null;
  /** Tied: whom its message went to, by name. */
  to: string | null;
  /** The owner matched it; its address isn't approved for `to`. */
  fromOther: boolean;
  /** It is approved for `to`, but the message went to another one. */
  newAddress: boolean;
  /** Not tied: the messages that went to the address it came from. */
  fits: number[];
  /** An approval's page showed it: its text stays. */
  shown: boolean;
  /** Its number; while it isn't tied, as the agent named it. */
  message: number | null;
  channel: AskChannel;
  text: string;
  day: string;
  recordedAt: string;
  /** Whole while nobody has looked, then its end. */
  from: string;
  state: 'tied' | 'unmatched' | 'putAside';
  why: string | null;
  removed: boolean;
  onlyOwner: boolean;
  read: boolean;
  files: { fileName: string; mediaType: string; sha256: string }[];
  /** What it stands beside; of these, posted before it came. */
  documents: { schemaName: string; name: string }[];
  afterPosting: boolean;
  /** Of these: it was here before, and matched only after the posting. */
  matchedLate: boolean;
  /** A link or an account number may be in it. */
  careful: boolean;
  changedInFile: boolean;
}

/** The owner's acts on an answer; removing its text has a route of its own. */
export type AnswerAct =
  | 'tie'
  | 'untie'
  | 'putAside'
  | 'onlyMe'
  | 'everyone'
  | 'read';

/** What a message to this person can name: the approval step shows it. */
export type AskedField =
  | 'personName'
  | 'companyName'
  | 'documentKind'
  | 'theirNumber'
  | 'ownNumber'
  | 'documentDate'
  | 'amount'
  | 'lineDate'
  | 'lineAmount'
  | 'direction'
  | 'accountEnd'
  | 'readyQuestion'
  | 'sentence'
  /** In a reminder. */
  | 'askedOn'
  | 'messageNumber';

/** A person entered, before the owner approves them. */
export interface EnteredPerson {
  entered: AskPerson;
  /** Names exactly what is shown here; approving sends it back. */
  mark: string;
  /** A made-up message with everything that can be in one. */
  example: string;
  fields: AskedField[];
  /** All that somebody at a customer or supplier can be asked; else empty. */
  ready: string[];
}
