/**
 * Issue 471: the answer to an import's question, as a field of the tools. It
 * imports the specs only: the tools use it while they are being loaded.
 */
import { s } from '../spec';

export const decimalSeparatorInput = s.optional(
  s.enum(
    ['.', ','] as const,
    'The decimal sign of THIS file; the other one then sets thousands apart. Needed only when the import asks, as 500.000 can be 500000 or 500. Take it from the program that made the file, or ask the Human; never choose one only to get on. In a sheet converted with `yarn xlsx:csv`, 500.000 was typed as text: ask. It holds for every number in the file. Not stored.'
  )
);
