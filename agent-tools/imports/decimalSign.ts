/**
 * Issue 471: the answer to an import's question, as a field of the tools. It
 * imports the specs only: the tools use it while they are being loaded.
 */
import { s } from '../spec';

export const decimalSeparatorInput = s.optional(
  s.enum(
    ['.', ','] as const,
    'The decimal sign of THIS file; the other one then sets thousands apart. Needed only when the import asks, as 500.000 can be 500000 or 500. Go by who made the file (a spreadsheet converted with `yarn xlsx:csv` has "."); if you can’t tell, ask the Human. Not stored.'
  )
);
