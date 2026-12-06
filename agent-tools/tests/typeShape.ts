/**
 * A type's shape as the TypeScript checker sees it, and a walk of a runtime
 * answer against it, both ways: no key the type lacks, at any depth; every
 * required key present; each value of its type; null only where the type
 * allows it (#72/#77, lead r141; after verifier-2's core-verify2 r49 probe).
 *
 * The compile-time pin (statements.ts' `Pinned`) can't see past a helper
 * that declares its return type (`lineOut`, `flow`, `accountLine`): what
 * the helper builds may carry a key its type lacks. This reads what really
 * goes out.
 */
import path from 'path';
import ts from 'typescript';

export type Shape =
  | { k: 'any' }
  | { k: 'null' }
  | { k: 'prim'; t: 'string' | 'number' | 'boolean' }
  | { k: 'lit'; v: (string | number)[] }
  | { k: 'arr'; el: Shape }
  | { k: 'union'; of: Shape[] }
  | {
      k: 'obj';
      name: string;
      props: Record<string, { opt: boolean; s: Shape }>;
      index: Shape | null;
    };

const ROOT = path.resolve(__dirname, '..', '..');
let program: ts.Program | null = null;

function prog(file: string): ts.Program {
  if (program) return program;
  const cfg = ts.readConfigFile(path.join(ROOT, 'tsconfig.json'), (f) =>
    ts.sys.readFile(f)
  );
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
  program = ts.createProgram([path.join(ROOT, file)], {
    ...parsed.options,
    noEmit: true,
  });
  return program;
}

/** The shape of `name`, exported (or re-exported) by `file` (repo-relative). */
export function shapeOfExport(file: string, name: string): Shape {
  const p = prog(file);
  const checker = p.getTypeChecker();
  const sf = p.getSourceFile(path.join(ROOT, file));
  if (!sf) throw new Error(`no source ${file}`);
  const mod = checker.getSymbolAtLocation(sf);
  if (!mod) throw new Error(`${file} is no module`);
  let sym = checker.getExportsOfModule(mod).find((x) => x.name === name);
  if (!sym) throw new Error(`no export ${name} in ${file}`);
  if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
  return toShape(checker, checker.getDeclaredTypeOfSymbol(sym), 0);
}

/**
 * A property's type. TypeScript 4.6 has the checker's getTypeOfSymbol at
 * runtime but not in its .d.ts; it resolves the properties Omit and other
 * mapped types make, which have no declaration of their own.
 */
function typeOfSymbol(c: ts.TypeChecker, p: ts.Symbol): ts.Type {
  if ('getTypeOfSymbol' in c) {
    return (
      c as unknown as { getTypeOfSymbol(s: ts.Symbol): ts.Type }
    ).getTypeOfSymbol(p);
  }
  const decl = p.valueDeclaration ?? p.declarations?.[0];
  if (!decl) throw new Error(`no type for ${p.name}`);
  return c.getTypeOfSymbolAtLocation(p, decl);
}

function toShape(c: ts.TypeChecker, t: ts.Type, depth: number): Shape {
  if (depth > 16) return { k: 'any' };
  const f = t.flags;
  if (f & ts.TypeFlags.Any || f & ts.TypeFlags.Unknown) return { k: 'any' };
  if (f & ts.TypeFlags.Null) return { k: 'null' };
  if (f & ts.TypeFlags.String) return { k: 'prim', t: 'string' };
  if (f & ts.TypeFlags.Number) return { k: 'prim', t: 'number' };
  if (f & ts.TypeFlags.Boolean || f & ts.TypeFlags.BooleanLiteral) {
    return { k: 'prim', t: 'boolean' };
  }
  if (f & ts.TypeFlags.StringLiteral) {
    return { k: 'lit', v: [(t as ts.StringLiteralType).value] };
  }
  if (f & ts.TypeFlags.NumberLiteral) {
    return { k: 'lit', v: [(t as ts.NumberLiteralType).value] };
  }
  if (t.isUnion()) {
    const parts = t.types
      .filter((x) => !(x.flags & ts.TypeFlags.Undefined))
      .map((x) => toShape(c, x, depth + 1));
    const lits = parts.filter((x) => x.k === 'lit') as {
      k: 'lit';
      v: (string | number)[];
    }[];
    const merged: Shape[] = parts.filter((x) => x.k !== 'lit');
    if (lits.length) merged.push({ k: 'lit', v: lits.flatMap((x) => x.v) });
    // boolean is true | false: both read as the primitive boolean.
    const once = merged.filter(
      (x, i) =>
        !(
          x.k === 'prim' &&
          merged.findIndex((y) => y.k === 'prim' && y.t === x.t) !== i
        )
    );
    return once.length === 1 ? once[0] : { k: 'union', of: once };
  }
  const sym = t.getSymbol();
  if (sym && (sym.name === 'Array' || sym.name === 'ReadonlyArray')) {
    const args = c.getTypeArguments(t as ts.TypeReference);
    return {
      k: 'arr',
      el: args.length ? toShape(c, args[0], depth + 1) : { k: 'any' },
    };
  }
  if (f & ts.TypeFlags.Object || t.isIntersection()) {
    const props: Record<string, { opt: boolean; s: Shape }> = {};
    for (const p of c.getPropertiesOfType(t)) {
      props[p.name] = {
        opt: Boolean(p.flags & ts.SymbolFlags.Optional),
        s: toShape(c, typeOfSymbol(c, p), depth + 1),
      };
    }
    const idx = c.getIndexInfoOfType(t, ts.IndexKind.String);
    return {
      k: 'obj',
      name: c.typeToString(t),
      props,
      index: idx ? toShape(c, idx.type, depth + 1) : null,
    };
  }
  return { k: 'any' };
}

/** How many nodes of a shape are `any` (a walk through them checks nothing). */
export function anyNodes(s: Shape): number {
  switch (s.k) {
    case 'any':
      return 1;
    case 'arr':
      return anyNodes(s.el);
    case 'union':
      return s.of.reduce((n, o) => n + anyNodes(o), 0);
    case 'obj':
      return (
        Object.values(s.props).reduce((n, p) => n + anyNodes(p.s), 0) +
        (s.index ? anyNodes(s.index) : 0)
      );
    default:
      return 0;
  }
}

/**
 * What a walk reached, by path: the objects it visited, the optional keys
 * of those objects, and the optional keys it saw present.
 */
export interface Coverage {
  objects: Set<string>;
  optional: Set<string>;
  seen: Set<string>;
}

export const coverage = (): Coverage => ({
  objects: new Set(),
  optional: new Set(),
  seen: new Set(),
});

/** Walks `v` against `s`; each mismatch goes to `errs` with its path. */
export function check(
  v: unknown,
  s: Shape,
  p: string,
  errs: string[],
  cov?: Coverage
): void {
  switch (s.k) {
    case 'any':
      return;
    case 'null':
      if (v !== null) errs.push(`${p}: expected null, got ${typeof v}`);
      return;
    case 'prim':
      if (typeof v !== s.t) {
        errs.push(
          `${p}: expected ${s.t}, got ${v === null ? 'null' : typeof v}`
        );
      }
      return;
    case 'lit':
      if (!s.v.includes(v as string)) {
        errs.push(`${p}: ${JSON.stringify(v)} not in ${JSON.stringify(s.v)}`);
      }
      return;
    case 'arr':
      if (!Array.isArray(v)) {
        errs.push(`${p}: expected an array`);
        return;
      }
      v.forEach((x) => check(x, s.el, `${p}[]`, errs, cov));
      return;
    case 'union': {
      // A member that fits leaves no error; a union of objects fails with
      // each member's first reason.
      const tries = s.of.map((o) => {
        const e: string[] = [];
        check(v, o, p, e, cov);
        return e;
      });
      if (!tries.some((e) => e.length === 0)) {
        errs.push(
          `${p}: matches no member (${tries.map((e) => e[0]).join(' | ')})`
        );
      }
      return;
    }
    case 'obj': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) {
        errs.push(
          `${p}: expected an object (${s.name}), got ${
            v === null ? 'null' : Array.isArray(v) ? 'an array' : typeof v
          }`
        );
        return;
      }
      cov?.objects.add(p);
      const o = v as Record<string, unknown>;
      for (const k of Object.keys(o)) {
        if (k in s.props) continue;
        if (s.index) check(o[k], s.index, `${p}.${k}`, errs, cov);
        else errs.push(`${p}.${k}: a key the type lacks (${s.name})`);
      }
      for (const [k, d] of Object.entries(s.props)) {
        if (d.opt) cov?.optional.add(`${p}.${k}`);
        if (!(k in o) || o[k] === undefined) {
          if (!d.opt) errs.push(`${p}.${k}: missing (the type requires it)`);
          continue;
        }
        if (d.opt) cov?.seen.add(`${p}.${k}`);
        check(o[k], d.s, `${p}.${k}`, errs, cov);
      }
      return;
    }
  }
}

/**
 * Every object a shape describes, by the path `check` gives it (an array's
 * element as `[]`), whether or not an answer reaches it. Compared with a
 * walk's `Coverage.objects`, it says which parts of a type no answer gave:
 * an empty array's element, an absent optional object, a null where the
 * type also allows an object (verifier-2's r111 note 1 and r112 note 1,
 * lead r145/r146). Objects of required keys only count as much as any.
 */
export function objectPathsOf(s: Shape, p: string, out = new Set<string>()) {
  if (s.k === 'arr') objectPathsOf(s.el, `${p}[]`, out);
  else if (s.k === 'union') for (const o of s.of) objectPathsOf(o, p, out);
  else if (s.k === 'obj') {
    out.add(p);
    for (const [k, d] of Object.entries(s.props)) {
      objectPathsOf(d.s, `${p}.${k}`, out);
    }
    // `check` walks an index signature's values under their own keys, so
    // an object there would read as never reached: none of the statement
    // types has one today, and one added would show here.
    if (s.index) objectPathsOf(s.index, `${p}.*`, out);
  }
  return out;
}
