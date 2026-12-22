/**
 * issue 120 SG5 (words-120 with Product/UX's edits): a Singapore company's UEN
 * and GST registration number on Settings, as the core answers them
 * (agent-tools/sgIdentifiers.ts). The browser keeps no shape rule of its
 * own: the core's warning codes are worded here, in the session's words.
 */
export type SgIdentifierWarningCode = 'SG_UEN_SHAPE' | 'SG_GST_NUMBER_SHAPE';

export interface SgIdentifiers {
  uen: string | null;
  gstRegistrationNumber: string | null;
  warnings: {
    field: 'uen' | 'gstRegistrationNumber';
    code: SgIdentifierWarningCode;
    /** The core's English words (the page words the code itself). */
    text: string;
  }[];
}

export interface SgIdentifiersRequest extends SgIdentifiers {
  changed: boolean;
  actionId: string | null;
  words: string;
}

/** The input a typed value is sent as: an empty one clears (null). */
export const sgIdentifierInput = (typed: string): string | null =>
  typed.trim() ? typed.trim() : null;

/**
 * A typed value with no letter or digit (dashes, spaces): neither a number
 * nor an empty field, so the card asks for one or the other before sending
 * (Product/UX on the sweep after SG5). Any script's letters and digits
 * count (sweep-3b, the sweep-1 verifier's S4-4): "Đ" alone is sent and
 * saved with a warning, as the core does.
 */
export const sgIdentifierBlank = (typed: string): boolean =>
  typed !== '' && !/[\p{L}\p{N}]/u.test(typed);

type SgKey = 'uen' | 'gstRegistrationNumber';
type Pair = Partial<Record<SgKey, unknown>>;

/**
 * A typed value as the core stores it (agent-tools/sgIdentifiers.ts,
 * `sgIdentifierStored`): trimmed and uppercased, a GST registration number
 * without its dashes; nothing left is null.
 */
export function sgIdentifierAsStored(
  field: SgKey,
  typed: string
): string | null {
  const v = (sgIdentifierInput(typed) ?? '').toUpperCase();
  return (field === 'gstRegistrationNumber' ? v.replace(/-/g, '') : v) || null;
}

/**
 * Whether a field still holds the stored value (sweep-3b, Product/UX S4): as
 * shown, or typed in another form the core stores the same (another case,
 * spaces around it, a GST number's dashes). Its warning stays, and the row
 * has nothing to save.
 */
export const sgIdentifierHolds = (
  field: SgKey,
  typed: string,
  stored: string | null
): boolean =>
  typed === (stored ?? '') || sgIdentifierAsStored(field, typed) === stored;

/**
 * The Settings log's words for `set_sg_identifiers` (its detail is
 * `{ before, after }`): only what changed, each as "{what}: {before} →
 * {after}", an empty one "Not set" (Product/UX on the sweep after SG5).
 */
export function sgLogWords(
  detail: unknown,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const d = (detail ?? {}) as { before?: Pair; after?: Pair };
  const value = (v: unknown) =>
    typeof v === 'string' && v ? v : t('sgIds.notSet');
  const parts = (['uen', 'gstRegistrationNumber'] as const)
    .filter((k) => (d.before?.[k] ?? null) !== (d.after?.[k] ?? null))
    .map((k) =>
      t('sgIds.log.change', {
        what: t(k === 'uen' ? 'sgIds.uen' : 'sgIds.gst'),
        before: value(d.before?.[k]),
        after: value(d.after?.[k]),
      })
    );
  return parts.length ? parts.join('; ') : t('sgIds.log.noChange');
}

/**
 * A warning in the session's words; the core's text for a code unknown.
 * `stored` (sweep-3b, Product/UX g3 S10e): the words for a value already
 * stored, under the closed row or at its field, without "Saved, but": that
 * follows a save only.
 */
export function sgWarningWords(
  w: SgIdentifiers['warnings'][number],
  t: (key: string) => string,
  stored = false
): string {
  const key = `sgIds.${stored ? 'warnStored' : 'warn'}.${w.code}`;
  const out = t(key);
  return out === key ? w.text : out;
}

/**
 * The numbers a sentence keeps on one line (WholeText's `keep`), each as it
 * was typed: its hyphens stay hyphens, so a number copied from the page is
 * the number (issue 169). A longer text than any UEN or GST number may
 * break, or it would run off a phone's screen (the field takes 100).
 */
export const wholeNumbers = (
  ...numbers: (string | null | undefined)[]
): string[] => numbers.filter((n): n is string => !!n && n.length <= 24);
