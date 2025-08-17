// // src/scanners/w3af.ts
// import { execa } from 'execa';
// import fs from 'fs-extra';
// import path from 'path';
// import { ScannerResult, Issue } from '../types.js';

// export async function runW3af(target: string, outDir: string): Promise<ScannerResult> {
//   await fs.ensureDir(outDir);

//   const outTxt = path.join(outDir, 'w3af.txt');

//   console.log('⤵️ Running W3AF ...');
//   // Attempt to run a user-provided script if available; otherwise, this will likely fail and we continue gracefully.
//   // We do not enforce docker here because setups vary widely; capture stdout/stderr if present.
//   let stdout = '';
//   try {
//     const result = await execa('w3af_console', ['-s', 'scripts/w3af_scan.w3af'], { reject: false });
//     stdout = [result.stdout, result.stderr].filter(Boolean).join('\n');
//   } catch (e: any) {
//     console.warn('W3AF execution error (continuing):', e?.message || e);
//   }

//   if (stdout && process.env.SAVE_RAW === '1') {
//     await fs.writeFile(outTxt, stdout).catch(() => {});
//   }

//   const issues: Issue[] = stdout
//     ? stdout.split('\n')
//         .filter(line => /vulnerab/i.test(line))
//         .map(line => ({ title: 'Potential Vulnerability', detail: line.trim() }))
//     : [{ title: 'W3af skipped', detail: 'w3af_console not found. Install or configure Docker-based w3af runner.' }];

//   return { issues, raw: stdout || null };
// }
import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';
import which from 'which';
import { ScannerResult, Issue } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runW3af(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);
  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'W3af skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }
  const outTxt = path.join(outDir, 'w3af.txt');
  const outJson = path.join(outDir, 'w3af.json');
  let stdout = '';

  console.log('⤵️ Running W3af (docker) ...');
  await ensureDockerImage('andresriancho/w3af');

  const scriptPathInContainer = '/tmp/w3af_scan.w3af';
  // Try multiple locations: build/scripts, src/scripts, and repo-root scripts
  const candidateScriptPaths = [
    path.join(__dirname, '../scripts/w3af_scan.w3af'),
    path.join(__dirname, '../../src/scripts/w3af_scan.w3af'),
    path.join(__dirname, '../../scripts/w3af_scan.w3af')
  ];
  const localScriptPath = (await (async () => {
    for (const p of candidateScriptPaths) {
      if (await fs.pathExists(p)) return p;
    }
    return null as unknown as string;
  })());

  // Ensure local scan script exists
  if (!localScriptPath) {
    throw new Error(`Missing W3af scan script: expected at one of ${candidateScriptPaths.join(', ')}`);
  }

  // Copy scan script into outDir so Docker can see it
  const tempScriptPath = path.join(outDir, 'w3af_scan.w3af');
  await fs.copy(localScriptPath, tempScriptPath);

  const dockerArgs = [
    'run', '--rm',
    '-v', `${dockerVolumePath(outDir)}:/output`,
    '-v', `${dockerVolumePath(outDir)}:${dockerVolumePath(outDir)}`, // mount script folder
    'andresriancho/w3af',
    'w3af_console', '-s', `${dockerVolumePath(outDir)}/w3af_scan.w3af`
  ];

  try {
    const dockerRes = await execa('docker', dockerArgs, { reject: false, all: true });
    stdout = dockerRes.all || '';
  } catch (e: any) {
    console.warn('W3af docker run failed:', e?.message || e);
  }

  // Fallback: local binary if Docker failed
  if (!stdout || /not found|error/i.test(stdout)) {
    console.log('↪️ Falling back to local w3af_console ...');
    const localW3af = await which('w3af_console').catch(() => null);

    if (localW3af) {
      const res = await execa(localW3af, ['-s', localScriptPath], { reject: false, all: true }).catch(() => null);
      if (res) stdout = res.all || '';
    }
  }

  // Save raw output if requested
  if (process.env.SAVE_RAW === '1' && stdout) {
    await fs.writeFile(outTxt, stdout).catch(() => {});
  }

  // Try JSON parse first (if you adapt the .w3af script to output JSON)
  let raw: any = await fs.readJson(outJson).catch(() => null);
  const issues: Issue[] = [];

  if (raw && Array.isArray(raw)) {
    for (const entry of raw) {
      issues.push({
        title: entry.title || 'W3af Finding',
        detail: entry.detail || JSON.stringify(entry)
      });
    }
  } else if (stdout) {
    const lines = stdout.split('\n').filter(line => /vulnerab/i.test(line));
    lines.forEach(line => issues.push({ title: 'Potential Vulnerability', detail: line.trim() }));
  } else {
    issues.push({
      title: 'W3af skipped',
      detail: 'Docker and local w3af_console not available.'
    });
  }

  return { issues, raw: raw ?? (stdout || null) };
}
