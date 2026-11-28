import { Fyo } from 'fyo';
import { createIndianRecords } from './inRecords';
import { createVietnamRecords } from './vn';

export async function createRegionalRecords(country: string, fyo: Fyo) {
  if (country === 'India') {
    await createIndianRecords(fyo);
  }

  if (country === 'Vietnam') {
    await createVietnamRecords(fyo);
  }

  return;
}
