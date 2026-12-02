/**
 * Pacioli (#54, lead r40): a spy for a process a spec launches (rta:check,
 * the Local App), preloaded with `node --require` (NODE_OPTIONS). It records
 * whether that process ever registers the test runner's server-company hook
 * (tests/harness/isolate.ts does, and only it), reads it (server/core.ts's
 * createServerFyo does, once per company), loads the books-sound check or
 * the harness, or calls the check. Each event is appended to
 * $PACIOLI_SPY_OUT at once, one JSON line, so a process that is killed
 * still leaves its record.
 *
 * Loading the check is not running it: rta:check imports tests/vietnam.ts
 * (VN_CHART), which imports tests/helpers.ts, which imports the check. So
 * the check's functions are wrapped as it loads, and a call is recorded.
 *
 * It changes nothing it watches: the hook reads as whatever was set, which
 * outside the test runner is nothing, and a wrapped function does what it
 * did.
 */
const fs = require('fs');
const Module = require('module');

const out = process.env.PACIOLI_SPY_OUT;
const note = (event) => {
  if (out) {
    fs.appendFileSync(
      out,
      `${JSON.stringify({ pid: process.pid, ...event })}\n`
    );
  }
};

const key = Symbol.for('pacioli.test.serverCompany');
let value = globalThis[key];
Object.defineProperty(globalThis, key, {
  configurable: true,
  get() {
    note({ event: 'read', hook: typeof value });
    return value;
  },
  set(v) {
    value = v;
    note({ event: 'registered', hook: typeof v });
  },
});

const watched = /[\\/]tests[\\/](booksSound|harness[\\/]isolate)\.[cm]?[jt]s$/;
const check = /[\\/]tests[\\/]booksSound\.[cm]?[jt]s$/;
const wrapped = new WeakSet();
const load = Module._load;
Module._load = function (request, parent, isMain) {
  let file = '';
  if (/booksSound|isolate/.test(String(request))) {
    try {
      file = Module._resolveFilename(request, parent, isMain);
    } catch {
      // not resolvable: not ours
    }
  }
  const loaded = load.apply(this, arguments);
  if (watched.test(file)) {
    note({ event: 'loaded', file });
  }
  if (check.test(file) && loaded && !wrapped.has(loaded)) {
    wrapped.add(loaded);
    for (const name of Object.keys(loaded)) {
      const fn = loaded[name];
      if (typeof fn !== 'function' || /^[A-Z]/.test(name)) continue;
      try {
        loaded[name] = function (...args) {
          note({ event: 'called', fn: name });
          return fn.apply(this, args);
        };
      } catch {
        note({ event: 'unwrapped', fn: name });
      }
    }
  }
  return loaded;
};
