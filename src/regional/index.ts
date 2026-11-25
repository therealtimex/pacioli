import { Fyo } from 'fyo';
import { createIndianRecords } from './in/in';
import { createVietnamRecords } from './vn/vn';

export async function createRegionalRecords(country: string, fyo: Fyo) {
  if (country === 'India') {
    await createIndianRecords(fyo);
  }

  if (country === 'Vietnam') {
    await createVietnamRecords(fyo);
  }

  return;
}
