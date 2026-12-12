/**
 * #120 SG5 (plan-120, words-120 with Product/UX's edits): a Singapore
 * company's UEN (AccountingSettings.taxId, labelled "UEN") and GST
 * registration number (AccountingSettings.gstRegistrationNumber). They are
 * the owner's to set: POST /api/approvals/settings `sgIdentifiers`, recorded
 * as the owner's action (set_sg_identifiers).
 *
 * The check is lenient (plan Q7 (a), the lead's answer): uen.gov.sg refused
 * the read, so the full UEN rules are unread. A value is trimmed and
 * uppercased, a GST registration number loses its dashes (IRAS writes
 * "M2-1234567-K" as well as "M21234567K" [S8]), and it is saved. One that
 * isn't 9 or 10 letters and digits ending in a letter, as the examples read
 * are (201888888A, 53499999V, T18LL7777F [S12]; M21234567K [S8]), is saved
 * with a warning in words, never refused.
 *
 * A Singapore company made before SG5 has neither stored: both read as
 * empty, with no warning.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, validationError } from './errors';
import { recordApproverAction } from './selfApproval';

export const SG_IDENTIFIER_FIELDS = {
  uen: 'taxId',
  gstRegistrationNumber: 'gstRegistrationNumber',
} as const;
export type SgIdentifierKey = keyof typeof SG_IDENTIFIER_FIELDS;

/** The warning codes, one per field (a page words them in its language). */
export const SG_IDENTIFIER_WARNING = {
  uen: 'SG_UEN_SHAPE',
  gstRegistrationNumber: 'SG_GST_NUMBER_SHAPE',
} as const;

/** words-120 (Product/UX S4): each warning in English. */
const WARNING_TEXT: Record<SgIdentifierKey, string> = {
  uen: "Saved, but this doesn't look like a UEN: one is 9 or 10 letters and digits ending in a letter, such as 201888888A. Check it against the company's ACRA BizFile record.",
  gstRegistrationNumber:
    "Saved, but this doesn't look like a GST registration number: it is usually the company's UEN, or a number such as M21234567K. Check the company's GST registration letter.",
};

export interface SgIdentifierWarning {
  field: SgIdentifierKey;
  code: typeof SG_IDENTIFIER_WARNING[SgIdentifierKey];
  text: string;
}

export interface SgIdentifiers {
  uen: string | null;
  gstRegistrationNumber: string | null;
  /** A stored value that doesn't look like one; [] when both do or are empty. */
  warnings: SgIdentifierWarning[];
}

export interface SgIdentifiersResult extends SgIdentifiers {
  changed: boolean;
  /** The owner's ApproverAction id; null when nothing changed. */
  actionId: string | null;
  /** What happened, in English, with any warning after it. */
  words: string;
}

const NOTHING = 'Nothing was changed.';

/**
 * Whether this is a Singapore company with the fields. The country decides
 * (core-dev SG5 S4-1): another country's schema naming a field
 * `gstRegistrationNumber` doesn't get Singapore's route. A Singapore file
 * opened without the regional schema has no fields to read.
 */
export function sgIdentifiersAvailable(fyo: Fyo): boolean {
  return (
    fyo.singles.SystemSettings?.countryCode === 'sg' &&
    !!fyo.schemaMap[ModelNameEnum.AccountingSettings]?.fields.some(
      (f) => f.fieldname === 'gstRegistrationNumber'
    )
  );
}

/** A value as stored: trimmed and uppercased; a GST number without dashes. */
export function sgIdentifierStored(
  key: SgIdentifierKey,
  value: string | null | undefined
): string | null {
  if (typeof value !== 'string') return null;
  let v = value.trim().toUpperCase();
  if (key === 'gstRegistrationNumber') v = v.replace(/-/g, '');
  return v || null;
}

/** 9 or 10 letters and digits, ending in a letter (the examples read). */
export function sgIdentifierLooksRight(value: string): boolean {
  return /^[A-Z0-9]{8,9}[A-Z]$/.test(value);
}

function warningsOf(ids: {
  uen: string | null;
  gstRegistrationNumber: string | null;
}): SgIdentifierWarning[] {
  return (['uen', 'gstRegistrationNumber'] as const)
    .filter((k) => ids[k] !== null && !sgIdentifierLooksRight(ids[k]!))
    .map((field) => ({
      field,
      code: SG_IDENTIFIER_WARNING[field],
      text: WARNING_TEXT[field],
    }));
}

async function read(fyo: Fyo): Promise<SgIdentifiers> {
  const rows = (await fyo.db.getSingleValues(
    ...Object.values(SG_IDENTIFIER_FIELDS).map((fieldname) => ({
      fieldname,
      parent: ModelNameEnum.AccountingSettings,
    }))
  )) as { fieldname: string; value: unknown }[];
  const v = (f: string) => {
    const x = rows.find((r) => r.fieldname === f)?.value;
    return typeof x === 'string' && x.trim() ? x.trim() : null;
  };
  const ids = {
    uen: v(SG_IDENTIFIER_FIELDS.uen),
    gstRegistrationNumber: v(SG_IDENTIFIER_FIELDS.gstRegistrationNumber),
  };
  return { ...ids, warnings: warningsOf(ids) };
}

/** The stored pair; null outside Singapore. */
export async function sgIdentifiers(fyo: Fyo): Promise<SgIdentifiers | null> {
  return sgIdentifiersAvailable(fyo) ? read(fyo) : null;
}

/** GET settings: `sgIdentifiers` for a Singapore company, nothing otherwise. */
export async function sgIdentifierSettings(
  fyo: Fyo
): Promise<{ sgIdentifiers?: SgIdentifiers }> {
  const ids = await sgIdentifiers(fyo);
  return ids ? { sgIdentifiers: ids } : {};
}

/**
 * Product/UX S4 (as-built words): both numbers in a sentence, with the verb
 * kept and an empty one said in words.
 */
function numbersWords(ids: {
  uen: string | null;
  gstRegistrationNumber: string | null;
}): string {
  const uen = ids.uen ? `the UEN is ${ids.uen}` : 'there is no UEN';
  const gst = ids.gstRegistrationNumber
    ? `the GST registration number is ${ids.gstRegistrationNumber}`
    : 'there is no GST registration number';
  return `${uen} and ${gst}`;
}

/**
 * Set the UEN and/or the GST registration number: a field left undefined is
 * kept, null clears it. Refused outside Singapore
 * (SG_IDENTIFIERS_NOT_AVAILABLE) and with neither given. A value that
 * doesn't look right is saved, and `warnings` say so.
 */
export async function setSgIdentifiers(
  fyo: Fyo,
  input: { uen?: string | null; gstRegistrationNumber?: string | null },
  by: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<SgIdentifiersResult> {
  if (!sgIdentifiersAvailable(fyo)) {
    const country = fyo.singles.AccountingSettings?.country as
      | string
      | undefined;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The UEN and GST registration number are for a company in Singapore; this company is in ${
        country || 'an unknown country'
      }. ${NOTHING}`,
      { field: 'uen', reason: 'SG_IDENTIFIERS_NOT_AVAILABLE' }
    );
  }
  if (input.uen === undefined && input.gstRegistrationNumber === undefined)
    throw validationError([
      { field: 'uen', message: 'give uen, gstRegistrationNumber or both' },
    ]);
  // verifier SG5 S4-2: a value that reads as nothing once stored (a GST
  // number of dashes only) is refused, as an empty one is: null clears.
  const empty = (['uen', 'gstRegistrationNumber'] as const).filter(
    (k) =>
      typeof input[k] === 'string' && sgIdentifierStored(k, input[k]) === null
  );
  if (empty.length)
    throw validationError(
      empty.map((field) => ({
        field,
        message: 'must not be empty (null clears it)',
      }))
    );
  const now = await read(fyo);
  const next = {
    uen:
      input.uen === undefined ? now.uen : sgIdentifierStored('uen', input.uen),
    gstRegistrationNumber:
      input.gstRegistrationNumber === undefined
        ? now.gstRegistrationNumber
        : sgIdentifierStored(
            'gstRegistrationNumber',
            input.gstRegistrationNumber
          ),
  };
  if (
    next.uen === now.uen &&
    next.gstRegistrationNumber === now.gstRegistrationNumber
  )
    return {
      ...now,
      changed: false,
      actionId: null,
      words: `Nothing changed: these are the numbers already saved: ${numbersWords(
        now
      )}.`,
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const doc = await fyo.doc.getDoc(
      ModelNameEnum.AccountingSettings,
      ModelNameEnum.AccountingSettings,
      { skipDocumentCache: true }
    );
    for (const key of ['uen', 'gstRegistrationNumber'] as const)
      if (next[key] !== now[key])
        await doc.set(SG_IDENTIFIER_FIELDS[key], next[key] ?? '');
    await doc.sync();
    // A Single's field set empty keeps its stored row: delete it, as the
    // GSTIN and EIN are cleared.
    for (const key of ['uen', 'gstRegistrationNumber'] as const)
      if (next[key] === null && now[key] !== null)
        await fyo.db.delete(
          ModelNameEnum.AccountingSettings,
          SG_IDENTIFIER_FIELDS[key]
        );
    const before = {
      uen: now.uen,
      gstRegistrationNumber: now.gstRegistrationNumber,
    };
    return recordApproverAction(fyo, {
      action: 'set_sg_identifiers',
      approverId: by.approverId,
      approverKind: by.approverKind,
      reason: by.reason,
      detail: { before, after: next },
    });
  });
  const saved = await read(fyo);
  return {
    ...saved,
    changed: true,
    actionId,
    words: [
      `Saved: ${numbersWords(saved)}.`,
      ...saved.warnings.map((w) => w.text),
    ].join(' '),
  };
}
