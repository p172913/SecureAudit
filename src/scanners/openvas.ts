// import fs from 'fs-extra';
// import path from 'path';
// import { ScannerResult, Issue } from '../types.js';

// // OpenVAS/Greenbone typically requires a running manager/scanner service.
// // This function expects an exported JSON report placed at outDir/openvas.json,
// // or an external integration to be configured later. We parse if present.
// export async function runOpenVAS(target: string, outDir: string): Promise<ScannerResult> {
//   await fs.ensureDir(outDir);

//   // Locate an OpenVAS/Greenbone JSON report via priority:
//   // 1) outDir/openvas.json
//   // 2) env OPENVAS_JSON path
//   // 3) any *.json in outDir that looks like a Greenbone report (has results or report.results)
//   let raw: any = null;
//   let reportPath = path.join(outDir, 'openvas.json');

//   if (await fs.pathExists(reportPath)) {
//     raw = await fs.readJson(reportPath).catch(() => null);
//   }

//   if (!raw && process.env.OPENVAS_JSON) {
//     const src = path.resolve(process.env.OPENVAS_JSON);
//     if (await fs.pathExists(src)) {
//       try {
//         raw = await fs.readJson(src).catch(() => null);
//         // also copy alongside for traceability
//         await fs.copy(src, reportPath).catch(() => {});
//       } catch {}
//     }
//   }

//   if (!raw) {
//     const files = await fs.readdir(outDir).catch(() => [] as string[]);
//     for (const f of files) {
//       if (!f.toLowerCase().endsWith('.json')) continue;
//       const candidate = path.join(outDir, f);
//       const data = await fs.readJson(candidate).catch(() => null);
//       if (data && (Array.isArray(data.results) || data?.report?.results)) {
//         raw = data;
//         reportPath = candidate;
//         break;
//       }
//     }
//   }

//   const issues: Issue[] = [];
//   if (raw) {
//     // Attempt to parse generic Greenbone report structure
//     const results = raw.results || raw.report?.results || [];
//     if (Array.isArray(results)) {
//       for (const r of results) {
//         const name = r?.name || r?.nvt?.name || 'OpenVAS finding';
//         const desc = r?.description || r?.nvt?.summary || r?.output || JSON.stringify(r);
//         const severity = r?.severity || r?.threat || r?.nvt?.cvss_base || '';
//         issues.push({ title: `${name}${severity ? ` (sev: ${severity})` : ''}`, detail: desc });
//       }
//     }
//   }

//   if (!raw) {
//     // Provide guidance in absence of a configured OpenVAS setup
//     const note = 'OpenVAS skipped. Provide a JSON export via --openvas-json <path> or set OPENVAS_JSON env, or drop openvas.json into the report folder.';
//     issues.push({ title: 'OpenVAS', detail: note });
//   }

//   return { issues, raw };
// }

import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { ScannerResult, Issue } from '../types.js';

function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

// Runs OpenVAS in Docker using immauss/openvas image
export async function runOpenVAS(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);
  if (process.env.SKIP_OPENVAS === '1') {
    return { issues: [{ title: 'OpenVAS skipped', detail: 'Skipped by --skip-openvas' }], raw: null };
  }
  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'OpenVAS skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  const reportPath = path.join(outDir, 'openvas.json');
  let raw: any = null;
  const issues: Issue[] = [];

  console.log(`⤵️ Running OpenVAS scan on ${target}... This can take several minutes.`);

  try {
    // Pull latest OpenVAS Docker image if not already available
    await execa('docker', ['pull', 'immauss/openvas'], { stdio: 'inherit' });

    // Run OpenVAS container for this scan
    // Note: This uses the "gvm-script" helper from immauss/openvas to scan a target
    await execa('docker', [
      'run',
      '--rm',
      '-e', `TARGET=${target}`,
      '-v', `${dockerVolumePath(outDir)}:/report`,
      'immauss/openvas',
      'full-scan'
    ], { stdio: 'inherit' });

    // After scan, the immauss/openvas image drops a report in /report
    const files = await fs.readdir(outDir);
    const jsonFile = files.find(f => f.toLowerCase().endsWith('.json'));
    if (jsonFile) {
      raw = await fs.readJson(path.join(outDir, jsonFile)).catch(() => null);
    }
  } catch (err) {
    console.error('❌ OpenVAS scan failed:', err);
  }

  // Parse report
  if (raw && (raw.results || raw.report?.results)) {
    const results = raw.results || raw.report?.results || [];
    for (const r of results) {
      const name = r?.name || r?.nvt?.name || 'OpenVAS finding';
      const desc = r?.description || r?.nvt?.summary || r?.output || JSON.stringify(r);
      const severity = r?.severity || r?.threat || r?.nvt?.cvss_base || '';
      issues.push({ title: `${name}${severity ? ` (sev: ${severity})` : ''}`, detail: desc });
    }
  } else if (!raw) {
    issues.push({
      title: 'OpenVAS',
      detail: 'Scan failed or no JSON report found. Check Docker logs or run manually.'
    });
  }

  return { issues, raw };
}
