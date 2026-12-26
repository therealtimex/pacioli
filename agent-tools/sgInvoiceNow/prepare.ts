/**
 * #120 InvoiceNow 3b-6 (3b plan §2.3 to §2.5 and §4): preparing InvoiceNow
 * files. Each posted SGD sales invoice or credit note chosen is bound to
 * the approval it was posted under, mapped to its UBL file, tied to the GST
 * F5, and stored as a new InvoiceNowFile version with the document's
 * preparation marker, in one transaction per document (the lead's L13).
 * Pacioli sends nothing: no Access Point, no IRAS, no network (the Human's
 * decision A).
 *
 * Step 0, for the whole call (refused with AgentToolError
 * BUSINESS_RULE_VIOLATION or VALIDATION_ERROR, nothing read further):
 * - a company outside Singapore (INVOICENOW_NOT_SINGAPORE), one with no GST
 *   registration number (INVOICENOW_NO_GST_NUMBER), bad input;
 * - the brief's refinement of the plan: a lack of the company itself (the
 *   shared check's company lacks the file pins: its GST registration
 *   number, UEN and Peppol ID, and a stored Peppol ID not in IMDA's form,
 *   PEPPOL_ID_SHAPE, the lead's S3 from inf0) refuses the call once,
 *   INVOICENOW_COMPANY_LACKS, instead of every document with the same lack.
 *   Today's company address isn't one: a file reads only the address each
 *   document was posted with, and the strict check names a document posted
 *   without it.
 * - #120 L23, InvoiceNow's date floor (readiness.ts INVOICENOW_FROM, 1 Nov
 *   2025): a period ending before it is refused as the readiness check
 *   refuses it (INVOICENOW_PERIOD_BEFORE_START); a period starting before
 *   it selects from the floor, and the manifest says so (`readFrom`,
 *   `readFromText`).
 *
 * Each document, in turn, in the company's write queue (the tool runs
 * there, as every write tool does: invoke.ts serialized):
 * 1. Its stored row: one dated before InvoiceNow's floor is refused first,
 *    whatever its state, INVOICENOW_DATED_BEFORE_START (L23): it is never
 *    loaded, so none of the loader's words (those naming the owner's page
 *    to confirm an older UEN among them) is given for it. A draft, a
 *    cancelled or a missing document is refused in the binding's words
 *    (INVOICENOW_NOT_POSTED, INVOICENOW_CANCELLED, INVOICENOW_NOT_FOUND).
 * 2. Built in memory, read-only: the shared loader in strict mode
 *    (document.ts: its refusals, each in its own words: a purchase, another
 *    currency, a till sale (L14), loyalty, the old discount, customer
 *    accounting (L16), a rate mismatch, out of scope, uncoded, lacks), the
 *    binding (binding.ts), the pinned live inputs (L8), the mapper
 *    (mapper.ts), the bytes' own check against the F5 parts
 *    (INVOICENOW_F5_MISMATCH), the latest stored version, and the
 *    fingerprint (preparationFingerprintOf). A credit note leaving its
 *    original's SRCA-S value at S$10,000 or less gets print's warning as
 *    a note, CUSTOMER_ACCOUNTING_BELOW_THRESHOLD (#120 ca-threshold:
 *    sgCustomerAccountingBelowThreshold, worked out here, after the
 *    mapping; never in the bytes).
 * 3. The same bytes as the latest version: reported `unchanged`; no
 *    transaction is opened, nothing is written.
 * 4. to 8. One withDbTransaction: re-read and re-verify (a fresh
 *    fingerprint, invoiceNowFingerprintMoves, and the latest version
 *    again; a move refuses INVOICENOW_CHANGED_DURING_PREPARATION, naming
 *    it), insertInvoiceNowFile at the latest version plus one, then
 *    markInvoiceNowPrepared, then commit. Another preparation's version
 *    (INVOICENOW_FILE_VERSION_TAKEN, INVOICENOW_FILE_UNCHANGED, or the
 *    table's UNIQUE constraint) is INVOICENOW_CHANGED_DURING_PREPARATION
 *    too, never a raw SQLite error (the lead's S4). Any refusal rolls the
 *    whole document back: no row, no marker.
 * 9. After commit, the cached document is reloaded so later reads see the
 *    marker, as the legacy route does (invoiceNowLegacy.ts).
 * A refused document is listed with its code and words; the run goes on.
 *
 * Revisions (§2.5): new bytes are version n + 1 of the same UUID, naming
 * what changed in the pinned inputs since version n (`seller.uen`,
 * `seller.gstNumber`, `seller.peppolId`, `seller.name`, `unitCode:<unit>`,
 * `mapperVersion`), or `document` when none of those explains it. The
 * marker keeps its first time and preparer (invoiceNow.ts).
 *
 * The answer is the manifest, `pacioli.invoicenow.manifest/1` (§4).
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { DuplicateEntryError, ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { markInvoiceNowPrepared } from 'models/baseModels/Invoice/invoiceNow';
import {
  InvoiceNowFileError,
  InvoiceNowFileRef,
  insertInvoiceNowFile,
  InvoiceNowPreparedByKind,
  latestInvoiceNowFile,
} from 'models/baseModels/InvoiceNowFile/InvoiceNowFile';
import { withDbTransaction } from 'models/dbTransaction';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isSingaporeCompany } from 'regional/sg';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import { copyFileName, printedCopy } from '../print/copyStamp';
import {
  sgBelowThresholdLeft,
  sgBelowThresholdWays,
  sgCustomerAccountingBelowThreshold,
} from '../print/sgTaxInvoice';
import { PEPPOL_ID_SHAPE } from '../tools/invoiceNowStored';
import {
  invoiceNowBindingOf,
  InvoiceNowBound,
  InvoiceNowFingerprint,
  invoiceNowFingerprintMoves,
  InvoiceNowPinnedInputs,
  pinnedInputsOf,
  preparationFingerprintOf,
} from './binding';
import {
  invoiceNowContextOf,
  InvoiceNowContext,
  invoiceNowDocumentOf,
  InvoiceNowFileInput,
  invoiceNowPostal,
  InvoiceNowRefusal,
} from './document';
import {
  InvoiceNowFileNote,
  InvoiceNowMapError,
  invoiceNowSalesFile,
  InvoiceNowSalesFile,
  MAPPER_VERSION,
} from './mapper';
import {
  invoiceNowCompanyLacks,
  invoiceNowDated,
  invoiceNowDatedBeforeText,
  InvoiceNowLack,
  invoiceNowPeriod,
  invoiceNowPeriodBeforeText,
  invoiceNowReadFromText,
} from './readiness';
import { escapeText } from './xml';

/* ------------------------------------------------------------------ */
/* Words and constants                                                 */
/* ------------------------------------------------------------------ */

export const INVOICENOW_MANIFEST_FORMAT = 'pacioli.invoicenow.manifest/1';

/** The most documents one call may name (3b plan §4). */
export const INVOICENOW_MAX_DOCUMENTS = 200;

/** What the stored record says of IRAS's own rules (3b plan §3). */
export const INVOICENOW_SCHEMATRON_RECORD = 'not run by Pacioli';

/** What the manifest says of them, beside each file (3b plan §4). */
export const INVOICENOW_SCHEMATRON_MANIFEST =
  'not run by Pacioli; your Access Point validates the file';

export const INVOICENOW_NOT_SENT =
  'Pacioli prepared these files. It doesn’t send them. Hand them to your Access Point.';

/** A file bound to an approval decided under an earlier approver key. */
export const INVOICENOW_EARLIER_KEY_TEXT =
  'The approval was decided under the company’s earlier approver key, so today’s key can’t check its signature; the posting gate checked it when the document was posted.';

export const INVOICENOW_TOTALS_NOTE =
  'Per IRAS code, the files’ TaxableAmount and TaxAmount (credit notes negative) beside the GST F5’s own figures for the same documents. Unchanged files count too: they are the files for these documents.';

/**
 * The verifier's S3-1: a code whose files don't tally with the F5 only
 * because the F5 rounds a sum of amounts below the cent.
 */
export const INVOICENOW_ROUNDING_NOTE =
  'Every document ties with the GST F5 on its own, and each file states its amounts to the cent. The GST F5 adds the documents’ unrounded amounts first (a document posted before Pacioli rounded GST to the cent can carry a fraction of a cent), then rounds the sum, so the files’ sum differs from it by that rounding alone. It isn’t a fault, and nothing was adjusted.';

/**
 * #120 ca-threshold (the verifier's S3-1 on ibt048, the lead's 12-14): the
 * note on a credit note's file when the credit leaves its original's
 * customer-accounting value at S$10,000 or less [S23 §9.5.3]. Print's
 * warning (sgTaxInvoice.ts, the lead's L18), its shared words, adapted to
 * a file: the file carries only §9.5.2's statement, and Pacioli writes no
 * 9.5.3(b) statement. `remaining` is en-SG with 2 decimals, as print's.
 * Print sweep 2 (C, the verifier's S4-3): the check comes before the file
 * is handed to the Access Point, which sends it to the customer as well as
 * to IRAS.
 */
export const invoiceNowBelowThresholdText = (
  original: string,
  remaining: string
) =>
  `${sgBelowThresholdLeft(
    original,
    remaining
  )} This file carries only IRAS's statement for a credit given, the customer's output tax adjustment [S23 §9.5.2]. ${sgBelowThresholdWays(
    original,
    '9.5.3(b)'
  )} Pacioli doesn't write 9.5.3(b)'s second statement. Check with the owner or their accountant before the file is handed to the Access Point.`;

/** The company lacks the file pins (the shared check's codes). */
const COMPANY_IDENTITY_LACKS: readonly string[] = [
  'COMPANY_NO_GST_NUMBER',
  'COMPANY_NO_UEN',
  'COMPANY_NO_PEPPOL_ID',
];

/** A company lack: the shared check's, or a Peppol ID not in IMDA's form. */
export type InvoiceNowCompanyLack =
  | InvoiceNowLack
  | {
      code: 'COMPANY_PEPPOL_ID_FORM';
      level: 'company';
      text: string;
      lines: number[];
      fixed: false;
    };

/** The stored Peppol ID's lack when it isn't in IMDA's form (follow-up 1). */
export function invoiceNowPeppolIdFormLack(
  peppolId: string
): InvoiceNowCompanyLack {
  const bare = peppolId.replace(/^0195:/u, '');
  const uen = /^[A-Z0-9]{8,10}$/u.test(bare) && !bare.startsWith('SG');
  return {
    code: 'COMPANY_PEPPOL_ID_FORM',
    level: 'company',
    text: `The company’s Peppol ID ${peppolId} isn’t in IMDA’s form, so no InvoiceNow file can carry it: the scheme 0195:, then SGUEN, SGUXN or SGGST and the number, such as 0195:SGUEN202612345A (0195:SGUEN<UEN> for a business with a UEN${
      uen ? `; for this UEN, 0195:SGUEN${bare}` : ''
    }). It was stored before Pacioli checked the form. The agent sets it again with set_company_peppol_id, as the company’s Access Point registered it.`,
    lines: [],
    fixed: false,
  };
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface InvoiceNowPrepareArgs {
  from?: string;
  to?: string;
  documents?: { schemaName: string; name: string }[];
}

export interface InvoiceNowPreparer {
  /** The write's agentId: the record's and the marker's preparer. */
  by: string;
  kind: InvoiceNowPreparedByKind;
  /** The call's idempotency key, recorded on each row. */
  idempotencyKey: string;
}

export interface InvoiceNowManifestDocument {
  schemaName: string;
  name: string;
  date: string | null;
  type?: 'invoice' | 'credit-note';
}

export interface InvoiceNowManifestApproval {
  ref: string;
  kind: 'approval' | 'batchItem';
  contentHash: string;
  identitySource: 'signed' | 'confirmed-later';
  signatureCheck: 'valid' | 'earlierKey';
  /** With `earlierKey` only. */
  signatureNote?: string;
  /** With `confirmed-later` only: the owner's later confirmation. */
  identityConfirmation?: {
    confirmedAt: string;
    confirmedBy: string;
    reason: string;
    actionId: string;
  };
}

/**
 * #120 ca-threshold: a credit note leaving its original's SRCA-S value at
 * S$10,000 or less (invoiceNowBelowThresholdText). Worked out here, beside
 * the file, never by the mapper (which reads no database), and never in
 * the bytes.
 */
export interface InvoiceNowBelowThresholdNote {
  code: 'CUSTOMER_ACCOUNTING_BELOW_THRESHOLD';
  text: string;
  /** The original invoice. */
  invoice: string;
  /** Its SRCA-S value before GST, in SGD, to the cent. */
  original: string;
  /** What this credit leaves of it, in SGD, to the cent. */
  remaining: string;
}

/** A note beside a file: the mapper's, or the preparation's own. */
export type InvoiceNowManifestNote =
  | InvoiceNowFileNote
  | InvoiceNowBelowThresholdNote;

export interface InvoiceNowManifestFile {
  document: InvoiceNowManifestDocument;
  uuid: string;
  version: number;
  sha256: string;
  size: number;
  /** A later version of the document's file (version 2 on). */
  revision: boolean;
  /** No new version: the bytes are the latest stored version's. */
  unchanged: boolean;
  /** Stored by an earlier, interrupted attempt of this same call. */
  resumed?: true;
  supersedes: string | null;
  revisionReasons: string[] | null;
  approval: InvoiceNowManifestApproval;
  checks: {
    pacioli: 'passed';
    f5Tie: 'passed';
    irasSchematron: string;
  };
  notes: InvoiceNowManifestNote[];
  /** A file name for the owner's copy: the record's name, `.xml`. */
  fileName: string;
  /** The InvoiceNowFile record (INF-<document>-v<version>). */
  file: string;
}

export interface InvoiceNowManifestRefusal {
  document: InvoiceNowManifestDocument;
  code: string;
  text: string;
  lacks?: InvoiceNowLack[];
  /** INVOICENOW_CHANGED_DURING_PREPARATION: what moved. */
  moved?: string[];
  /** The loader's further refusals of the same document. */
  more?: { code: string; text: string; lacks?: InvoiceNowLack[] }[];
}

export interface InvoiceNowCodeTotal {
  code: string;
  files: { base: string; gst: string };
  f5: { base: string; gst: string };
  tallies: boolean;
  /** Doesn't tally only from the F5's rounding of a sum (S3-1). */
  roundingOnly?: true;
  note?: string;
}

export interface InvoiceNowManifest {
  format: typeof INVOICENOW_MANIFEST_FORMAT;
  exportRun: string;
  period: { from: string; to: string } | null;
  /**
   * L23: a period starting before InvoiceNow's floor, chosen without
   * documents, is selected from the floor: its first day read, and why.
   */
  readFrom?: string;
  readFromText?: string;
  preparedAt: string;
  preparedBy: string;
  preparedByKind: InvoiceNowPreparedByKind;
  mapperVersion: string;
  counts: {
    selected: number;
    files: number;
    prepared: number;
    revised: number;
    unchanged: number;
    refused: number;
    refusedByCode: Record<string, number>;
  };
  files: InvoiceNowManifestFile[];
  refused: InvoiceNowManifestRefusal[];
  totals: {
    byCode: InvoiceNowCodeTotal[];
    documents: number;
    tallies: boolean;
    /** Every code that doesn't tally does so only from rounding (S3-1). */
    roundingOnly?: true;
    note: string;
  };
  notSent: string;
}

/* ------------------------------------------------------------------ */
/* The test-only seam (the lead's test (c))                            */
/* ------------------------------------------------------------------ */

export interface InvoiceNowSeamPoint {
  fyo: Fyo;
  schemaName: string;
  name: string;
}

/**
 * Points where a test may act during one document's preparation: after the
 * build, before the transaction (step 3 to 4); inside it, after the
 * re-verify and before the insert (5 to 6); and after the insert, before
 * the marker (6 to 7). Not reachable through the tool: set only by
 * setInvoiceNowPrepareSeamForTests, which refuses outside tests.
 */
export interface InvoiceNowPrepareSeam {
  afterBuild?(at: InvoiceNowSeamPoint): Promise<void> | void;
  beforeInsert?(at: InvoiceNowSeamPoint): Promise<void> | void;
  afterInsert?(at: InvoiceNowSeamPoint): Promise<void> | void;
}

let seam: InvoiceNowPrepareSeam | null = null;

/** Tests only (IS_TEST): set or clear the seam. */
export function setInvoiceNowPrepareSeamForTests(
  next: InvoiceNowPrepareSeam | null
): void {
  if (next && !process.env.IS_TEST)
    throw new Error('The InvoiceNow preparation seam is for tests only.');
  seam = next;
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

/**
 * What is stored for a document once a refusal has rolled back: its latest
 * version, if any, and whether it is marked prepared (any marker part, as
 * the cancellation guard reads it, invoiceNow.ts).
 */
export interface InvoiceNowPreparedState {
  latestVersion: number | null;
  marked: boolean;
}

const firstTime = (s: InvoiceNowPreparedState) =>
  s.latestVersion === null && !s.marked;

/**
 * The verifier's S2-1: what a refusal left, in words. Before a document's
 * first file, nothing was stored and it isn't marked; for a revision, the
 * earlier version stays the latest and the document stays prepared, so it
 * still can't be cancelled. No period at the end.
 */
export function invoiceNowNothingStoredWords(
  s: InvoiceNowPreparedState
): string {
  if (firstTime(s)) return 'Nothing was stored and it isn’t marked prepared';
  const stays = 'the document stays prepared (it can’t be cancelled)';
  // Marked with no file: not reached while the marker and the first row
  // are written together, but never said to be unmarked.
  if (s.latestVersion === null) return `Nothing was stored, and ${stays}`;
  return `Nothing new was stored: version ${s.latestVersion} stays the latest${
    s.marked ? `, and ${stays}` : ''
  }`;
}

/** The document's stored state, read after the rollback. */
async function preparedStateOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<InvoiceNowPreparedState> {
  const latest = await latestInvoiceNowFile(fyo, schemaName, name);
  const row = (await fyo.db.get(schemaName, name)) as Record<string, unknown>;
  return {
    latestVersion: latest?.version ?? null,
    marked: !!(
      row.invoiceNowPreparedAt ||
      row.invoiceNowPreparedBy ||
      row.invoiceNowGstAtPreparation
    ),
  };
}

/**
 * A per-document refusal raised inside the transaction: it rolls back. Its
 * words may depend on what is stored once it has (`words`): they are
 * composed after the rollback, from the stored rows.
 */
class PrepareRefusal extends Error {
  constructor(
    readonly code: string,
    readonly words: string | ((s: InvoiceNowPreparedState) => string),
    readonly moved?: string[]
  ) {
    super(
      typeof words === 'string'
        ? words
        : words({ latestVersion: null, marked: false })
    );
    this.name = 'PrepareRefusal';
  }

  /** The refusal's words, given what is stored now. */
  async textFor(fyo: Fyo, schemaName: string, name: string) {
    return typeof this.words === 'string'
      ? this.words
      : this.words(await preparedStateOf(fyo, schemaName, name));
  }
}

/** An amount to the cent, as the F5 shows its figures (sgGstF5.ts money). */
const money = (u: Units) => formatUnits(roundHalfAwayFromZero(u, 2), 2);

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const parseJson = (v: unknown): unknown => {
  if (typeof v !== 'string' || !v) return null;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
};

/**
 * #120 ca-threshold: a credit note's below-threshold note
 * (InvoiceNowBelowThresholdNote), or none, by print's own rule
 * (sgCustomerAccountingBelowThreshold: the original over S$10,000, what is
 * left S$10,000 or less but above 0.00, from 2019, only the earlier posted
 * credits counted). Read from the posted document after the build; the
 * bytes never depend on it.
 */
async function belowThresholdNotes(
  fyo: Fyo,
  schemaName: string,
  name: string,
  file: InvoiceNowFileInput
): Promise<InvoiceNowBelowThresholdNote[]> {
  if (file.type !== 'credit-note') return [];
  const note = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
  const below = await sgCustomerAccountingBelowThreshold(fyo, note);
  if (!below) return [];
  const cents = (m: Money) => money(parseUnits(moneyToString(m)) ?? ZERO);
  return [
    {
      code: 'CUSTOMER_ACCOUNTING_BELOW_THRESHOLD',
      text: invoiceNowBelowThresholdText(below.invoice, below.remainingText),
      invoice: below.invoice,
      original: cents(below.original),
      remaining: cents(below.remaining),
    },
  ];
}

/** A file name for the owner's copy: the record's name, made safe. */
export function invoiceNowFileNameFor(recordName: string): string {
  return `${recordName.replace(/[^A-Za-z0-9._-]/gu, '_')}.xml`;
}

/** As it leaves this company file: a copy's says so (issue 376). */
const fileNameIn = async (fyo: Fyo, recordName: string): Promise<string> =>
  copyFileName(await printedCopy(fyo), invoiceNowFileNameFor(recordName));

/** The words for what moved, by invoiceNowFingerprintMoves' names. */
const MOVED_WORDS: Record<string, string> = {
  document: 'the document',
  submitted: 'whether it is posted',
  cancelled: 'whether it is cancelled',
  documentUuid: 'its UUID',
  partyLegalRegistrationSnapshot: 'its customer’s legal identity',
  documentContentHash: 'its posted content',
  'approval.ref': 'its approval',
  'approval.contentHash': 'its approval’s content hash',
  'approval.consumedAt': 'when its approval was marked used',
  'seller.name': 'the company’s name',
  'seller.uen': 'the company’s UEN',
  'seller.gstNumber': 'the company’s GST registration number',
  'seller.peppolId': 'the company’s Peppol ID',
  latestVersion: 'another preparation stored a version of its file first',
};

const movedWords = (m: string) =>
  m.startsWith('unitCode:')
    ? `the unit ${m.slice('unitCode:'.length)}’s UN/ECE code`
    : MOVED_WORDS[m] ?? m;

function changedRefusal(
  schemaName: string,
  name: string,
  moved: string[],
  more = ''
): PrepareRefusal {
  const head = `${schemaName} ${name} changed while its file was being prepared (${moved
    .map((m) => `${m}: ${movedWords(m)}`)
    .join('; ')}).${more ? ` ${more}` : ''}`;
  return new PrepareRefusal(
    'INVOICENOW_CHANGED_DURING_PREPARATION',
    (s) =>
      `${head} ${invoiceNowNothingStoredWords(s)}${
        firstTime(s) ? ': prepare' : '. Prepare'
      } it again to build its file from what is stored now.`,
    moved
  );
}

const sameRef = (a: InvoiceNowFileRef | null, b: InvoiceNowFileRef | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.name === b.name &&
    a.version === b.version &&
    a.sha256 === b.sha256);

/** A UNIQUE-constraint failure on the InvoiceNowFile insert. */
function isUniqueFailure(err: unknown): boolean {
  if (err instanceof DuplicateEntryError) return true;
  const code = (err as { code?: unknown })?.code;
  if (
    typeof code === 'string' &&
    /^SQLITE_CONSTRAINT_(UNIQUE|PRIMARYKEY)$/u.test(code)
  )
    return true;
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /UNIQUE constraint failed/iu.test(message);
}

/**
 * The insert's refusals as the document's (the lead's S4): another
 * preparation's version is a change during preparation; the name taken is
 * its own refusal; anything else the helper refuses is a fault to report.
 * Other errors are thrown on.
 */
function insertRefusal(
  err: unknown,
  schemaName: string,
  name: string,
  version: number
): PrepareRefusal | null {
  const code =
    err instanceof InvoiceNowFileError
      ? err.code
      : isUniqueFailure(err)
      ? 'UNIQUE'
      : null;
  if (!code) return null;
  if (
    code === 'INVOICENOW_FILE_VERSION_TAKEN' ||
    code === 'INVOICENOW_FILE_UNCHANGED' ||
    code === 'UNIQUE'
  )
    return changedRefusal(schemaName, name, ['latestVersion']);
  if (code === 'INVOICENOW_FILE_DOCUMENT')
    return changedRefusal(
      schemaName,
      name,
      ['document'],
      (err as Error).message
    );
  if (code === 'INVOICENOW_FILE_NAME_TAKEN')
    return new PrepareRefusal(
      'INVOICENOW_FILE_NAME_TAKEN',
      (s) =>
        `${schemaName} ${name}: its file can’t be stored as version ${version}, because that file’s name is already another document’s (the same number among purchase invoices). ${invoiceNowNothingStoredWords(
          s
        )}. Report it as a fault in Pacioli, with the document’s number.`
    );
  const why = (err as Error).message;
  return new PrepareRefusal(
    'INVOICENOW_NOT_STORED',
    (s) =>
      `${schemaName} ${name}: Pacioli couldn’t store its file (${why}). ${invoiceNowNothingStoredWords(
        s
      )}. Report it as a fault in Pacioli, with the document’s number.`
  );
}

/* ------------------------------------------------------------------ */
/* The bytes' own check: the TaxSubtotals against the F5 parts          */
/* ------------------------------------------------------------------ */

export interface InvoiceNowTieRow {
  code: string;
  /** The file's TaxableAmount and TaxAmount, credit notes negative. */
  fileBase: Units;
  fileGst: Units;
  /** The F5's part for the document, as posted (credit notes negative). */
  f5Base: Units;
  f5Gst: Units;
}

const SUBTOTAL =
  /<cac:TaxSubtotal>\s*<cbc:TaxableAmount currencyID="SGD">([^<]*)<\/cbc:TaxableAmount>\s*<cbc:TaxAmount currencyID="SGD">([^<]*)<\/cbc:TaxAmount>\s*<cac:TaxCategory>\s*<cbc:ID>([^<]*)<\/cbc:ID>/gu;

/**
 * Reads the written bytes back (3b plan §2.3 step 2: the structural
 * self-check and the F5 tie, §5.4): the root is the document type, the
 * number and UUID are the document's, and each TaxSubtotal, signed back
 * (a credit note's negative), is the document's F5 part for its code, with
 * one TaxSubtotal per coded part. Returns the tie rows, or the refusal.
 */
export function invoiceNowSelfCheck(
  file: InvoiceNowFileInput,
  mapped: InvoiceNowSalesFile
):
  | { ok: true; tie: InvoiceNowTieRow[] }
  | { ok: false; code: string; text: string } {
  const text = mapped.xml.toString('utf8');
  const structure: string[] = [];
  if (!text.includes(`\n<${mapped.documentType} `))
    structure.push(`the root isn’t ${mapped.documentType}`);
  if (!text.includes(`<cbc:ID>${escapeText(file.name)}</cbc:ID>`))
    structure.push('the number isn’t the document’s');
  if (
    !text.includes(
      `<cbc:UUID>${escapeText(file.documentUuid ?? '')}</cbc:UUID>`
    )
  )
    structure.push('the UUID isn’t the document’s');
  if (structure.length)
    return {
      ok: false,
      code: 'INVOICENOW_UNMAPPABLE',
      text: `${
        file.name
      }: its file failed Pacioli’s own check (${structure.join(
        '; '
      )}), so no file is made. Report it as a fault in Pacioli, with the document’s number.`,
    };
  const sign = file.type === 'credit-note' ? -1n : 1n;
  const written = [...text.matchAll(SUBTOTAL)].map((m) => ({
    code: m[3],
    base: (parseUnits(m[1]) ?? ZERO) * sign,
    gst: (parseUnits(m[2]) ?? ZERO) * sign,
  }));
  const parts = file.parts.parts.filter((p) => p.code);
  const problems: string[] = [];
  if (written.length !== parts.length)
    problems.push(
      `${written.length} TaxSubtotals for ${parts.length} F5 parts`
    );
  const tie: InvoiceNowTieRow[] = [];
  for (const p of parts) {
    const w = written.find((x) => x.code === p.code);
    const row: InvoiceNowTieRow = {
      code: p.code as string,
      fileBase: w?.base ?? ZERO,
      fileGst: w?.gst ?? ZERO,
      f5Base: p.base,
      f5Gst: p.gst,
    };
    tie.push(row);
    if (!w) problems.push(`no TaxSubtotal for ${row.code}`);
    // The F5 part is exact (a document posted before WP1.1 may carry
    // GST below the cent); the file states it to the cent, as the F5
    // shows it.
    else if (
      row.fileBase !== roundHalfAwayFromZero(row.f5Base, 2) ||
      row.fileGst !== roundHalfAwayFromZero(row.f5Gst, 2)
    )
      problems.push(
        `${row.code}: the file ${money(row.fileBase)} and ${money(
          row.fileGst
        )}, the F5 ${money(row.f5Base)} and ${money(row.f5Gst)}`
      );
  }
  if (problems.length)
    return {
      ok: false,
      code: 'INVOICENOW_F5_MISMATCH',
      text: `${
        file.name
      }: the file doesn’t tally with the GST F5 (${problems.join(
        '; '
      )}). Nothing was adjusted, and no file is made: report it as a fault in Pacioli, with the document’s number.`,
    };
  return { ok: true, tie };
}

/* ------------------------------------------------------------------ */
/* Revisions                                                           */
/* ------------------------------------------------------------------ */

/**
 * Why version n + 1 differs from version n (3b plan §2.5), comparing the
 * pinned inputs with the latest row's: `seller.uen`, `seller.gstNumber`,
 * `seller.peppolId`, `seller.name`, `unitCode:<unit>` and `mapperVersion`;
 * `document` when none of them explains the new bytes.
 */
export function invoiceNowRevisionReasons(
  pinned: InvoiceNowPinnedInputs,
  mapperVersion: string,
  previous: {
    sellerIdentity: unknown;
    unitCodes: unknown;
    mapperVersion: unknown;
  }
): string[] {
  const reasons: string[] = [];
  const seller = (parseJson(previous.sellerIdentity) ?? {}) as Record<
    string,
    unknown
  >;
  for (const key of ['uen', 'gstNumber', 'peppolId', 'name'] as const)
    if ((seller[key] ?? null) !== pinned.seller[key])
      reasons.push(`seller.${key}`);
  const units = (parseJson(previous.unitCodes) ?? {}) as Record<
    string,
    unknown
  >;
  for (const unit of [
    ...new Set([...Object.keys(units), ...Object.keys(pinned.unitCodes)]),
  ].sort())
    if ((units[unit] ?? null) !== (pinned.unitCodes[unit] ?? null))
      reasons.push(`unitCode:${unit}`);
  if (previous.mapperVersion !== mapperVersion) reasons.push('mapperVersion');
  return reasons.length ? reasons : ['document'];
}

/* ------------------------------------------------------------------ */
/* One document                                                        */
/* ------------------------------------------------------------------ */

interface RunContext {
  fyo: Fyo;
  exportRun: string;
  preparedAt: Date;
  preparer: InvoiceNowPreparer;
  context: InvoiceNowContext;
}

interface StoredFile {
  name: string;
  version: number;
  sha256: string;
  size: number;
  supersedes: string | null;
  revisionReasons: string[] | null;
  idempotencyKey: string | null;
  approvalRef: string;
  approvalKind: 'approval' | 'batchItem';
  approvalContentHash: string;
  approvalSignatureCheck: 'valid' | 'earlierKey';
  identitySource: 'signed' | 'confirmed-later';
  sellerIdentity: unknown;
  unitCodes: unknown;
  validation: unknown;
  mapperVersion: string;
}

async function storedFile(fyo: Fyo, name: string): Promise<StoredFile> {
  const row = (await fyo.db.get(ModelNameEnum.InvoiceNowFile, name)) as Record<
    string,
    unknown
  >;
  return {
    name,
    version: Number(row.version),
    sha256: String(row.sha256),
    size: Number(row.size),
    supersedes: str(row.supersedes),
    revisionReasons:
      (parseJson(row.revisionReasons) as string[] | null) ?? null,
    idempotencyKey: str(row.idempotencyKey),
    approvalRef: String(row.approvalRef ?? ''),
    approvalKind: row.approvalKind as StoredFile['approvalKind'],
    approvalContentHash: String(row.approvalContentHash ?? ''),
    approvalSignatureCheck:
      row.approvalSignatureCheck as StoredFile['approvalSignatureCheck'],
    identitySource: row.identitySource as StoredFile['identitySource'],
    sellerIdentity: row.sellerIdentity,
    unitCodes: row.unitCodes,
    validation: row.validation,
    mapperVersion: String(row.mapperVersion ?? ''),
  };
}

type Outcome =
  | { kind: 'refused'; entry: InvoiceNowManifestRefusal }
  | {
      kind: 'file';
      entry: InvoiceNowManifestFile;
      tie: InvoiceNowTieRow[];
    };

const refused = (
  document: InvoiceNowManifestDocument,
  r: { code: string; text: string; lacks?: InvoiceNowLack[]; moved?: string[] },
  more: InvoiceNowRefusal[] = []
): Outcome => ({
  kind: 'refused',
  entry: {
    document,
    code: r.code,
    text: r.text,
    ...(r.lacks ? { lacks: r.lacks } : {}),
    ...(r.moved ? { moved: r.moved } : {}),
    ...(more.length
      ? {
          more: more.map((m) => ({
            code: m.code,
            text: m.text,
            ...(m.lacks ? { lacks: m.lacks } : {}),
          })),
        }
      : {}),
  },
});

const signatureNote = (check: 'valid' | 'earlierKey') =>
  check === 'earlierKey' ? { signatureNote: INVOICENOW_EARLIER_KEY_TEXT } : {};

function approvalOf(binding: InvoiceNowBound): InvoiceNowManifestApproval {
  return {
    ref: binding.approvalRef,
    kind: binding.approvalKind,
    contentHash: binding.approvalContentHash,
    identitySource: binding.identitySource,
    signatureCheck: binding.signatureCheck,
    ...signatureNote(binding.signatureCheck),
    ...(binding.confirmed
      ? { identityConfirmation: { ...binding.confirmed } }
      : {}),
  };
}

function storedApproval(s: StoredFile): InvoiceNowManifestApproval {
  const validation = (parseJson(s.validation) ?? {}) as {
    identityConfirmation?: InvoiceNowManifestApproval['identityConfirmation'];
  };
  return {
    ref: s.approvalRef,
    kind: s.approvalKind,
    contentHash: s.approvalContentHash,
    identitySource: s.identitySource,
    signatureCheck: s.approvalSignatureCheck,
    ...signatureNote(s.approvalSignatureCheck),
    ...(validation.identityConfirmation
      ? { identityConfirmation: validation.identityConfirmation }
      : {}),
  };
}

const CHECKS = {
  pacioli: 'passed' as const,
  f5Tie: 'passed' as const,
  irasSchematron: INVOICENOW_SCHEMATRON_MANIFEST,
};

async function prepareOne(
  run: RunContext,
  schemaName: string,
  name: string
): Promise<Outcome> {
  const { fyo } = run;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { name },
  })) as { date: unknown; submitted?: unknown; cancelled?: unknown }[];
  const document: InvoiceNowManifestDocument = {
    schemaName,
    name,
    date: row ? calendarDateString(row.date) ?? null : null,
  };

  // 1. L23: dated before InvoiceNow's floor, whatever its state: not
  // InvoiceNow data, and never loaded.
  if (document.date !== null && !invoiceNowDated(document.date))
    return refused(document, {
      code: 'INVOICENOW_DATED_BEFORE_START',
      text: invoiceNowDatedBeforeText(name, document.date),
    });

  // A missing, cancelled or draft document: the binding's words.
  if (!row || row.cancelled || !row.submitted) {
    const b = await invoiceNowBindingOf(fyo, schemaName, name);
    if (!b.ok) return refused(document, b);
  }

  // 2. Built in memory. The cached instance is reloaded first, so the
  // bytes come from the stored rows, as the binding's fresh load does.
  await (await fyo.doc.getDoc(schemaName, name)).load();
  const { file } = await invoiceNowDocumentOf(fyo, schemaName, name, {
    strict: true,
    context: run.context,
  });
  document.date = file.date || document.date;
  document.type = file.type;
  if (file.refusals.length) {
    const [first, ...more] = file.refusals;
    return refused(document, first, more);
  }
  const binding = await invoiceNowBindingOf(fyo, schemaName, name);
  if (!binding.ok) return refused(document, binding);
  const pinned = await pinnedInputsOf(
    fyo,
    file.lines.map((l) => l.unit)
  );
  let mapped: InvoiceNowSalesFile;
  try {
    mapped = invoiceNowSalesFile(file, pinned);
  } catch (err) {
    if (err instanceof InvoiceNowMapError)
      return refused(document, { code: err.code, text: err.message });
    throw err;
  }
  const check = invoiceNowSelfCheck(file, mapped);
  if (!check.ok) return refused(document, check);
  // #120 ca-threshold: print's below-threshold warning, as a note beside
  // the file (the manifest's and the record's), never in its bytes.
  const notes: InvoiceNowManifestNote[] = [
    ...mapped.notes,
    ...(await belowThresholdNotes(fyo, schemaName, name, file)),
  ];
  const latest = await latestInvoiceNowFile(fyo, schemaName, name);
  const built: InvoiceNowFingerprint = await preparationFingerprintOf(
    fyo,
    schemaName,
    name,
    binding,
    pinned
  );
  // The fingerprint is read after the build: it must be what was built.
  const asBuilt = invoiceNowFingerprintMoves(built, {
    ...built,
    documentContentHash: binding.documentContentHash,
    approval: {
      ...built.approval,
      contentHash: binding.approvalContentHash,
    },
    seller: pinned.seller,
    unitCodes: pinned.unitCodes,
  });
  if (asBuilt.length) {
    const r = changedRefusal(schemaName, name, asBuilt);
    return refused(document, {
      code: r.code,
      text: await r.textFor(fyo, schemaName, name),
      moved: r.moved,
    });
  }

  const base = {
    document,
    uuid: file.documentUuid as string,
    checks: CHECKS,
    notes,
  };

  // 3. The same bytes as the latest version: nothing is written.
  if (latest && latest.sha256 === mapped.sha256) {
    const s = await storedFile(fyo, latest.name);
    const resumed = s.idempotencyKey === run.preparer.idempotencyKey;
    return {
      kind: 'file',
      tie: check.tie,
      entry: {
        ...base,
        version: s.version,
        sha256: s.sha256,
        size: s.size,
        revision: s.version > 1,
        unchanged: !resumed,
        ...(resumed ? { resumed: true as const } : {}),
        supersedes: s.supersedes,
        revisionReasons: s.revisionReasons,
        approval: storedApproval(s),
        fileName: await fileNameIn(fyo, s.name),
        file: s.name,
      },
    };
  }

  const at: InvoiceNowSeamPoint = { fyo, schemaName, name };
  await seam?.afterBuild?.(at);
  const revisionReasons = latest
    ? invoiceNowRevisionReasons(
        pinned,
        mapped.mapperVersion,
        await storedFile(fyo, latest.name)
      )
    : null;
  const version = (latest?.version ?? 0) + 1;
  const validation = {
    pacioli: 'passed',
    lacks: [],
    structure: 'passed',
    f5Tie: {
      result: 'passed',
      byCode: check.tie.map((t) => ({
        code: t.code,
        base: money(t.f5Base),
        gst: money(t.f5Gst),
      })),
    },
    notes,
    ...(file.type === 'credit-note'
      ? { creditNoteReason: file.reasonSource }
      : {}),
    ...(binding.confirmed
      ? { identityConfirmation: { ...binding.confirmed } }
      : {}),
    irasSchematron: INVOICENOW_SCHEMATRON_RECORD,
  };

  // 4. to 8. One transaction: re-verify, store, mark, commit.
  let stored: InvoiceNowFileRef;
  try {
    stored = await withDbTransaction(fyo, async () => {
      // 5. Re-read and re-verify from stored rows.
      const fresh = await preparationFingerprintOf(
        fyo,
        schemaName,
        name,
        binding,
        pinned
      );
      if (fresh.cancelled)
        throw new PrepareRefusal(
          'INVOICENOW_CANCELLED',
          `${schemaName} ${name} was cancelled while its file was being prepared, so no file is prepared from it. Nothing was stored.`
        );
      const moved = invoiceNowFingerprintMoves(built, fresh);
      if (!sameRef(latest, await latestInvoiceNowFile(fyo, schemaName, name)))
        moved.push('latestVersion');
      if (moved.length) throw changedRefusal(schemaName, name, moved);
      await seam?.beforeInsert?.(at);

      // 6. The artifact and its provenance.
      let ref: InvoiceNowFileRef;
      try {
        ref = await insertInvoiceNowFile(fyo, {
          kind: 'document',
          schemaName: schemaName as 'SalesInvoice',
          document: name,
          documentUuid: file.documentUuid as string,
          version,
          revisionReasons,
          fileType: mapped.documentType,
          xml: mapped.xml,
          sha256: mapped.sha256,
          preparedAt: run.preparedAt,
          preparedBy: run.preparer.by,
          preparedByKind: run.preparer.kind,
          idempotencyKey: run.preparer.idempotencyKey,
          exportRun: run.exportRun,
          approvalRef: binding.approvalRef,
          approvalKind: binding.approvalKind,
          approvalContentHash: binding.approvalContentHash,
          approvalSignatureCheck: binding.signatureCheck,
          documentContentHash: binding.documentContentHash,
          identitySource: binding.identitySource,
          sellerIdentity: {
            ...pinned.seller,
            gstRegistered: !!pinned.seller.gstNumber,
          },
          unitCodes: pinned.unitCodes,
          validation,
          mapperVersion: mapped.mapperVersion,
        });
      } catch (err) {
        throw insertRefusal(err, schemaName, name, version) ?? err;
      }
      await seam?.afterInsert?.(at);

      // 7. The marker, the first time only (invoiceNow.ts).
      try {
        await markInvoiceNowPrepared(
          fyo,
          schemaName as 'SalesInvoice',
          name,
          run.preparer.by
        );
      } catch (err) {
        if (err instanceof ValidationError) {
          const why = err.message;
          throw new PrepareRefusal('INVOICENOW_MARK_REFUSED', (s) =>
            s.marked
              ? `${schemaName} ${name} failed the preparation marker’s check: ${why} ${invoiceNowNothingStoredWords(
                  s
                )}.`
              : `${schemaName} ${name} can’t be marked prepared: ${why} Nothing was stored.`
          );
        }
        throw err;
      }
      return ref;
    });
  } catch (err) {
    if (err instanceof PrepareRefusal)
      return refused(document, {
        code: err.code,
        text: await err.textFor(fyo, schemaName, name),
        ...(err.moved ? { moved: err.moved } : {}),
      });
    throw err;
  }

  // 9. Later reads see the marker.
  await (await fyo.doc.getDoc(schemaName, name)).load();

  return {
    kind: 'file',
    tie: check.tie,
    entry: {
      ...base,
      version: stored.version,
      sha256: stored.sha256,
      size: mapped.xml.length,
      revision: stored.version > 1,
      unchanged: false,
      supersedes: latest?.name ?? null,
      revisionReasons,
      approval: approvalOf(binding),
      fileName: await fileNameIn(fyo, stored.name),
      file: stored.name,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Step 0 and the selection                                            */
/* ------------------------------------------------------------------ */

function refuseCall(
  reason: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field: 'company',
    reason,
    ...extra,
  });
}

/** Step 0's first refusal: a company outside Singapore. */
async function refuseOutsideSingapore(fyo: Fyo, after: string) {
  if (isSingaporeCompany(fyo)) return;
  const country = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'country'
  )) as string | undefined;
  throw refuseCall(
    'INVOICENOW_NOT_SINGAPORE',
    `InvoiceNow is Singapore's, and this company isn't set up as a Singapore company${
      country && country !== 'Singapore' ? ` (its country is ${country})` : ''
    }, so Pacioli doesn't prepare InvoiceNow files for it. ${after}`
  );
}

/** The company's own lacks, as a file pins them (step 0). */
export function invoiceNowCompanyLacksForFiles(
  context: InvoiceNowContext
): InvoiceNowCompanyLack[] {
  const lacks: InvoiceNowCompanyLack[] = invoiceNowCompanyLacks({
    ...context.identity,
    address: invoiceNowPostal(context.company.address),
    addressFixed: false,
  }).filter((l) => COMPANY_IDENTITY_LACKS.includes(l.code));
  const peppolId = context.identity.peppolId;
  if (peppolId && !PEPPOL_ID_SHAPE.test(peppolId))
    lacks.push(invoiceNowPeppolIdFormLack(peppolId));
  return lacks;
}

interface Selected {
  schemaName: string;
  name: string;
}

async function select(
  fyo: Fyo,
  args: InvoiceNowPrepareArgs
): Promise<{
  refs: Selected[];
  period: { from: string; to: string } | null;
  readFrom: string | null;
}> {
  const period =
    args.from !== undefined || args.to !== undefined
      ? { from: args.from ?? '', to: args.to ?? '' }
      : null;
  if (!period && !args.documents)
    throw fieldError(
      'from',
      'give a period (from and to), documents, or both.'
    );
  if (period && (!args.from || !args.to))
    throw fieldError(
      args.from ? 'to' : 'from',
      'a period needs both from and to.'
    );
  if (period && period.from > period.to)
    throw fieldError('to', `${period.to} is before from ${period.from}`);
  // L23: InvoiceNow's floor, as check_invoicenow_readiness reads it.
  const span = period ? invoiceNowPeriod(period.from, period.to) : null;
  if (period && !span)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      invoiceNowPeriodBeforeText(
        period.from,
        period.to,
        'Nothing was prepared.'
      ),
      { field: 'from', reason: 'INVOICENOW_PERIOD_BEFORE_START' }
    );

  if (args.documents) {
    const seen = new Set<string>();
    for (const [i, d] of args.documents.entries()) {
      const key = `${d.schemaName}\u0000${d.name}`;
      if (seen.has(key))
        throw fieldError(
          `documents[${i}]`,
          `${d.schemaName} ${d.name} is named twice: name each document once.`
        );
      seen.add(key);
    }
    if (period)
      for (const [i, d] of args.documents.entries()) {
        const [row] = (await fyo.db.getAllRaw(d.schemaName, {
          fields: ['name', 'date'],
          filters: { name: d.name },
        })) as { date: unknown }[];
        const date = row ? calendarDateString(row.date) ?? '' : null;
        if (date !== null && (date < period.from || date > period.to))
          throw fieldError(
            `documents[${i}]`,
            `${d.schemaName} ${d.name} is dated ${date}, outside the period ${period.from} to ${period.to}: with both, every document named must lie in the period.`
          );
      }
    return {
      refs: args.documents.map((d) => ({
        schemaName: d.schemaName,
        name: d.name,
      })),
      period,
      readFrom: null,
    };
  }

  const p = period as { from: string; to: string };
  const { readFrom, clamped } = span as { readFrom: string; clamped: boolean };
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'date'],
    })) as { name: string; date: unknown }[]
  )
    .map((r) => ({ name: r.name, date: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.date >= readFrom && r.date <= p.to)
    .sort((a, b) =>
      a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
    );
  return {
    refs: rows.map((r) => ({
      schemaName: ModelNameEnum.SalesInvoice,
      name: r.name,
    })),
    period: p,
    readFrom: clamped ? readFrom : null,
  };
}

/** The call's export run: one per call, the same on a resumed attempt. */
export function invoiceNowExportRun(idempotencyKey: string): string {
  return `INR-${createHash('sha256')
    .update(`pacioli.invoicenow.run/1\u0000${idempotencyKey}`)
    .digest('hex')
    .slice(0, 16)}`;
}

/* ------------------------------------------------------------------ */
/* The call                                                            */
/* ------------------------------------------------------------------ */

/**
 * Prepares the files `args` chooses, as the module's comment describes,
 * and returns the manifest. Throws AgentToolError for the whole call's
 * refusals (step 0); refuses each document on its own otherwise.
 */
export async function prepareInvoiceNowFiles(
  fyo: Fyo,
  args: InvoiceNowPrepareArgs,
  preparer: InvoiceNowPreparer
): Promise<InvoiceNowManifest> {
  // Step 0.
  await refuseOutsideSingapore(fyo, 'Nothing was prepared.');
  const context = await invoiceNowContextOf(fyo);
  if (!context.identity.gstRegistrationNumber)
    throw refuseCall(
      'INVOICENOW_NO_GST_NUMBER',
      "InvoiceNow is for GST-registered businesses, and this company has no GST registration number in Settings, so Pacioli doesn't prepare InvoiceNow files for it. Nothing was prepared. If the company is registered, the owner adds its GST registration number in Settings; then ask again."
    );
  const { refs, period, readFrom } = await select(fyo, args);
  const companyLacks = invoiceNowCompanyLacksForFiles(context);
  if (companyLacks.length)
    throw refuseCall(
      'INVOICENOW_COMPANY_LACKS',
      `The company lacks what every InvoiceNow file carries (${companyLacks
        .map((l) => l.code)
        .join(
          ', '
        )}), so no file was prepared. Each lack says what is missing and the way out; then ask again.`,
      { lacks: companyLacks }
    );

  const run: RunContext = {
    fyo,
    exportRun: invoiceNowExportRun(preparer.idempotencyKey),
    preparedAt: new Date(),
    preparer,
    context,
  };
  const files: InvoiceNowManifestFile[] = [];
  const refusedList: InvoiceNowManifestRefusal[] = [];
  const byCode = new Map<
    string,
    {
      fileBase: Units;
      fileGst: Units;
      f5Base: Units;
      f5Gst: Units;
      // Each document's F5 part to the cent, summed: what the files carry.
      f5BaseCents: Units;
      f5GstCents: Units;
    }
  >();
  for (const ref of refs) {
    const out = await prepareOne(run, ref.schemaName, ref.name);
    if (out.kind === 'refused') {
      refusedList.push(out.entry);
      continue;
    }
    files.push(out.entry);
    for (const t of out.tie) {
      const sum = byCode.get(t.code) ?? {
        fileBase: ZERO,
        fileGst: ZERO,
        f5Base: ZERO,
        f5Gst: ZERO,
        f5BaseCents: ZERO,
        f5GstCents: ZERO,
      };
      sum.fileBase += t.fileBase;
      sum.fileGst += t.fileGst;
      sum.f5Base += t.f5Base;
      sum.f5Gst += t.f5Gst;
      sum.f5BaseCents += roundHalfAwayFromZero(t.f5Base, 2);
      sum.f5GstCents += roundHalfAwayFromZero(t.f5Gst, 2);
      byCode.set(t.code, sum);
    }
  }

  const totals: InvoiceNowCodeTotal[] = [...byCode.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([code, s]) => {
      // The F5 sums its parts, then rounds (sgGstF5.ts byCode, money).
      const tallies =
        s.fileBase === roundHalfAwayFromZero(s.f5Base, 2) &&
        s.fileGst === roundHalfAwayFromZero(s.f5Gst, 2);
      // Each file ties with its part to the cent, so the files' sum is
      // the parts' cents summed; when that alone differs, it is rounding.
      const roundingOnly =
        !tallies && s.fileBase === s.f5BaseCents && s.fileGst === s.f5GstCents;
      return {
        code,
        files: { base: money(s.fileBase), gst: money(s.fileGst) },
        f5: { base: money(s.f5Base), gst: money(s.f5Gst) },
        tallies,
        ...(roundingOnly
          ? { roundingOnly: true as const, note: INVOICENOW_ROUNDING_NOTE }
          : {}),
      };
    });
  const refusedByCode: Record<string, number> = {};
  for (const r of refusedList)
    refusedByCode[r.code] = (refusedByCode[r.code] ?? 0) + 1;
  const created = files.filter((f) => !f.unchanged);
  return {
    format: INVOICENOW_MANIFEST_FORMAT,
    exportRun: run.exportRun,
    period,
    ...(readFrom && period
      ? { readFrom, readFromText: invoiceNowReadFromText(period.from) }
      : {}),
    preparedAt: run.preparedAt.toISOString(),
    preparedBy: preparer.by,
    preparedByKind: preparer.kind,
    mapperVersion: MAPPER_VERSION,
    counts: {
      selected: refs.length,
      files: files.length,
      prepared: created.length,
      revised: created.filter((f) => f.revision).length,
      unchanged: files.length - created.length,
      refused: refusedList.length,
      refusedByCode,
    },
    files,
    refused: refusedList,
    totals: {
      byCode: totals,
      documents: files.length,
      tallies: totals.every((t) => t.tallies),
      ...(totals.some((t) => !t.tallies) &&
      totals.every((t) => t.tallies || t.roundingOnly)
        ? { roundingOnly: true as const }
        : {}),
      note: INVOICENOW_TOTALS_NOTE,
    },
    notSent: INVOICENOW_NOT_SENT,
  };
}

/* ------------------------------------------------------------------ */
/* Reading a stored file (get_invoicenow_file)                         */
/* ------------------------------------------------------------------ */

/** One stored file, as get_invoicenow_file answers it. */
export interface InvoiceNowStoredFile {
  name: string;
  schemaName: string;
  document: string;
  documentUuid: string;
  version: number;
  fileType: string;
  sha256: string;
  size: number;
  preparedAt: string;
  supersedes: string | null;
  fileName: string;
  /** The stored text exactly: Buffer.from(xml, 'utf8') is the file. */
  xml: string;
}

/**
 * The coordinator's L19 answer: one stored InvoiceNow file by its record
 * name, for the agent to hand to the owner. Singapore only, read-only: no
 * approval and no record. The text is the row's as stored, never rebuilt,
 * so its bytes are the file's and their SHA-256 is `sha256`.
 */
export async function getInvoiceNowFile(
  fyo: Fyo,
  name: string
): Promise<InvoiceNowStoredFile> {
  await refuseOutsideSingapore(fyo, 'It has no InvoiceNow files.');
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.InvoiceNowFile, {
    fields: [
      'name',
      'documentSchema',
      'document',
      'documentUuid',
      'version',
      'fileType',
      'sha256',
      'size',
      'preparedAt',
      'supersedes',
      'xml',
    ],
    filters: { name },
    limit: 1,
  })) as Record<string, unknown>[];
  if (!row)
    throw new AgentToolError(
      'NOT_FOUND',
      `There’s no stored InvoiceNow file named ${name}. A file’s name is the document’s number and its version, such as INF-SINV-1001-v1, as prepare_invoicenow_files’s manifest gives it in files[].file.`,
      { field: 'name', reason: 'INVOICENOW_FILE_NOT_FOUND' }
    );
  const at = row.preparedAt;
  return {
    name: String(row.name),
    schemaName: String(row.documentSchema),
    document: String(row.document),
    documentUuid: String(row.documentUuid),
    version: Number(row.version),
    fileType: String(row.fileType),
    sha256: String(row.sha256),
    size: Number(row.size),
    preparedAt: at instanceof Date ? at.toISOString() : String(at),
    supersedes: (row.supersedes as string | null) || null,
    fileName: await fileNameIn(fyo, String(row.name)),
    xml: String(row.xml),
  };
}
