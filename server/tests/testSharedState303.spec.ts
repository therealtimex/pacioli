/**
 * Issue 303: the acts of two companies now run side by side, so what a module
 * keeps for the whole process could mix them up. Each such variable is listed
 * here with why it can't. A new one fails this: key it by the company or the
 * file, or keep it by the `Fyo` (a WeakMap), and then list it.
 *
 * It sees a module's own `let`, and what starts there as an empty Map, Set,
 * array or object; not a class's static field, nor one filled at the start.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import test from 'tape';
import ts from 'typescript';

const root = path.resolve(__dirname, '..', '..');
const LISTED: [why: string, names: string[]][] = [
  [
    'its key has the company, or the path of its file',
    [
      'agent-tools/signInsBeside.ts read flushes',
      'agent-tools/whatif/snapshot.ts live',
      'agent-tools/writeQueue.ts queues having inLine since',
      'models/baseModels/Invoice/Invoice.ts postedDiscountingCache postedBasesCache postedWayCache postedLedgerWayCache discountPartsCache postedPointsRowCache postedLinesCache',
      'server/agentRefusals.ts held',
      'server/companies.ts refusedTokens',
      'server/companyFolders.ts broken brokenWhy archived agentKeys',
      'server/http.ts inFlight',
      'server/ledgerEndMemory.ts safelyAt unread',
      'server/workspaceBinding.ts bindings contests strays',
    ],
  ],
  [
    'its key is a random id made for one permit, one browser or one ticket',
    [
      'models/posting/ledgerGuard.ts issued writing',
      'server/ownerPasswordMay.ts confirmed',
      'server/users.ts prepared',
    ],
  ],
  [
    'it only counts up, for names that are used once, or to see a stop',
    [
      'agent-tools/booksCheck.ts stops',
      'agent-tools/credentialReads.ts readSeq',
      'backend/database/core.ts links',
      'models/auditRun.ts counter',
      'models/dbTransaction.ts counter',
      'models/posting/ledgerGuard.ts counter',
      'server/agentRefusals.ts writes',
    ],
  ],
  [
    'set once, by the server or a spec; asked for a company, it is told which',
    [
      'agent-tools/agentKeyAlways.ts memory',
      'agent-tools/approvalPages.ts running',
      'agent-tools/asking/note.ts memory',
      'agent-tools/companyContext.ts openCompanies openCompanyList',
      'agent-tools/companyCopy.ts memory',
      'agent-tools/einvoice/registry.ts installed',
      'agent-tools/keptSecrets.ts maker',
      'agent-tools/keptRules.ts memory',
      'agent-tools/lastRead.ts isKept',
      'agent-tools/ledgerEnd.ts memory',
      'agent-tools/passkeyMemory.ts memory',
      'agent-tools/print/pdfEngine.ts engine',
      'agent-tools/signInsBeside.ts memory slotsMemory',
      'agent-tools/sources/store.ts links',
      'agent-tools/whatif/session.ts opener',
      'agent-tools/withdrawnNote.ts memory',
      'agent-tools/writeQueue.ts actBegins actEnds',
      'backend/patches/repairReturnPostings.ts planner',
      'server/companyFolders.ts root',
      'server/workspaceBinding.ts dataDir',
    ],
  ],
  [
    'the process’s own: its moments, its main company, its listeners, its stop',
    [
      'agent-tools/moments.ts every last next without meanwhile',
      'agent-tools/passwords.ts running line',
      'server/booksChecks.ts timer tried looking',
      'server/companies.ts mainRefused opening',
      'server/companySetup.ts pending',
      'server/keyRelease.ts readInRun wrongInRun',
      'server/core.ts fyoInstance coreInfo initPromise mainProcessErrorListener',
      'server/einvoice.ts router timer inFlight',
      'server/oneQueue.ts said',
      'server/passkeyListener.ts current lastRefused',
    ],
  ],
  [
    'the same for every company: countries, zones, currencies, fonts, limits',
    [
      'agent-tools/knownLimits.ts read',
      'agent-tools/packs/ownerBrief.ts TAX_CALENDAR_NEXT',
      'agent-tools/print/pdfEngine.ts coverage',
      'models/companyTimeZone.ts spellings singleZones',
      'server/pdfFrame.ts kept',
      'utils/currency.ts fixtureFractionUnits',
      'utils/numberFormat.ts symbols',
    ],
  ],
  [
    'only a spec sets it',
    [
      'server/keyRelease.ts wallClock monotonic',
      'agent-tools/controls/findings.ts fault',
      'agent-tools/fixedAssetDraftWarnings.ts fault',
      'agent-tools/sgInvoiceNow/prepare.ts seam',
      'agent-tools/sources/store.ts override',
      'agent-tools/whatif/builder.ts builderHooks',
      'agent-tools/whatif/registry.ts registryHooks',
      'agent-tools/whatif/snapshot.ts snapshotHooks',
      'server/agentRefusals.ts now',
      'server/companyArchive.ts waitMs appRoot',
      'server/companyFolders.ts beforeFolderOpens',
    ],
  ],
];

/** An empty one, to be filled. */
function isEmpty(value: ts.Expression | undefined): boolean {
  if (!value) return false;
  if (ts.isAsExpression(value)) return isEmpty(value.expression);
  if (ts.isNewExpression(value))
    return (
      /^(Map|Set)$/.test(value.expression.getText()) && !value.arguments?.length
    );
  if (ts.isArrayLiteralExpression(value)) return !value.elements.length;
  return ts.isObjectLiteralExpression(value) && !value.properties.length;
}

function keptIn(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((s) => {
    if (!ts.isVariableStatement(s)) return [];
    const { flags, declarations } = s.declarationList;
    return declarations
      .filter((d) => !(flags & ts.NodeFlags.Const) || isEmpty(d.initializer))
      .map((d) => `${file} ${d.name.getText()}`);
  });
}

test('303: what the process keeps can’t mix two companies', (t) => {
  t.deepEqual(
    keptIn(
      'a.ts',
      `let a = 1; const b = new Map<string, X>(); export const c: X[] = [];
       const d = {} as X; const e = new Map([[1, 2]]); const f = [1];
       const g = new WeakMap(); function h() { let i = 1; }`
    ),
    ['a.ts a', 'a.ts b', 'a.ts c', 'a.ts d'],
    'what it sees'
  );
  const files = execFileSync(
    'git',
    ['ls-files', '-z', 'agent-tools', 'backend', 'fyo', 'models'].concat([
      'regional',
      'reports',
      'server',
      'utils',
    ]),
    { cwd: root, encoding: 'utf8' }
  )
    .split('\0')
    .filter((f) => /\.ts$/.test(f) && !/\/tests\/|\.(spec|d)\.ts$/.test(f));
  t.ok(files.length > 500, `${files.length} files`);
  const found = files.flatMap((f) =>
    keptIn(f, fs.readFileSync(path.join(root, f), 'utf8'))
  );
  const listed = LISTED.flatMap(([, rows]) =>
    rows.flatMap((row) => {
      const [, file, names] = /^(.*?\.ts) (.*)$/.exec(row)!;
      return names.split(' ').map((name) => `${file} ${name}`);
    })
  );
  t.deepEqual(
    found.filter((x) => !listed.includes(x)),
    [],
    'each is listed above, with why it can’t'
  );
  t.deepEqual(
    listed.filter((x) => !found.includes(x)),
    [],
    'and none that is gone'
  );
  t.end();
});
