/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** With the clock stopped: all of it falls in one millisecond. */
export async function atOnce<T>(act: () => Promise<T>): Promise<T> {
  const Real = Date;
  const now = Real.now();
  class Stopped extends Real {
    constructor(...a: Any[]) {
      super(...((a.length ? a : [now]) as [number]));
    }
    static now() {
      return now;
    }
    static [Symbol.hasInstance](x: unknown) {
      return x instanceof Real;
    }
  }
  globalThis.Date = Stopped as DateConstructor;
  try {
    return await act();
  } finally {
    globalThis.Date = Real;
  }
}
