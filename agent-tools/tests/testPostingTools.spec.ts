/**
 * #46 (agent-dev r85 note 2, lead tools-task r49 item 2a): which code
 * posts, held to the code rather than to a list of names.
 *
 * Posting goes through the approval core, which since #46 P3 verifies a
 * decision with its own company's approver token (core-dev-2's e171843e).
 * A new tool that posts as a side effect would still be a new way in to
 * that core, so it should be looked at, not found later. This spec reads
 * the code with the TypeScript checker and follows calls from each tool's
 * `run`, through the project's own functions and methods, to the postings:
 * - `submit` / `cancel` on a document (Doc's, or a model's override);
 * - postApprovedBatch, postUiApproval, postUiBatch;
 * - signing: decideApproval, decideBatch (agent-dev r89 note 2). No tool
 *   may reach these: agents never approve.
 * The tools that reach one must be exactly POSTING_TOOLS below. Outside the
 * tools, the functions that post directly are a known list (the approver's
 * routes and the dev-only import trace); a new one fails here so that it is
 * looked at.
 *
 * (Until P3 the list was also the posting block's: invokeAgentTool refused
 * these tools for any company but main.)
 *
 * A reference counts as a call (verifier-2 r47 note 1): `d.submit` taken
 * as a value or bound, `d['submit']`, a posting function passed along.
 * What it can't follow: a value typed `any`, a computed property name, or
 * a table of functions. The tools call the core directly, and the three
 * posting tools are found, which shows the walk works.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import ts from 'typescript';
import { AGENT_TOOLS } from '../registry';

/** The tools that post (or reverse) a document. */
const POSTING_TOOLS = ['submit_document', 'submit_batch', 'cancel_document'];

const root = path.resolve(__dirname, '..', '..');
const rel = (f: string) => path.relative(root, f).split(path.sep).join('/');
const SINK_FUNCTIONS = new Set([
  'postApprovedBatch',
  'postUiApproval',
  'postUiBatch',
  // Signing (agent-dev r89 note 2): a decision is signed with the company's
  // approver token here; a new path to it is looked at the same way.
  'decideApproval',
  'decideBatch',
]);

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory())
      return e.name === 'tests' || e.name === 'node_modules' ? [] : sources(p);
    return /\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name) ? [p] : [];
  });
}

function program(): ts.Program {
  const config = ts.getParsedCommandLineOfConfigFile(
    path.join(root, 'tsconfig.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
  );
  if (!config) throw new Error('tsconfig.json not read');
  return ts.createProgram(
    [
      ...sources(path.join(root, 'agent-tools')),
      ...sources(path.join(root, 'server')),
    ],
    config.options
  );
}

const prog = program();
const checker = prog.getTypeChecker();
const ours = (sf: ts.SourceFile) =>
  !sf.isDeclarationFile && !sf.fileName.includes('/node_modules/');

/** The posting a declaration is, if it is one. */
function sinkOf(decl: ts.Declaration): string | null {
  const named = decl as ts.NamedDeclaration;
  const name = named.name && ts.isIdentifier(named.name) ? named.name.text : '';
  if ((name === 'submit' || name === 'cancel') && ts.isMethodDeclaration(decl))
    return `${rel(decl.getSourceFile().fileName)}:${name}`;
  return SINK_FUNCTIONS.has(name) ? name : null;
}

/** What a call can run: its callee's declarations. */
function calleesOf(
  call: ts.CallExpression | ts.NewExpression
): ts.Declaration[] {
  return declarationsAt(
    ts.isPropertyAccessExpression(call.expression)
      ? call.expression.name
      : call.expression
  );
}

function declarationsAt(at: ts.Node): ts.Declaration[] {
  let symbol = checker.getSymbolAtLocation(at);
  if (!symbol) return [];
  if (symbol.flags & ts.SymbolFlags.Alias)
    symbol = checker.getAliasedSymbol(symbol);
  return symbol.declarations ?? [];
}

/**
 * verifier-2 r47 note 1: a posting reached without a direct call, by a
 * reference to it: `d.submit` as a value (`.bind`, `const post = d.submit`),
 * `d['submit']`, or a posting function passed along. Any such reference
 * counts as reaching it (safe: it over-blocks, never under-blocks).
 */
function sinksReferenced(n: ts.Node): string[] {
  let at: ts.Node | null = null;
  if (ts.isPropertyAccessExpression(n)) at = n.name;
  else if (
    ts.isElementAccessExpression(n) &&
    ts.isStringLiteralLike(n.argumentExpression)
  ) {
    const prop = checker
      .getTypeAtLocation(n.expression)
      .getProperty(n.argumentExpression.text);
    return (prop?.declarations ?? []).flatMap((d) => sinkOf(d) ?? []);
  } else if (
    ts.isIdentifier(n) &&
    !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) &&
    !((n.parent as ts.NamedDeclaration).name === n) &&
    !ts.isImportSpecifier(n.parent) &&
    !ts.isExportSpecifier(n.parent) &&
    !ts.isImportClause(n.parent)
  )
    at = n;
  return at ? declarationsAt(at).flatMap((d) => sinkOf(d) ?? []) : [];
}

/** A declaration's function with a body in this project, if it has one. */
function bodyOf(decl: ts.Node): ts.SignatureDeclaration | null {
  let fn: ts.Node = decl;
  if (ts.isVariableDeclaration(decl) && decl.initializer) fn = decl.initializer;
  if (!ts.isFunctionLike(fn) || !ours(fn.getSourceFile())) return null;
  return (fn as ts.FunctionLikeDeclaration).body
    ? (fn as ts.SignatureDeclaration)
    : null;
}

/** Each project function, with the calls made to it (for its parameters). */
const callsTo = new Map<ts.Node, (ts.CallExpression | ts.NewExpression)[]>();
for (const sf of prog.getSourceFiles()) {
  if (!ours(sf)) continue;
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) || ts.isNewExpression(n))
      for (const d of calleesOf(n)) {
        const fn = bodyOf(d);
        if (fn) callsTo.set(fn, [...(callsTo.get(fn) ?? []), n]);
      }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

/** A function value: an argument as written, and what its own parameters were bound to there. */
type Closure = { node: ts.Node; env: Bindings };
type Bindings = Map<ts.ParameterDeclaration, Closure[]>;

/** What every call of a parameter's function passes for it. */
function argumentsFor(param: ts.ParameterDeclaration): Closure[] {
  const fn = param.parent;
  const at = fn.parameters.indexOf(param);
  return (callsTo.get(fn) ?? []).flatMap((c) => {
    const arg = c.arguments?.[at];
    return arg ? [{ node: arg, env: new Map() }] : [];
  });
}

const ids = new Map<ts.Node, number>();
const idOf = (n: ts.Node) => {
  if (!ids.has(n)) ids.set(n, ids.size + 1);
  return ids.get(n)!;
};
const keyOf = (fn: ts.Node, env: Bindings) =>
  [
    idOf(fn),
    ...[...env]
      .map(([p, cs]) => `${idOf(p)}=${cs.map((c) => idOf(c.node)).join('+')}`)
      .sort(),
  ].join(' ');

const reached = new Map<string, Set<string>>();
/** Tarjan's walk: the keys being walked, with their order, and their sets so far. */
const onStack = new Map<string, number>();
const stack: { key: string; mine: Set<string> }[] = [];
let order = 0;
/**
 * Each cycle the walk closed, its members' own sets (verifier-2 r127 S4-3,
 * agent r203): the guard below checks every member keeps the union.
 */
const components: { key: string; mine: Set<string> }[][] = [];

/**
 * The postings a function reaches, through the functions it calls.
 * - A call into a project function binds the function values it passes
 *   to the callee's parameters, so a shared helper's callback
 *   (`helper(..., () => ...)`) is followed only for the call that passed
 *   it, with the bindings it was written under.
 * - A parameter called with nothing bound for it (a factory's tool calling
 *   the function the factory was made with) follows what every call of the
 *   factory passes for it.
 * Each (function, bindings) is walked once across all the tools (brief 10
 * H3a, agent r194): functions calling each other in a cycle reach the
 * same postings, so when the cycle's first function finishes, every
 * function in it keeps the union (Tarjan's strongly connected components).
 * Before, a walk cut by a cycle kept nothing and was walked again from
 * every tool, 98 s of the spec's 102. Returns the lowest order the walk
 * reached back to (Infinity when it is finished).
 */
function reach(fn: ts.Node, env: Bindings, out: Set<string>): number {
  const key = keyOf(fn, env);
  const known = reached.get(key);
  if (known) {
    for (const s of known) out.add(s);
    return Infinity;
  }
  const open = onStack.get(key);
  if (open !== undefined) return open;
  const index = order++;
  onStack.set(key, index);
  const mine = new Set<string>();
  stack.push({ key, mine });
  let low = index;
  const into = (target: ts.Node, with_: Bindings) => {
    low = Math.min(low, reach(target, with_, mine));
  };
  const callParameter = (p: ts.ParameterDeclaration, here: Bindings) => {
    for (const c of here.get(p) ?? argumentsFor(p)) invoke(c);
  };
  const invoke = (c: Closure) => {
    if (ts.isFunctionLike(c.node)) return into(c.node, c.env);
    const at = ts.isPropertyAccessExpression(c.node) ? c.node.name : c.node;
    for (const d of declarationsAt(at)) {
      const sink = sinkOf(d);
      if (sink) mine.add(sink);
      else if (ts.isParameter(d)) callParameter(d, c.env);
      else {
        const body = bodyOf(d);
        if (body) into(body, new Map());
      }
    }
  };
  const visit = (n: ts.Node) => {
    for (const sink of sinksReferenced(n)) mine.add(sink);
    if (ts.isCallExpression(n) || ts.isNewExpression(n))
      for (const d of calleesOf(n)) {
        const sink = sinkOf(d);
        if (sink) mine.add(sink);
        else if (ts.isParameter(d)) callParameter(d, env);
        else {
          const body = bodyOf(d);
          if (!body) continue;
          const next: Bindings = new Map();
          body.parameters.forEach((p, i) => {
            const arg = n.arguments?.[i];
            if (
              !arg ||
              !(
                ts.isFunctionLike(arg) ||
                ts.isIdentifier(arg) ||
                ts.isPropertyAccessExpression(arg)
              )
            )
              return;
            const passed = ts.isIdentifier(arg)
              ? declarationsAt(arg).find(ts.isParameter)
              : undefined;
            next.set(
              p,
              passed && env.has(passed)
                ? env.get(passed)!
                : [{ node: arg, env }]
            );
          });
          into(body, next);
        }
      }
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(fn, visit);
  if (low === index) {
    // The cycle's first function: all of it reaches the same postings.
    const members: { key: string; mine: Set<string> }[] = [];
    let m;
    do {
      m = stack.pop()!;
      members.push(m);
    } while (m.key !== key);
    const all = new Set(members.flatMap((x) => [...x.mine]));
    if (members.length > 1)
      components.push(
        members.map((x) => ({ key: x.key, mine: new Set(x.mine) }))
      );
    for (const x of members) {
      onStack.delete(x.key);
      reached.set(x.key, all);
    }
    for (const s of all) out.add(s);
  } else for (const s of mine) out.add(s);
  return low;
}

const reachOf = (fn: ts.Node) => {
  const out = new Set<string>();
  reach(fn, new Map(), out);
  return out;
};

/**
 * The names a tool's `name` can be: the literal types of the expression
 * (a literal, a constant, a conditional between literals), or, for a
 * factory's parameter, what each call of the factory passes. Null if
 * neither tells.
 */
function namesOf(expr: ts.Expression): string[] | null {
  const type = checker.getTypeAtLocation(expr);
  const parts = type.isUnion() ? type.types : [type];
  if (parts.every((p) => p.isStringLiteral()))
    return parts.map((p) => (p as ts.StringLiteralType).value);
  if (ts.isIdentifier(expr)) {
    const param = declarationsAt(expr).find(ts.isParameter);
    if (param) {
      const names = argumentsFor(param).map((a) =>
        namesOf(a.node as ts.Expression)
      );
      if (names.length && names.every((n) => n))
        return names.flat() as string[];
    }
  }
  return null;
}

/** `{ name, ... }` in a factory: the parameter's arguments. */
function namesOfShorthand(
  prop: ts.ShorthandPropertyAssignment
): string[] | null {
  const value = checker.getShorthandAssignmentValueSymbol(prop);
  const param = value?.declarations?.find(ts.isParameter);
  if (!param) return null;
  const names = argumentsFor(param).map((a) =>
    namesOf(a.node as ts.Expression)
  );
  return names.length && names.every((n) => n)
    ? (names.flat() as string[])
    : null;
}

type Definition = { where: string; names: string[] | null; run: ts.Node };

/** Every tool definition in agent-tools: an object with `name`, `kind` and a `run` function. */
function toolDefinitions(): Definition[] {
  const defs: Definition[] = [];
  for (const sf of prog.getSourceFiles()) {
    if (!ours(sf) || !rel(sf.fileName).startsWith('agent-tools/')) continue;
    const visit = (n: ts.Node) => {
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (key: string) =>
          n.properties.find(
            (p) => p.name && ts.isIdentifier(p.name) && p.name.text === key
          );
        const name = prop('name');
        const run = prop('run');
        const runFn =
          run && (ts.isPropertyAssignment(run) ? run.initializer : run);
        if (name && runFn && ts.isFunctionLike(runFn) && prop('kind')) {
          const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
          defs.push({
            where: `${rel(sf.fileName)}:${line + 1}`,
            names: ts.isPropertyAssignment(name)
              ? namesOf(name.initializer)
              : ts.isShorthandPropertyAssignment(name)
              ? namesOfShorthand(name)
              : null,
            run: runFn,
          });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return defs;
}

const definitions = toolDefinitions();

test('#46: every registered tool is read here', (t) => {
  const unnamed = definitions.filter((d) => !d.names).map((d) => d.where);
  t.deepEqual(unnamed, [], "each tool definition's name is known");
  const found = new Set(definitions.flatMap((d) => d.names ?? []));
  const missing = Object.keys(AGENT_TOOLS).filter((name) => !found.has(name));
  t.deepEqual(
    missing,
    [],
    'each tool in the registry has its definition found in the code'
  );
  t.end();
});

test('#46 (agent-dev r85 note 2): the tools that reach a posting are exactly POSTING_TOOLS', (t) => {
  const registered = new Set(Object.keys(AGENT_TOOLS));
  const posting: Record<string, string[]> = {};
  for (const d of definitions) {
    const sinks = [...reachOf(d.run)].sort();
    if (sinks.length)
      for (const name of d.names ?? [])
        if (registered.has(name)) posting[name] = sinks;
  }
  t.deepEqual(
    Object.keys(posting).sort(),
    [...POSTING_TOOLS].sort(),
    `posting tools found: ${JSON.stringify(posting)}`
  );
  t.ok(
    ['submit_document', 'cancel_document', 'submit_batch'].every(
      (n) => posting[n]
    ),
    'the walk finds the three known posting tools'
  );
  const signing = Object.entries(posting).filter(([, sinks]) =>
    sinks.some((x) => x === 'decideApproval' || x === 'decideBatch')
  );
  t.deepEqual(
    signing,
    [],
    'no tool reaches decideApproval or decideBatch: agents never approve'
  );
  t.end();
});

test('#46: outside the tools, the functions that post directly are the known ones', (t) => {
  const runs = new Set(definitions.map((d) => d.run));
  const direct = new Set<string>();
  for (const sf of prog.getSourceFiles()) {
    const file = rel(sf.fileName);
    if (!ours(sf) || !/^(agent-tools|server)\//.test(file)) continue;
    const visit = (n: ts.Node, owner: string | null) => {
      if (runs.has(n)) return; // a tool's run: the test above
      if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name)
        owner = `${file}:${n.name.getText()}`;
      else if (
        ts.isVariableDeclaration(n) &&
        n.initializer &&
        ts.isFunctionLike(n.initializer)
      )
        owner = `${file}:${n.name.getText()}`;
      for (const sink of sinksReferenced(n))
        direct.add(`${owner ?? file} -> ${sink}`);
      ts.forEachChild(n, (c) => visit(c, owner));
    };
    visit(sf, null);
  }
  t.deepEqual(
    [...direct].sort(),
    [
      // The approver's routes: `post` only (approverHttp's
      // handleApprovalsRequest), for the request's own company.
      'agent-tools/approverHttp.ts:handleApprovalsRequest -> decideApproval',
      'agent-tools/approverHttp.ts:handleApprovalsRequest -> postUiApproval',
      'agent-tools/approverHttp.ts:handleBatch -> decideBatch',
      'agent-tools/approverHttp.ts:handleBatch -> postUiBatch',
      'agent-tools/approverPost.ts:postUiBatch -> postApprovedBatch',
      // Approving on a person's own device: the same decision, and it needs
      // the passkey's signature first (issue 360). It posts nothing itself.
      'agent-tools/passkeyDecisions.ts:finishDecision -> decideApproval',
      'agent-tools/passkeyDecisions.ts:finishDecision -> decideBatch',
      // Trying what is being approved, then undoing it (issue 259).
      'agent-tools/postingTrial.ts:post -> postApprovedBatch',
      // cancel_document's one way to cancel, which approving also tries (issue 328).
      'agent-tools/tools/invoices.ts:cancelChecked -> fyo/model/doc.ts:cancel',
      'agent-tools/tools/invoices.ts:submitChecked -> fyo/model/doc.ts:submit',
      // Customs papers (issue 403) post nothing. A person's approval makes them
      // stand, or cancels them, in its own transaction; no tool reaches it.
      'agent-tools/vat/customsApproval.ts:carryOut -> fyo/model/doc.ts:cancel',
      'agent-tools/vat/customsApproval.ts:carryOut -> fyo/model/doc.ts:submit',
      // `yarn server:trace`, a dev check on a temp company; no route.
      'server/tools/importTrace.ts:exercise -> decideApproval',
      'server/tools/importTrace.ts:exercise -> models/Transactional/Transactional.ts:submit',
    ],
    'a new function that posts is looked at before it is added here'
  );
  t.end();
});

test("#46 (verifier-2 r127 S4-3): each function in a cycle keeps the cycle's union", (t) => {
  for (const d of definitions) reachOf(d.run);
  const lost = components.flatMap((members) => {
    const all = new Set(members.flatMap((x) => [...x.mine]));
    return members
      .filter((x) => {
        const kept = reached.get(x.key) ?? new Set<string>();
        return kept.size !== all.size || [...all].some((v) => !kept.has(v));
      })
      .map((x) => x.key);
  });
  t.deepEqual(lost, [], 'no member of a cycle keeps less than the union');
  // Today (agent r203) the walk closes 33 cycles, and in each the members
  // already reach the same postings on their own, so a walk keeping only
  // a member's own set gives the same answers: the guard is for the first
  // cycle where that stops being true.
  t.end();
});
