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

export async function runNikto(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);

  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'Nikto skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  // Nikto via container (some images support writing output). We'll attempt JSON.
  await ensureDockerImage('ghcr.io/sullo/nikto');
  const args = [
    'run', '--rm',
    '-v', `${dockerVolumePath(outDir)}:/tmp/reports`,
    'ghcr.io/sullo/nikto', // common nikto image name
    '-h', target,
    '-o', '/tmp/reports/nikto.json',
    '-Format', 'json'
  ];

  console.log('⤵️ Running Nikto (docker) ...');
  await execa('docker', args, { stdio: 'inherit' }).catch(e => {
    console.warn('Nikto container error (continuing):', e.message);
  });

  const raw = await fs.readJson(path.join(outDir, 'nikto.json')).catch(() => null);
  // Normalize and extract issues from common Nikto JSON structures
  const issues: { title: string; detail: string }[] = [];
  try {
    if (Array.isArray(raw)) {
      for (const host of raw) {
        const vulns = Array.isArray(host?.vulnerabilities) ? host.vulnerabilities : [];
        for (const v of vulns) {
          const title = v?.msg || v?.message || v?.id || 'Nikto finding';
          const pathInfo = v?.url ? `${v.method || 'GET'} ${v.url}` : '';
          const detail = [pathInfo, v?.references].filter(Boolean).join(' | ');
          issues.push({ title, detail: detail || title });
        }
      }
    } else if (raw && raw.vulnerabilities) {
      for (const v of raw.vulnerabilities) {
        const title = v?.msg || v?.message || v?.id || 'Nikto finding';
        const pathInfo = v?.url ? `${v.method || 'GET'} ${v.url}` : '';
        const detail = [pathInfo, v?.references].filter(Boolean).join(' | ');
        issues.push({ title, detail: detail || title });
      }
    }
  } catch {}

  return { issues, raw };
}
