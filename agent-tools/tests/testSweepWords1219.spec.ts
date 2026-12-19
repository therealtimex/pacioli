/**
 * Sweep 12-19: words the agent reads, item 17.
 * - SG_GST_NOT_REGISTERED (sg SG9b S4-a): TXCA and TXRC-TS are for a
 *   GST-registered business that accounts for the GST itself, not codes
 *   that "charge GST"; SR keeps its words.
 * - A negative rate on an invoice line: "cannot be less than zero".
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { notRegisteredWords } from 'models/baseModels/Invoice/singaporeInvoice';
import { ModelNameEnum } from 'models/types';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

test('SG_GST_NOT_REGISTERED: the two-sided codes account for GST; SR charges it', (t) => {
  for (const code of ['TXCA', 'TXRC-TS'] as const) {
    const w = notRegisteredWords(code);
    t.ok(
      w.startsWith(`${code} is for a GST-registered business`) &&
        !w.includes('charges GST'),
      `${code}: ${w}`
    );
  }
  t.ok(
    notRegisteredWords('SR').startsWith(
      'SR charges GST, and this company has no GST registration number'
    ),
    'SR as before'
  );
  t.end();
});

test('a negative rate: cannot be less than zero', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice);
  await doc.append('items', {});
  const row = (
    doc.items as unknown as {
      set: (k: string, v: unknown) => Promise<unknown>;
    }[]
  )[0];
  let message = '';
  try {
    await row.set('rate', fyo.pesa(-1));
  } catch (e) {
    message = (e as Error).message;
  }
  t.match(message, /cannot be less than zero\.$/, message);
  t.end();
});

closeTestFyo(fyo, __filename);
