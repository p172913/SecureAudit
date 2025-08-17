import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { ScannerResult } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

export async function runZAP(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);

  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'ZAP skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  // Mount host outDir to /zap/reports so ZAP writes JSON to host
  await ensureDockerImage('zaproxy/zap-stable');
  const args = [
    'run', '--rm',
    '-v', `${dockerVolumePath(outDir)}:/zap/wrk`,
    '-w', '/zap/wrk',
    'zaproxy/zap-stable',
    'zap-baseline.py',
    '-t', target,
    '--autooff',
    '-J', 'zap_report.json'
  ];

  console.log('⤵️ Running ZAP (docker) ...');
  await execa('docker', args, { stdio: 'inherit' }).catch(e => {
    console.warn('ZAP container error (continuing):', e.message);
  });

  // read produced JSON
  const f = path.join(outDir, 'zap_report.json');
  const raw = await fs.readJson(f).catch(() => null);
  // Transform raw into { issues: [{title, detail}] }
  const issues = (raw?.site || []).flatMap((s: any) =>
    (s?.alerts || []).map((a: any) => ({ title: a.name, detail: a.description || a.other || JSON.stringify(a) }))
  );

  return { issues, raw };
}
