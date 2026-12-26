import test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import { JournalEntry } from 'models/baseModels/JournalEntry/JournalEntry';

function draft() {
  const entry = Object.create(JournalEntry.prototype) as JournalEntry;
  entry.userRemark = 'Old remark';
  entry.remarkEn = 'Old copy';
  entry.set = async (field, value) => {
    entry[field as string] = value;
    await entry.change({ doc: entry, changed: field as string });
    return true;
  };
  return entry;
}

test('a remark and its English copy survive either bulk field order', async (t) => {
  for (const values of [
    { userRemark: 'New remark', remarkEn: 'New copy' },
    { remarkEn: 'New copy', userRemark: 'New remark' },
  ]) {
    const entry = draft();
    await entry.setMultiple(values as DocValueMap);
    t.equal(entry.userRemark, 'New remark');
    t.equal(entry.remarkEn, 'New copy');
  }
  const entry = draft();
  await entry.setMultiple({ userRemark: 'Only the new remark' });
  t.equal(
    entry.remarkEn,
    null,
    'an edited remark alone still clears the old copy'
  );
  t.end();
});
