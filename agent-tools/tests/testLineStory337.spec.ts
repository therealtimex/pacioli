/**
 * Issue 337: which units a debit note swaps, told from what happened to a
 * receipt's units (noteLines.ts). Units only, no books: each case is one rule
 * that random histories meet too seldom.
 */
import test from 'tape';
import type { UnitEvent } from 'models/inventory/billParts';
import type { UnitsAt } from 'models/inventory/valuation';
import { LineStory } from 'models/inventory/noteLines';
import type { LineSwap } from 'models/inventory/noteLines';

/**
 * `in3`, `sold3`, `use3`, `move3`: units; `back2@4`: brought back from the
 * sale that is step 4; `send1/2/3`: to the supplier, noted, not billed and
 * billed; `bill2+1:3`: its lines, and its units; `off2`: noted when gone;
 * `note2/0`: of each line of all bills; `late2/0`: the same when all of them
 * were gone. The step's number is its name.
 */
function tell(steps: string) {
  const story = new LineStory((a, b) => a === b, 1);
  const out: string[] = [];
  const say = (swaps: LineSwap[]) => {
    for (const s of swaps) {
      const at = [
        ...[...s.placed.stock].map(([, x]) => runsText(x.runs)),
        ...[...s.placed.gone].map(([to, x]) => `${x.units} ${to}`),
      ];
      const less = s.isGone ? ' without a part' : '';
      out.push(`${s.units} of ${s.from} for ${s.to}${less}: ${at.join(', ')}`);
    }
  };
  for (const [i, step] of steps.split(' ').entries()) {
    const [, kind, rest] = /^([a-z]+)(.*)$/.exec(step)!;
    const n = rest.split(/[/+:@]/).map(Number);
    const place = 'A';
    const events: UnitEvent[] = [];
    if (kind === 'in') events.push({ kind, place, units: n[0], price: 1 });
    else if (kind === 'sold' || kind === 'use')
      events.push({ kind: 'out', place, units: n[0], to: kind, by: `${i}` });
    else if (kind === 'move')
      events.push({ kind, place, units: n[0], to: 'B' });
    else if (kind === 'back')
      events.push({
        kind,
        place,
        units: n[0],
        from: 'sold',
        by: `${n[1]}`,
        with: `${i}`,
      });
    else if (kind === 'send') {
      const from = { place, apart: true };
      events.push(
        { kind: 'billedBack', units: n[0], noted: true, ...from },
        { kind: 'returned', units: n[1], ...from },
        { kind: 'billedBack', units: n[2], ...from }
      );
    } else if (kind === 'bill') {
      const units = n.pop()!;
      const lines = n.map((u, k) => ({ row: `${k}`, units: u }));
      events.push({
        kind,
        units,
        asked: n.reduce((a, u) => a + u, 0),
        of: step,
        ...(n.length > 1 ? { lines } : {}),
      });
    } else if (kind === 'off')
      events.push({
        kind: 'note',
        units: n[0],
        posted: { issued: new Map(), made: 0 },
      });
    else if (kind === 'note' || kind === 'late') {
      const noted = kind === 'late' ? { noted: 0 } : {};
      say(story.note(n.map((units, line) => ({ line, units, ...noted }))));
    }
    for (const e of events) {
      if (!story.add(e)) return { story, out: ['unknown'] };
      say(story.swaps);
    }
  }
  return { story, out };
}

/** Units, how many are behind them, and which step brought them back. */
const runsText = (runs: UnitsAt[] | null) =>
  runs
    ?.map((r) => `${r.units} before ${r.behind}${r.back ? ` @${r.back}` : ''}`)
    .join(' + ') ?? 'none';

test('of the units sold, the last to leave makes the swap', (t) => {
  // Units 1 to 3 are the second bill's. The first one's goes back; of those
  // that had left, unit 3 left last, and it is in stock again.
  const { out } = tell(
    'in3 in1 sold4 back1@2 bill1:1 bill3:3 send0/0/1 back1@2 note0/1'
  );
  t.deepEqual(out, ['1 of 0 for 1: 1 before 0 @7']);
  t.end();
});

test('units without a bill go back first, as the bills’ units have it', (t) => {
  // Unit 7 has no bill. Of 3, 4 and 5, which go too, one is of line 2.
  const { out } = tell('in3 in4 sold2 bill1+2+3:6 send0/1/3 note1/0/1');
  t.deepEqual(out, ['1 of 1 for 0: 1 sold']);
  t.deepEqual(tell('in3 in2 sold5 bill4:4 back4@2 send0/1/2').out, []);
  t.end();
});

test('a goods return names all its units, those without a bill first', (t) => {
  // The bill is for units 2 to 6. A customer brings back unit 1.
  const { story } = tell('in3 in3 sold1 bill3+2:5 back1@2');
  const noted = [{ behind: 1, units: 1 }];
  const { never, billed } = story.restAt('A', noted, 1, 2)!;
  t.equal(runsText(never), '1 before 0 @4', 'unit 1');
  t.equal(runsText(billed), '2 before 3', 'units 2 and 3');
  t.equal(story.restAt('A', noted, 1, 5), null, 'only four more are left');
  t.end();
});

test('units sold again in another order keep their line', (t) => {
  // Unit 3 comes back before unit 2, so it is sold again before it.
  const { story } = tell(
    'in2 in1 sold3 back1@2 back1@2 sold2 bill2+1:3 back1@5 note1/0'
  );
  t.equal(runsText(story.notedAt('A', 1)), '1 before 0 @7', 'unit 2');
  t.end();
});

test('units that customers brought back are counted apart', (t) => {
  const { story } = tell('in2 in2 sold1 back1@2 bill3:3');
  t.equal(runsText(story.runsOf(0).get('A')!), '2 before 0 + 1 before 0 @3');
  t.end();
});

test('goods that go back after the debit note go for what it named', (t) => {
  for (const [steps, right, why] of [
    ['note2/0 sold2 send2/0/0', [], 'of its line, not the first'],
    ['note2/2 sold3 send2/0/0 send2/0/0', [], 'each its own'],
    ['note2/0 sold7 send2/0/0', ['2 of 1 for 0: 2 sold'], 'none are left'],
    [
      'note0/2 note2/0 sold4 send2/0/0 send2/0/0',
      ['1 of 1 for 0: 1 sold'],
      'the last of its line',
    ],
    [
      'note2/0 move5 send2/0/0',
      ['2 of 1 for 0: 2 before 3'],
      'its own are at another place',
    ],
    ['sold5 note1/0 send0/0/1', ['1 of 1 for 0: 1 sold'], 'not noted'],
    [
      'sold10 late1/0 back1@3 send0/0/1',
      ['1 of 1 for 0 without a part: 1 sold'],
      'the note took the part off goods that were gone',
    ],
    [
      'sold5 note1/0 send1/0/1 note1/0',
      ['1 of 1 for 0: 1 sold', '1 of 1 for 0: 1 sold'],
      'one more than it named, which a second note names',
    ],
  ] as const)
    t.deepEqual(tell(`in5 in5 bill5+5:10 ${steps}`).out, right, why);
  t.end();
});

test('of two notes, the one for goods here says which go back', (t) => {
  // Unit 5, of line 1, is here again; the first note took a sold one.
  const { story } = tell('in5 in5 bill5+5:10 sold5 late1/0 back1@3 note0/1');
  t.equal(runsText(story.notedAt('A', 1)), '1 before 4', 'one of line 2');
  t.end();
});

test('a posted goods return says which units went', (t) => {
  // Without the note, as after its cancel, those of line 2 went all the same.
  const { story } = tell('in5 in5 bill5+5:10');
  const at = [{ behind: 3, units: 2 }];
  const back = {
    kind: 'billedBack',
    place: 'A',
    units: 2,
    noted: true,
  } as const;
  t.ok(story.add({ ...back, at }));
  t.deepEqual(story.note([{ line: 1, units: 2 }]), [], 'its own');
  t.end();
});

test('nothing is said where the units can’t be told', (t) => {
  for (const [steps, why] of [
    ['in3 in2 bill2+2:4 move5 bill1:1', 'units billed in part'],
    ['in2 in4 use3 bill2+1:3 send0/3/0', 'a part of two lines to pass on'],
    [
      'in3 in1 send0/2/0 sold2 bill2:2 off2 note2 back2@3 bill1+3:2',
      'a bill after a debit note, for less than its lines',
    ],
  ])
    t.deepEqual(tell(steps).out, ['unknown'], why);
  t.end();
});

test('a unit whose part went to others goes back before one with a part', (t) => {
  // Step 6 sent two, one with a part, and passed that on. Then two came back.
  const { story } = tell(
    'in4 in1 bill2+1:3 sold4 note0/1 back2@3 send1/2/0 back2@3 send0/0/1 note2/0'
  );
  t.equal(runsText(story.notedAt('A', 1)), '1 before 0 @7', 'that one is left');
  t.end();
});
