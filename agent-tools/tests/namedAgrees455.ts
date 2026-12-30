/**
 * Issue 455, for every history that the shared companies make: what a return
 * says beside [37] and [38] is what its notices say in words, read here from
 * the English sentences and not from what they carry.
 */

/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/restrict-template-expressions, @typescript-eslint/restrict-plus-operands */
import assert from 'assert';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Line = '37' | '38';

/** What the reader is told to put on, or to ask about for, the return made. */
const ASKED = [
  /\[(3[78])\] of the return being made/g,
  // With its amount; without one it only says where such VAT goes.
  /\[(3[78])\] of the return for the period in which you found it: \d/g,
  /\[(3[78])\] of the return for the month or quarter in which/g,
  /(?:at most, in|belongs in) \[(3[78])\](?: of this return)?/g,
  /named [\d.]+ for \[(3[78])\] of the return for [^,]+, and [\d.]+ of it was filed there\.(?: By your answers.*?)? Look at/g,
  /named [\d.]+ for \[(3[78])\] of the return for [^,]+, and [\d.]+ of it was filed there\.(?: By your answers.*?)? That leaves/g,
  /recorded with that amount in \[(3[78])\]/g,
  /only the rest into \[(3[78])\] of a later return/g,
  /all of their VAT in \[(3[78])\]/g,
  /don’t file [^.]* in \[(3[78])\] again/g,
  /declared here, in \[(3[78])\]\. \[37\] isn't stated/g,
];
/** This one asks about [22], and its answer can come to be for either. */
const NO_LINE = /^FILED_22_NOT_CARRIED$/;

export function checkNamed(ret: Any): void {
  if (!ret?.issues || ret.form !== '01/GTGT') return;
  const named = (ret.namedFor ?? []) as {
    line: Line;
    amounts: { period: string; amount: string }[];
    undecided?: true;
  }[];
  const source = (id: string) =>
    ret.indicators.find((x: Any) => x.id === id)?.source as string | undefined;
  const words = (ret.issues as Any[]).map((i) => String(i.message)).join('\n');
  const asked = new Set<string>(
    ret.filed
      ? []
      : ASKED.flatMap((x) => [...words.matchAll(x)].map((m) => m[1]))
  );
  // No amount twice: never more than what the notice itself has for the period.
  for (const issue of ret.issues as Any[])
    for (const { period, favour, against } of issue.code === 'FILED_LATER'
      ? (issue.periods as Any[])
      : [])
      for (const [line, all] of [
        ['37', against],
        ['38', favour],
      ]) {
        const its = (issue.say as Any[]).filter(
          ({ on }) => on?.line === line && on.period === period && on.amount
        );
        // With a return not recorded, a filed one can have it: no amount.
        const p = (issue.periods as Any[]).find((x) => x.period === period);
        if (p.recordedAfter && !p.below33311)
          assert.equal(its.length, 0, `not known yet: ${issue.message}`);
        const sum = its.reduce((n, { on }) => n + Number(on.amount), 0);
        assert.ok(
          sum <= Number(all) + 0.001,
          `named twice: ${period} [${line}] ${sum} of ${all}: ${issue.message}`
        );
      }
  // What is left of an earlier return's part of the imports has its amount.
  for (const issue of ret.issues as Any[])
    if (issue.code === 'IMPORT_VAT_IN_22' && !ret.filed)
      for (const [, line, rest] of String(issue.message).matchAll(
        /for \[(3[78])\] of the return for [^,]+, and [\d.]+ of it was filed there\. Look at [^.]*? file the other ([\d.]*\d)/g
      )) {
        const its = named.find((x) => x.line === line)?.amounts ?? [];
        if (source(line) !== 'stated')
          assert.ok(
            its.some((x) => Number(x.amount) >= Number(rest)),
            `left, and without its amount: ${issue.message}`
          );
      }
  const open22 = (ret.issues as Any[]).some((i) => NO_LINE.test(i.code));
  for (const line of ['37', '38'] as const) {
    const one = named.find((x) => x.line === line);
    const at = `${ret.period} [${line}]: ${JSON.stringify(one)}\n${words}`;
    if (['stated', 'recorded'].includes(String(source(line)))) {
      assert.ok(!one, `stated, and still named: ${at}`);
      continue;
    }
    if (asked.has(line)) assert.ok(one, `asked for, and not named: ${at}`);
    if (one && !open22) assert.ok(asked.has(line), `not asked for: ${at}`);
    assert.equal(
      ret.notFilled.some((x: Any) => x.ids[0] === line),
      !one,
      `"not in the books: 0": ${at}`
    );
    if (one) assert.ok(one.undecided || one.amounts.length, `empty: ${at}`);
    // One sentence has the whole of a period's amount, or several add up.
    for (const { amount } of one?.amounts ?? [])
      assert.ok(Number(amount) > 0, `an amount: ${at}`);
  }
}
