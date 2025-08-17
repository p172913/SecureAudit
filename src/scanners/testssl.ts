// import { execa } from 'execa';
// import fs from 'fs-extra';
// import path from 'path';
// import { ScannerResult, Issue } from '../types.js';
// import { ensureDockerImage } from '../utils/docker.js';

// // Integrates testssl.sh (docker preferred). Falls back to local binary if available.
// export async function runTestSSL(target: string, outDir: string): Promise<ScannerResult> {
//   await fs.ensureDir(outDir);

//   const outJson = path.join(outDir, 'testssl.json');
//   let stdout = '';

//   console.log('⤵️ Running testssl.sh (docker) ...');
//   await ensureDockerImage('drwetter/testssl.sh');
//   await execa('docker', [
//     'run', '--rm',
//     '-v', `${outDir}:/out`,
//     'drwetter/testssl.sh',
//     'testssl.sh', '-U', '--sneaky', '--jsonfile-pretty', '/out/testssl.json', target
//   ], { reject: false, stdio: 'pipe' })
//     .then(res => { stdout = [res.stdout, res.stderr].filter(Boolean).join('\n'); })
//     .catch(() => {});

//   if (!await fs.pathExists(outJson)) {
//     console.log('↪️ Falling back to local testssl.sh ...');
//     const res = await execa('testssl.sh', ['-U', '--sneaky', '--jsonfile-pretty', outJson, target], { reject: false })
//       .catch(() => null);
//     if (res) stdout = [res.stdout, res.stderr].filter(Boolean).join('\n');
//   }

//   let raw: any = null;
//   raw = await fs.readJson(outJson).catch(() => null);

//   const issues: Issue[] = [];
//   if (raw && Array.isArray(raw)) {
//     for (const entry of raw) {
//       const sev = (entry?.severity || '').toString().toUpperCase();
//       const finding = entry?.finding || entry?.cve || entry?.id || '';
//       if (sev && sev !== 'OK' && finding) {
//         issues.push({ title: `${sev}: ${finding}`, detail: entry?.ip || entry?.id || '' });
//       }
//     }
//   } else if (stdout) {
//     const lines = stdout.split('\n').filter(l => /(WARN|LOW|MEDIUM|HIGH|CRITICAL)/i.test(l));
//     lines.forEach(l => issues.push({ title: 'testssl finding', detail: l.trim() }));
//   } else {
//     issues.push({ title: 'testssl skipped', detail: 'Docker image not available and local testssl.sh not found.' });
//   }

//   if (process.env.SAVE_RAW === '1' && stdout) {
//     await fs.writeFile(path.join(outDir, 'testssl.txt'), stdout).catch(() => {});
//   }

//   return { issues, raw: raw ?? (stdout || null) };
// }

import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import which from 'which';
import { ScannerResult, Issue } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

// Converts Windows paths for Docker (C:\... → /c/...)
function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

export async function runTestSSL(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);

  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'testssl.sh skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  const outJson = path.join(outDir, 'testssl.json');
  const outTxt = path.join(outDir, 'testssl.txt');
  let stdout = '';

  console.log(`⤵️ Running testssl.sh against ${target} (Docker preferred)...`);

  // Try Docker first
  try {
    await ensureDockerImage('drwetter/testssl.sh');

    const dockerArgs = [
      'run', '--rm',
      '-v', `${dockerVolumePath(outDir)}:/out`,
      'drwetter/testssl.sh',
      'testssl.sh', '-U', '--sneaky',
      '--jsonfile-pretty', '/out/testssl.json',
      target
    ];

    const dockerRes = await execa('docker', dockerArgs, { reject: false, all: true });
    stdout = dockerRes.all || '';
  } catch (err) {
    console.warn('⚠️ Docker run failed for testssl.sh:', err);
  }

  // Fallback to local binary if Docker didn't produce JSON
  if (!await fs.pathExists(outJson)) {
    console.log('↪️ Falling back to local testssl.sh ...');

    const localBin = await which('testssl.sh').catch(() => null);
    if (localBin) {
      const localRes = await execa(localBin, [
        '-U', '--sneaky',
        '--jsonfile-pretty', outJson,
        target
      ], { reject: false, all: true }).catch(() => null);

      if (localRes) stdout = localRes.all || '';
    } else {
      console.warn('❌ No local testssl.sh found.');
    }
  }

  // Try to read JSON output
  let raw: any = null;
  raw = await fs.readJson(outJson).catch(() => null);

  const issues: Issue[] = [];

  if (raw && Array.isArray(raw)) {
    // JSON parse success — convert findings to issues[]
    for (const entry of raw) {
      const sev = (entry?.severity || '').toString().toUpperCase();
      const finding = entry?.finding || entry?.cve || entry?.id || '';
      if (sev && sev !== 'OK' && finding) {
        issues.push({
          title: `${sev}: ${finding}`,
          detail: entry?.ip || entry?.id || ''
        });
      }
    }
  } else if (stdout) {
    // Fallback: parse text output
    const lines = stdout.split('\n').filter(l =>
      /(WARN|LOW|MEDIUM|HIGH|CRITICAL)/i.test(l)
    );
    lines.forEach(l => issues.push({
      title: 'testssl finding',
      detail: l.trim()
    }));
  } else {
    // No output at all
    issues.push({
      title: 'testssl skipped',
      detail: 'Docker image not available and local testssl.sh not found.'
    });
  }

  // Save raw output if requested
  if (process.env.SAVE_RAW === '1' && stdout) {
    await fs.writeFile(outTxt, stdout).catch(() => {});
  }

  return { issues, raw: raw ?? (stdout || null) };
}
