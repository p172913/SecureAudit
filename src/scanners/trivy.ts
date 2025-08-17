import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { ScannerResult } from '../types.js';
import { ensureDockerImage, isDockerAvailable } from '../utils/docker.js';

export async function runTrivy(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);

  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'Trivy skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  // Use dockerized trivy to produce JSON output (mounted)
  // Older images may not support 'web' or '--output'. If target is a URL, attempt 'filesystem' is not suitable either.
  // We will skip trivy when the target looks like a URL and record a note.
  const isUrl = /^https?:\/\//i.test(target);
  if (isUrl) {
    const dockerUp = await isDockerAvailable();
    return { issues: [
      { title: 'Trivy skipped', detail: dockerUp ? 'Provide an image or local path (Trivy web mode not used here).' : 'Docker unavailable; Trivy requires image/path.' }
    ], raw: 'Trivy skipped for URL target' };
  }

  await ensureDockerImage('aquasec/trivy:latest');
  const args = [
    'run', '--rm',
    '-v', `${outDir}:/tmp/reports`,
    'aquasec/trivy:latest',
    'fs', target, '--format', 'json', '--output', '/tmp/reports/trivy.json'
  ];

  console.log('⤵️ Running Trivy (docker) ...');
  await execa('docker', args, { stdio: 'inherit' }).catch(e => {
    console.warn('Trivy container error (continuing):', e.message);
  });

  const raw = await fs.readJson(path.join(outDir, 'trivy.json')).catch(() => null);
  const issues = (raw?.Results || []).flatMap((r: any) =>
    (r?.Vulnerabilities || []).map((v: any) => ({ title: v.VulnerabilityID || v.Title, detail: v.Description || v.Title }))
  );

  return { issues, raw };
}
