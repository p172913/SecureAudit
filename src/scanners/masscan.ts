// src/scanners/masscan.ts
import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { ScannerResult, Issue } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

export async function runMasscan(target: string, outDir: string, ports: string = '1-65535'): Promise<ScannerResult> {
  await fs.ensureDir(outDir);

  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'Masscan skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  // Normalize URL to hostname for masscan
  const normalizedTarget = (() => {
    try {
      if (/^https?:\/\//i.test(target)) return new URL(target).hostname;
      return target;
    } catch { return target; }
  })();

  const outTxt = path.join(outDir, 'masscan.txt');

  console.log('⤵️ Running Masscan ...');
  // Try dockerized masscan first (e.g., pontuswild/masscan); if unavailable, fall back to local binary.
  let stdout = '';
  try {
    await ensureDockerImage('danielguerra/alpine-masscan');
    await execa('docker', ['run', '--rm', 'danielguerra/alpine-masscan', normalizedTarget, `-p${ports}`, '--rate', '1000'], { stdio: 'pipe' })
      .then(res => { stdout = res.stdout; })
      .catch(() => { /* fall back below */ });
  } catch {}

  if (!stdout) {
    try {
      const res = await execa('masscan', [normalizedTarget, `-p${ports}`, '--rate', '1000'], { reject: false });
      stdout = [res.stdout, res.stderr].filter(Boolean).join('\n');
    } catch (e: any) {
      console.warn('Masscan execution error (continuing):', e?.message || e);
    }
  }

  if (stdout && process.env.SAVE_RAW === '1') await fs.writeFile(outTxt, stdout).catch(() => {});

  const issues: Issue[] = stdout
    ? stdout.split('\n')
        .filter(line => line.includes('Discovered open port'))
        .map(line => ({ title: 'Open Port Found', detail: line.trim() }))
    : [{ title: 'Masscan skipped', detail: 'masscan not available or Docker image could not be pulled.' }];

  return { issues, raw: stdout || null };
}
