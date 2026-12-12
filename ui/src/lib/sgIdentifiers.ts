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

/** A warning in the session's words; the core's text for a code unknown. */
export function sgWarningWords(
  w: SgIdentifiers['warnings'][number],
  t: (key: string) => string
): string {
  const key = `sgIds.warn.${w.code}`;
  const out = t(key);
  return out === key ? w.text : out;
}
