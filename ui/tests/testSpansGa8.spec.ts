/**
 * Task ga8 piece 2 (issue 169; Product/UX ga8 ask 1, lead's OK): spans
 * are the one way to keep a value whole in a sentence. Word joiners are
 * gone from the pages, because they travel with copied text into bank
 * references, spreadsheets and tax portals.
 * - wholeParts keeps only hyphen-joined values whole: ISO dates and months,
 *   document numbers, legal references, line ranges. Slash and dot dates,
 *   times and amounts never break, so they need nothing.
 * - Notice has a `title` slot, with the prop as its fallback. Every
 *   existing use renders exactly as before, as does Alert.
 * - The shared Input drops invisible format characters from a paste, as
 *   DateField does, and nothing else.
 * - No page or component calls word joiners in.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { defineComponent, h } from 'vue';
import type { Component, VNode } from 'vue';
import { wholeParts } from '../src/lib/format';
import { allNodes, loadSfc, mountSfc, renderSfc, settle, textOf } from './sfc';

const src = path.resolve(__dirname, '../src');
const ui = path.join(src, 'components/ui');
const whole = (s: string) =>
  wholeParts(s)
    .filter((p) => p.whole)
    .map((p) => p.text);
/** The icon's path data is Alert's own business; the rest is compared. */
const noIcon = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>');

test('task ga8: kept whole: ISO dates and months, document numbers, legal references, line ranges', (t) => {
  t.deepEqual(
    [
      whole('Closed to 2026-12-15 by the owner'),
      whole('From 2026-04 – 2027-03'),
      whole('SINV-1003, JV-SAMPLE-2001 and HTX-PB-0001 wait'),
      whole('Decree 252/2026/NĐ-CP, Art. 32(2)(b), lines [21]–[24]'),
      whole('Circular 91/2026/TT-BTC'),
    ],
    [
      ['2026-12-15'],
      ['2026-04', '2027-03'],
      ['SINV-1003', 'JV-SAMPLE-2001', 'HTX-PB-0001'],
      ['252/2026/NĐ-CP', '32(2)(b)', '[21]–[24]'],
      ['91/2026/TT-BTC'],
    ]
  );
  t.end();
});

test('task ga8: left to break as words: hyphenated words, slash and dot dates, times, amounts, phone numbers, a range’s spaced dash', (t) => {
  t.deepEqual(
    [
      whole('non-taxable, re-billed, cash-basis'),
      whole('15/12/2026 and 15.12.2026'),
      whole('at 21:39, 1.000.000 ₫, 1,234.50'),
      whole('call 0901-234-567'),
      whole('5 - 3'),
      whole('2026-12-15-x'),
    ],
    [[], [], [], [], [], []]
  );
  t.deepEqual(
    wholeParts('From 2026-04 – 2027-03')
      .map((p) => p.text)
      .join(''),
    'From 2026-04 – 2027-03',
    'the words come back as they were'
  );
  t.end();
});

test('task ga8 (lead’s OK): Notice with its title as the prop, and Alert, render exactly as before the title slot', async (t) => {
  const was = [
    [
      'Notice.vue',
      { level: 'stop', title: 'Approvals are paused' },
      '<div class="ui-alert ui-notice" role="alert" data-tone="error" data-level="stop"><svg/><div class="ui-alert-body"><!--[--><p class="ui-notice-title">Approvals are paused</p><!--[--><!--]--><!--v-if--><!--]--></div></div>',
    ],
    [
      'Notice.vue',
      { level: 'attention', title: 'Does not tie on 2026-06-30' },
      '<div class="ui-alert ui-notice" role="alert" data-tone="warn" data-level="attention"><svg/><div class="ui-alert-body"><!--[--><p class="ui-notice-title">Does not tie on 2026-06-30</p><!--[--><!--]--><!--v-if--><!--]--></div></div>',
    ],
    [
      'Notice.vue',
      { level: 'attention' },
      '<div class="ui-alert ui-notice" role="alert" data-tone="warn" data-level="attention"><svg/><div class="ui-alert-body"><!--[--><!--]--></div></div>',
    ],
    [
      'Alert.vue',
      { tone: 'ok' },
      '<div class="ui-alert" role="status" data-tone="ok"><svg/><div class="ui-alert-body"><!--[--><!--]--></div></div>',
    ],
  ] as const;
  for (const [file, props, html] of was) {
    t.equal(
      noIcon(await renderSfc(path.join(ui, file), { ...props })),
      html,
      `${file} ${JSON.stringify(props)}`
    );
  }
  t.end();
});

test('task ga8: Notice’s title slot is drawn where the title was, in place of the prop; a WholeText title keeps its date in one nowrap span', async (t) => {
  // h() for a loaded component, its props and its slots.
  const hc = h as (c: Component, p: object, slots?: object) => VNode;
  const Notice = loadSfc(path.join(ui, 'Notice.vue')) as Component;
  const WholeText = loadSfc(
    path.join(src, 'components/WholeText.vue')
  ) as Component;
  const m = mountSfc(
    defineComponent({
      render: () =>
        hc(
          Notice,
          { level: 'attention', title: 'not this', 'data-test': 'n' },
          {
            title: () => hc(WholeText, { text: 'Does not tie on 2026-06-30' }),
            default: () => 'What to do.',
          }
        ),
    }),
    {}
  );
  try {
    await settle(2);
    const titles = allNodes(m.root).filter(
      (n) => n.props.class === 'ui-notice-title'
    );
    const spans = allNodes(titles[0]).filter(
      (n) => n.props.class === 'whitespace-nowrap'
    );
    t.deepEqual(
      [
        titles.length,
        textOf(titles[0]),
        spans.map(textOf),
        textOf(m.root).includes('What to do.'),
        textOf(m.root).includes('not this'),
      ],
      [1, 'Does not tie on 2026-06-30', ['2026-06-30'], true, false]
    );
  } finally {
    m.unmount?.();
  }
  t.end();
});

test('task ga8 (lead’s OK): the shared Input drops invisible format characters from a paste, at the cursor, within maxlength; a plain paste is left to the browser', async (t) => {
  const emitted: string[] = [];
  const m = mountSfc(path.join(ui, 'Input.vue'), {
    modelValue: '',
    'onUpdate:modelValue': (v: string) => emitted.push(v),
  });
  try {
    const input = allNodes(m.root).find((n) => n.tag === 'input')!;
    const paste = (
      raw: string,
      target: Record<string, unknown>
    ): [boolean, Record<string, unknown>] => {
      let prevented = false;
      (input.props.onPaste as (e: unknown) => void)({
        clipboardData: { getData: () => raw },
        preventDefault: () => (prevented = true),
        target,
      });
      return [prevented, target];
    };
    const field = (
      value: string,
      from: number,
      to: number,
      maxLength = -1
    ) => ({
      value,
      selectionStart: from,
      selectionEnd: to,
      maxLength,
    });
    const joined = 'SINV⁠-⁠1003';
    t.deepEqual(
      paste(joined, field('Ref: ', 5, 5))[0],
      true,
      'a paste with word joiners: taken over'
    );
    t.deepEqual(
      [
        paste('﻿2026​-12­-15', field('from X to', 5, 6))[1].value,
        paste(joined, field('', 0, 0, 6))[1].value,
        paste('SINV-1003', field('', 0, 0))[0],
      ],
      ['from 2026-12-15 to', 'SINV-1', false],
      'each invisible character dropped at the cursor; maxlength still cuts; a plain paste is the browser’s'
    );
    t.deepEqual(
      emitted,
      ['Ref: SINV-1003', 'from 2026-12-15 to', 'SINV-1'],
      'the value the owner sees is the value saved'
    );
  } finally {
    m.unmount?.();
  }
  t.end();
});

test('task ga8: no page or component puts word joiners into what it shows, but a card label (a ::before, no span)', (t) => {
  // Piece 3: translate()'s book-code joiners and the household copies
  // retired. lib/householdTax's cardLabel writes them into tbl-cards'
  // `data-label` only, which CSS shows in a ::before (no span, no copy).
  // Task ga9: the sg lane's copy (lib/sgCitLists `unbroken`) is spans too.
  const left = new Set(['lib/householdTax.ts']);
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(vue|ts)$/.test(e.name)) {
        const rel = path.relative(src, p).split(path.sep).join('/');
        const text = fs.readFileSync(p, 'utf8');
        // DateField and Input name U+2060 to drop it from a paste.
        const writes = text
          .split('\n')
          .filter((l) => /\\u2060|⁠/.test(l))
          .filter((l) => !/INVISIBLE = /.test(l));
        if (writes.length && !left.has(rel)) found.push(rel);
      }
    }
  };
  walk(src);
  t.deepEqual(found, [], 'none');
  t.deepEqual(
    fs
      .readFileSync(path.join(src, 'lib/format.ts'), 'utf8')
      .match(/export (?:const|function) whole\w*/g),
    ['export function wholeParts'],
    'lib/format: wholeParts only (wholeDay and wholeNumbers retired)'
  );
  t.end();
});

test('task ga8 (Product/UX ga8 ask 3 S3-1, S3-2, S4-1): the sentences found still splitting go through WholeText', (t) => {
  const spots: [string, string, string][] = [
    ['pages/MonthEnd.vue', "t('close.lockedTo'", 'S3-1 the lock headline'],
    [
      'components/SettingsAgentGroups.vue',
      "t('settings.agentSet.numbers.line'",
      'S3-2 the next numbers',
    ],
    [
      'components/CoopCharterCard.vue',
      "t('coop.charter.changeFrom'",
      'S3-2 the charter change',
    ],
    ['pages/BalanceSheet.vue', "t('bs.asAt'", 'S4-1 the dates note'],
    [
      'pages/BalanceSheet.vue',
      "t('bs.compareAsAt'",
      'S4-1 the comparison date',
    ],
    ['pages/FixedAssets.vue', "t('assets.none'", 'S4-1 the empty line'],
    ['pages/Schedules.vue', "t('schedules.none'", 'S4-1 the empty line'],
  ];
  for (const [file, call, what] of spots) {
    const s = fs.readFileSync(path.join(src, file), 'utf8');
    const at = s.indexOf(call);
    const before = s.slice(Math.max(0, at - 160), at);
    t.ok(
      at > 0 && /<WholeText\s+:text="[^"]*$/.test(before),
      `${file}: ${what}`
    );
  }
  t.end();
});

test('task ga8 (Product/UX ga8 ask 3 S4-2): a cleaned paste is inserted as typing is (Undo takes it back); the value is set by hand only without that command', async (t) => {
  const g = globalThis as { document?: unknown };
  const had = 'document' in g;
  const was = g.document;
  const inserted: string[] = [];
  g.document = {
    execCommand: (cmd: string, _ui: boolean, text: string) => {
      inserted.push(`${cmd}:${text}`);
      return true;
    },
  };
  const emitted: string[] = [];
  const m = mountSfc(path.join(ui, 'Input.vue'), {
    modelValue: '',
    'onUpdate:modelValue': (v: string) => emitted.push(v),
  });
  try {
    const input = allNodes(m.root).find((n) => n.tag === 'input')!;
    const target = {
      value: 'Ref: ',
      selectionStart: 5,
      selectionEnd: 5,
      maxLength: -1,
    };
    (input.props.onPaste as (e: unknown) => void)({
      clipboardData: { getData: () => 'SINV⁠-⁠1003' },
      preventDefault: () => undefined,
      target,
    });
    t.deepEqual(
      [inserted, target.value, emitted],
      [['insertText:SINV-1003'], 'Ref: ', []],
      'insertText with the cleaned text; nothing set by hand (the browser’s input event emits)'
    );
  } finally {
    m.unmount?.();
    if (had) g.document = was;
    else delete g.document;
  }
  t.end();
});

test('task ga8 (verifier v2 must 1): an email or number field’s paste is the browser’s (no caret API), and what it puts in reaches the model clean; a text field keeps its caret', async (t) => {
  const emitted: string[] = [];
  const m = mountSfc(path.join(ui, 'Input.vue'), {
    modelValue: '',
    type: 'email',
    'onUpdate:modelValue': (v: string) => emitted.push(v),
  });
  try {
    const input = allNodes(m.root).find((n) => n.tag === 'input')!;
    for (const shown of ['ab​@example.com', '12⁠34']) {
      let prevented = false;
      const target = {
        value: '',
        selectionStart: null,
        selectionEnd: null,
        maxLength: -1,
        setSelectionRange: () => {
          throw new Error('InvalidStateError');
        },
      };
      (input.props.onPaste as (e: unknown) => void)({
        clipboardData: { getData: () => shown },
        preventDefault: () => (prevented = true),
        target,
      });
      // The browser pastes, then fires input with what the field holds.
      target.value = shown;
      (input.props.onInput as (e: unknown) => void)({ target });
      t.deepEqual(
        [prevented, target.value],
        [false, shown.replace(/[⁠​]/g, '')],
        `${JSON.stringify(
          shown
        )}: left to the browser, then cleaned in the field`
      );
    }
    t.deepEqual(
      emitted,
      ['ab@example.com', '1234'],
      'the model holds what is shown'
    );
    const text = {
      value: 'Ref: ',
      selectionStart: 5,
      selectionEnd: 5,
      maxLength: -1,
      caret: -1,
      setSelectionRange(a: number) {
        this.caret = a;
      },
    };
    (input.props.onPaste as (e: unknown) => void)({
      clipboardData: { getData: () => 'SINV⁠-⁠1003' },
      preventDefault: () => undefined,
      target: text,
    });
    t.deepEqual(
      [text.value, text.caret, emitted[2]],
      ['Ref: SINV-1003', 14, 'Ref: SINV-1003'],
      'a text field: put in at the caret, the caret after it, emitted'
    );
  } finally {
    m.unmount?.();
  }
  t.end();
});

test('task ga8 piece 3 (as-built shot: "doanh thutừ ngày"): in the files piece 3 moved to WholeText, a WholeText and the element after it keep a real space (a line break alone between two tags is dropped)', (t) => {
  // Elsewhere a WholeText before a block, a flex item or a span that
  // starts with its own space is fine; these are the inline cases.
  const files = [
    'components/HouseholdReturnsCard.vue',
    'components/HouseholdSheet.vue',
    'components/HouseholdTaxCard.vue',
    'components/HouseholdTaxSetupForm.vue',
    'pages/AccountingBooks.vue',
    'pages/Companies.vue',
    'pages/Household.vue',
    'pages/Settings.vue',
    'pages/SetupCompany.vue',
    'pages/StatutoryForms.vue',
  ];
  const found: string[] = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(src, rel), 'utf8');
    const at = text.indexOf('<template>');
    for (const m of text
      .slice(at)
      .matchAll(/<WholeText\b[^>]*?\/>\s*\n\s*<(?!\/)/g))
      found.push(
        `${rel}:${text.slice(0, at + (m.index ?? 0)).split('\n').length}`
      );
  }
  t.deepEqual(found, [], "none: write {{ ' ' }} between them");
  t.end();
});

test('task ga8 follow-up (Product/UX ga8 ask 5 S4-2): a Vietnamese statement’s code is kept whole, as a book’s; not inside an id', (t) => {
  t.deepEqual(
    [
      whole('B01-DNSN, B01a-DNN and B09a-DN; Notes (B09-DNN) V.13'),
      whole('the form VN-B01-DNSN, a key'),
      whole('S1-DNSN and 01/BK-BĐS'),
    ],
    [
      ['B01-DNSN', 'B01a-DNN', 'B09a-DN', 'B09-DNN'],
      [],
      ['S1-DNSN', '01/BK-BĐS'],
    ]
  );
  t.end();
});

test('task ga8 follow-up (Product/UX ga8 ask 5 S4-2): the lines and headings still splitting at a hyphen go through WholeText; the bank list’s headings break between words', (t) => {
  const spots: [string, string, string][] = [
    [
      'components/HouseholdSheet.vue',
      't( revenueTo?.isToday',
      'the revenue “so far”',
    ],
    [
      'components/HouseholdSheet.vue',
      "t('household.since'",
      'the tax status’s “since”',
    ],
    [
      'components/HouseholdTaxCard.vue',
      "t('householdTax.soFar'",
      'the tax card’s “so far”',
    ],
    [
      'components/HouseholdReturnsCard.vue',
      'setLine(r)',
      'the bank list’s “set by”',
    ],
    ['pages/StatutoryForms.vue', 'c.label.local', 'a column heading'],
    ['pages/StatutoryForms.vue', 'c.label.en', 'a column heading in English'],
    ['pages/StatutoryForms.vue', 'columnText(c)', 'a column’s period'],
    [
      'pages/StatutoryForms.vue',
      'form.data.value.form.name.local',
      'the form’s name',
    ],
    ['pages/StatutoryForms.vue', 'form.data.value.form.basis', 'its basis'],
    [
      'pages/StatutoryForms.vue',
      't(`forms.hiddenChart.',
      'the hidden-chart intro',
    ],
    [
      'pages/StatutoryForms.vue',
      'form.data.value.form.statusNote',
      'the source note',
    ],
    ['pages/StatutoryForms.vue', 'readingText(r)', 'a reading'],
    [
      'pages/StatutoryForms.vue',
      "t('forms.interim.indeterminate'",
      'the dash’s reason',
    ],
    ['pages/StatutoryForms.vue', "t('forms.tt132NotPrinted'", 'the TT132 note'],
    ['pages/StatutoryForms.vue', 'filingWords(', 'the filing line'],
  ];
  for (const [file, expr, what] of spots) {
    const s = fs
      .readFileSync(path.join(src, file), 'utf8')
      .replace(/\s+/g, ' ');
    t.ok(
      s.includes(`<WholeText :text="${expr}`) ||
        s.includes(`<WholeText :text=" ${expr}`),
      `${file}: ${what}`
    );
  }
  const card = fs.readFileSync(
    path.join(src, 'components/HouseholdReturnsCard.vue'),
    'utf8'
  );
  t.ok(
    /class="[^"]*\bhh-ret-bank\b[^"]*"\s+role="table"\s+data-test="household-returns-bank-table"/.test(
      card
    ) && /\.hh-ret-bank thead th \{\s*overflow-wrap: break-word;/.test(card),
    'the bank list’s headings: whole words (“Account (ledger)”), as 01/CNKD’s'
  );
  t.end();
});
