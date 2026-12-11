import { Fyo } from 'fyo';
import { createIndianRecords } from './inRecords';
import { createSingaporeRecords } from './sg';
import { createVietnamRecords } from './vn';

export async function createRegionalRecords(country: string, fyo: Fyo) {
  if (country === 'India') {
    await createIndianRecords(fyo);
  }

  if (country === 'Vietnam') {
    await createVietnamRecords(fyo);
  }

  // #120 SG1: Singapore's date format.
  if (country === 'Singapore') {
    await createSingaporeRecords(fyo);
  }

  return;
}
