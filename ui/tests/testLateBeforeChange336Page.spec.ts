/**
 * Issues 336 and 450: the words on the page for a bill entered late, for goods
 * from before the change to the deduction method. An owner's page leaves out
 * the sentence with the account, and nothing else that they have to do.
 */
import test from 'tape';
import { BEFORE_CHANGE } from '../../agent-tools/vat/filedIssues';
import { translate } from '../src/lib/i18n';
import { saidWords } from '../src/lib/vatReturn';

test('336: an owner reads both steps, with the words of the answer', (t) => {
  const { onLine, twoSteps, on1331 } = BEFORE_CHANGE;
  const say = [onLine, twoSteps, on1331].map((words) => ({
    ...{ words, names: { line: '38' }, amounts: {} },
  }));
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const answer = translate(lang, 'vatFiled.place.cannot');
    t.ok(twoSteps[lang].includes(answer), `${lang}: ${answer}`);
    const owner = saidWords(say, lang, String, false);
    t.ok(owner.includes('[38]') && owner.includes(answer), owner);
    t.notOk(owner.includes('1331'), 'no account number');
    t.ok(saidWords(say, lang, String, true).includes('1331'), 'accountant');
  }
  t.end();
});
