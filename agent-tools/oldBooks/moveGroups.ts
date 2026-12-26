/**
 * Issue 309: the codes that an import joined, by what it put where: 441 and
 * 466 on 4118 are one group. A comparison of a later period judges each group
 * by itself (./comparePeriod.ts).
 */
import type { Move } from './compareOpening';

export interface MoveGroup {
  /** Where the first of its moves went comes first. */
  codes: string[];
  /** Each pair of codes once: a balance kept by party moves party by party. */
  moves: Move[];
}

export function moveGroups(moves: Move[]): MoveGroup[] {
  const pairs = new Map<string, Move>();
  for (const m of moves) {
    if (m.from === m.to) continue;
    const key = `${m.from} ${m.to} ${m.amount === null ? 'all' : 'part'}`;
    const was = pairs.get(key)?.amount;
    pairs.set(key, {
      ...m,
      amount: m.amount === null ? null : (was ?? BigInt(0)) + m.amount,
    });
  }
  let out: MoveGroup[] = [];
  for (const m of pairs.values()) {
    const its = out.filter(
      (g) => g.codes.includes(m.from) || g.codes.includes(m.to)
    );
    out = [
      ...out.filter((g) => !its.includes(g)),
      {
        codes: [...new Set([...its.flatMap((g) => g.codes), m.to, m.from])],
        moves: [...its.flatMap((g) => g.moves), m],
      },
    ];
  }
  return out;
}
