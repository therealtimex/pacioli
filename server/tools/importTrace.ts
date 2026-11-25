/* eslint-disable no-console */
/**
 * Runtime import trace for the headless server (`yarn server:trace`).
 *
 * Starts the server on a temp DB, exercises the core (health over HTTP,
 * party + item + approved sales invoice submit, Trial Balance report), then lists
 * every module Node actually loaded (require.cache) and checks that:
 *   - no loaded module is the `electron` package or an electron-* package;
 *   - no loaded project source file imports/requires 'electron'.
 * Exits 1 on any hit. Prints the loaded project files with --list.
 */
import { decideApproval, requestApproval } from 'agent-tools/approvals';
import fs from 'fs';
import { ModelNameEnum } from 'models/types';
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import os from 'os';
import path from 'path';
import { reports } from 'reports/index';
import { startServer } from 'server/app';
import { getFyo } from 'server/core';

const root = path.resolve(__dirname, '..', '..');
const electronImport =
  /(from\s+['"]electron(\/[^'"]*)?['"])|(require\(\s*['"]electron(\/[^'"]*)?['"]\s*\))|(import\(\s*['"]electron(\/[^'"]*)?['"]\s*\))/;

async function exercise() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-trace-'));
  const dbPath = path.join(tmpDir, 'trace.books.db');
  const running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Trace Co' },
  });

  try {
    const health = await fetch(`${running.url}/health`);
    if (health.status !== 200) {
      throw new Error(`/health returned ${health.status}`);
    }

    const fyo = getFyo();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Trace Customer',
        role: 'Customer',
      })
      .sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Trace Item',
        rate: 10,
        for: 'Sales',
      })
      .sync();

    const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice) as SalesInvoice;
    await sinv.set('party', 'Trace Customer');
    await sinv.append('items', {});
    await sinv.items![0].set('item', 'Trace Item');
    await sinv.items![0].set('quantity', 2);
    await sinv.sync();

    // The server's posting gate refuses a submit without a signed approval
    // (Spike 03), so the trace approves its own invoice, as the smoke test does.
    const savedToken = process.env.PACIOLI_APPROVER_TOKEN;
    const token = 'trace-approver-token-0123456789abcdef';
    process.env.PACIOLI_APPROVER_TOKEN = token;
    try {
      const { record } = await requestApproval(fyo, {
        schemaName: ModelNameEnum.SalesInvoice,
        name: sinv.name!,
        agentId: 'server-trace',
        reason: 'import trace',
        key: 'server-trace-1',
      });
      await decideApproval(
        fyo,
        record.id,
        {
          decision: 'approve',
          approverId: 'server-trace',
          approverKind: 'human',
          reason: 'import trace',
        },
        token
      );
      await sinv.submit();
    } finally {
      if (savedToken === undefined) {
        delete process.env.PACIOLI_APPROVER_TOKEN;
      } else {
        process.env.PACIOLI_APPROVER_TOKEN = savedToken;
      }
    }

    const tb = new reports.TrialBalance(fyo);
    await tb.initialize();
    return {
      invoice: sinv.name,
      grandTotal: sinv.grandTotal?.float,
      trialBalanceRows: tb.reportData.length,
    };
  } finally {
    await running.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function packageNameOf(file: string): string | null {
  const parts = file.split(`${path.sep}node_modules${path.sep}`);
  if (parts.length < 2) {
    return null;
  }

  const rest = parts[parts.length - 1].split(path.sep);
  return rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
}

async function main() {
  const result = await exercise();
  const loaded = Object.keys(require.cache);

  const projectFiles: string[] = [];
  const packages = new Set<string>();
  for (const file of loaded) {
    const pkg = packageNameOf(file);
    if (pkg) {
      packages.add(pkg);
    } else if (file.startsWith(root)) {
      projectFiles.push(path.relative(root, file));
    }
  }

  projectFiles.sort();
  const electronPackages = [...packages].filter(
    (p) =>
      p === 'electron' ||
      p.startsWith('electron-') ||
      p.startsWith('@electron/')
  );
  const electronImporters = projectFiles.filter((f) =>
    electronImport.test(fs.readFileSync(path.join(root, f), 'utf8'))
  );

  if (process.argv.includes('--list')) {
    console.log(projectFiles.join('\n'));
  }

  console.log(
    JSON.stringify(
      {
        exercised: result,
        loadedModules: loaded.length,
        projectFiles: projectFiles.length,
        projectDirs: countByTopDir(projectFiles),
        packages: [...packages].sort(),
        electronPackages,
        electronImporters,
      },
      null,
      2
    )
  );

  if (electronPackages.length || electronImporters.length) {
    console.error('FAIL: electron on the server import path');
    process.exit(1);
  }

  console.log(
    'OK: no electron package loaded, no loaded file imports electron'
  );
}

function countByTopDir(files: string[]) {
  const counts: Record<string, number> = {};
  for (const f of files) {
    const top = f.split(path.sep)[0];
    counts[top] = (counts[top] ?? 0) + 1;
  }

  return counts;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
