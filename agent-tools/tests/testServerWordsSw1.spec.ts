/**
 * Task sw1 (issue 151): the server's words name the page where a thing is
 * kept. Task set5 moved the partners, the shareholders (with their payroll
 * codes) and a cooperative's members out of Settings to their own pages
 * under Lists; a sentence that still sends the owner (or an agent) to
 * Settings, or to a card that is gone, is wrong for both.
 *
 * The behaviour pins live beside each refusal (testForm1065100,
 * testPartnerDrafts100, testForm1120S101, testSCorp101, testCooperative113,
 * …). This guard reads the sources that write those sentences, so a new
 * sentence of the same kind in them fails here too.
 */
import test from 'tape';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ALLOCATION_PLACE } from '../partnershipAllocation';
import {
  GUARANTEED_PAYMENTS_NOTE,
  PARTNER_ACCOUNTS_NOTE,
  SPLIT_METHOD_NOTE,
} from '../partners';

const ROOT = join(__dirname, '..', '..');

/** The files that hold the words, with what each must name. */
const SOURCES = [
  'agent-tools/tools/usForm1065.ts',
  'agent-tools/tools/usForm1120S.ts',
  'agent-tools/tools/partnerDrafts.ts',
  'agent-tools/tools/shareholderDistribution.ts',
  'agent-tools/tools/memberCapital.ts',
  'agent-tools/partnershipAllocation.ts',
  'agent-tools/partners.ts',
  'models/closing/partnershipClose.ts',
  'models/sCorp/shareholding.ts',
  'models/baseModels/JournalEntry/journalParty.ts',
];

/** Code only: block and line comments dropped (they may tell history). */
function codeOf(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

const WRONG: [RegExp, string][] = [
  [/Settings, Partners/, 'the partners are on the Partners page'],
  [/Partners card/, 'there is no Partners card'],
  [/Members card/, 'the members are on the Members page'],
  [/shareholders in Settings/, 'the shareholders are on their page'],
  [
    /(their|the) shares in Settings/,
    'shares are recorded on the Shareholders page',
  ],
  [/payroll code in Settings/, 'payroll codes are on the Shareholders page'],
  [/records them in Settings/, 'partners and shareholders are on their pages'],
  [/(those days|that day) in Settings/, 'shareholders are on their page'],
];

test('task sw1 (issue 151): no sentence sends the owner to Settings for what moved to Lists', (t) => {
  for (const path of SOURCES) {
    const code = codeOf(path);
    for (const [re, why] of WRONG)
      t.notOk(re.test(code), `${path}: no "${re.source}" (${why})`);
  }
  t.end();
});

test('task sw1: the pages are named as the menu names them', (t) => {
  const named = (path: string, page: string) =>
    t.ok(
      codeOf(path).includes(`on the ${page} page, under Lists`),
      `${path} names the ${page} page, under Lists`
    );
  named('agent-tools/tools/usForm1065.ts', 'Partners');
  named('agent-tools/tools/partnerDrafts.ts', 'Partners');
  named('models/closing/partnershipClose.ts', 'Partners');
  named('agent-tools/tools/usForm1120S.ts', 'Shareholders');
  named('agent-tools/tools/shareholderDistribution.ts', 'Shareholders');
  named('models/sCorp/shareholding.ts', 'Shareholders');
  named('agent-tools/tools/memberCapital.ts', 'Members');
  // journalParty's words are split over lines; read them joined.
  const jp = codeOf('models/baseModels/JournalEntry/journalParty.ts').replace(
    /`\s*\+\s*`/g,
    ''
  );
  t.ok(
    jp.includes('on the Shareholders page, under Lists, first') &&
      jp.includes('on the Members page, under Lists, first'),
    'journalParty names the Shareholders and Members pages'
  );
  t.end();
});

test('task sw1: proration by days is recorded on its own Settings row, by its label', (t) => {
  t.equal(ALLOCATION_PLACE, 'Settings, "Splitting a year when shares change"');
  // The row's en label, as Settings shows it (ui partners.alloc.title).
  const en = readFileSync(join(ROOT, 'ui/src/locales/en.ts'), 'utf8');
  t.ok(
    en.includes(
      `'partners.alloc.title': 'Splitting a year when shares change'`
    ),
    'the label is the Settings row’s'
  );
  // The opening AAA stays in Settings (set5 FU 5): still said so.
  t.ok(
    /states it for \$\{year\} in Settings/.test(
      codeOf('agent-tools/tools/usForm1120S.ts')
    ),
    'the opening AAA still points to Settings'
  );
  t.end();
});

test('task sw1 (set5 FU 8): the Partners page’s notes in en are the server’s notes, word for word', (t) => {
  // The page says them from ui keys (en, vi, pl); the server still sends
  // its English for agents. If one side changes, change the other (and vi
  // and pl) with it. Read as text: agent specs don't import ui/src.
  const en = readFileSync(join(ROOT, 'ui/src/locales/en.ts'), 'utf8');
  const keyed = (key: string, words: string) =>
    t.ok(
      en.includes(`'${key}':\n      ${JSON.stringify(words)},`) ||
        en.includes(`'${key}':\n      '${words}',`),
      `${key} is the server’s note`
    );
  keyed('partners.notes.accounts', PARTNER_ACCOUNTS_NOTE);
  keyed('partners.notes.guaranteedPayments', GUARANTEED_PAYMENTS_NOTE);
  keyed('partners.notes.split', SPLIT_METHOD_NOTE);
  t.end();
});
