/**
 * Issue 330: a bill entered again after a sale kept the cancelled one's VAT,
 * against a company that entered the right bill only (keptVat330.ts).
 */
import test from 'tape';
import { judged } from './keptVat330';
import { closeAll } from './vatCompany287';

judged('MovingAverage');

test('close', closeAll);
