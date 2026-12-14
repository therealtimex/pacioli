/**
 * Task vf1 (issue 153): the input rules a field issue (errors.ts
 * FieldIssue.rule) can name, with no imports, so the ui can read the type.
 * The ui's words (ui/src/lib/fieldRefusal.ts) cover each; a spec pins it.
 */
export const FIELD_RULES = [
  'required',
  'unknownField',
  'type',
  'empty',
  'minLength',
  'maxLength',
  'pattern',
  'money',
  'positive',
  'column',
  'date',
  'calendarDate',
  'number',
  'decimals',
  'integer',
  'min',
  'max',
  'boolean',
  'enum',
  'minItems',
  'maxItems',
  'onOrAfter',
  /** A name the books haven't got (params.value). */
  'unknown',
] as const;
export type FieldRule = typeof FIELD_RULES[number];
