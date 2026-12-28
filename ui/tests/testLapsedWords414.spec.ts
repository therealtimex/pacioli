/**
 * Customer check of v0.4.75, CG: the Decided list said "Draft discarded after
 * a refused submit" for an approval that a new password had ended, while the
 * draft was still there. The line now names what ended it, in en, vi and pl;
 * only a refused submit (or an unknown code) keeps the old words.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { lapsedShortKey } from '../src/lib/inbox';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { pack } from '../src/locales';

const LANGS: Lang[] = ['en', 'vi', 'pl'];

test('CG: a lapse in the Decided list says what ended it', (t) => {
  const ways = {
    APPROVER_BROWSER_ENDED: 'lapsed.short.browser',
    APPROVER_KEY_ENDED: 'lapsed.short.key',
    APPROVER_REVOKED: 'lapsed.short.revoked',
    APPROVER_SIGN_IN_UNVERIFIED: 'lapsed.short.unverified',
  };
  for (const [code, key] of Object.entries(ways))
    t.equal(lapsedShortKey(code), key, code);
  for (const code of ['SUBMIT_REFUSED', 'APPROVER_KEY_REPLACED', null, ''])
    t.equal(lapsedShortKey(code), 'lapsed.short', `${code}: as before`);
  for (const lang of LANGS)
    for (const key of Object.values(ways)) {
      t.ok(key in pack(lang).messages, `${lang} ${key}`);
      t.notOk(
        /discard/i.test(translate('en', key)),
        `${key}: never says the draft was discarded`
      );
    }
  const list = fs.readFileSync(
    path.join(__dirname, '../src/pages/ApprovalList.vue'),
    'utf8'
  );
  t.ok(
    list.includes('t(lapsedShortKey(r.lapseCode))'),
    'the list chooses by the code'
  );
  t.end();
});
