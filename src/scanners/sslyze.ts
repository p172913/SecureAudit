// import { execa } from 'execa';
// import fs from 'fs-extra';
// import path from 'path';
// import { ScannerResult, Issue } from '../types.js';

// // Integrates SSLyze (docker preferred). Falls back to local binary if available.
// export async function runSSLyze(target: string, outDir: string): Promise<ScannerResult> {
//   await fs.ensureDir(outDir);

//   const outJson = path.join(outDir, 'sslyze.json');
//   let raw: any = null;

//   console.log('⤵️ Running SSLyze (local) ...');
//   const local = await execa('sslyze', [`--json_out=${outJson}`, target], { reject: false })
//     .catch(() => null);
//   if (await fs.pathExists(outJson)) {
//     raw = await fs.readJson(outJson).catch(() => null);
//   } else if (local?.stdout) {
//     try { raw = JSON.parse(local.stdout); } catch { raw = null; }
//   }

//   const issues: Issue[] = [];
//   if (raw && raw.server_scan_results) {
//     const r = raw.server_scan_results[0] || {};
//     const add = (title: string, detail: string) => issues.push({ title, detail });

//     // Weak ciphersuites
//     const cipherRes = r?.scan_result?.tls_1_2_cipher_suites || r?.scan_result?.accepted_cipher_suites;
//     if (cipherRes && Array.isArray(cipherRes)) {
//       cipherRes.filter((c: any) => c?.cipher_suite?.is_weak).forEach((c: any) => {
//         add('Weak cipher suite', c?.cipher_suite?.name || 'unknown');
//       });
//     }

//     // Certificate issues
//     const cert = r?.scan_result?.certificate_info || r?.certificate_info;
//     const pv = cert?.path_validation_result;
//     if (pv && pv?.errors && pv.errors.length) {
//       pv.errors.forEach((e: string) => add('Certificate path validation error', e));
//     }
//     if (cert?.certificate_has_weak_key) add('Weak certificate key', 'Certificate key considered weak');

//     // Heartbleed / CCS / ROBOT etc. generic flags
//     const vuln = r?.scan_result?.vulnerabilities || {};
//     Object.entries(vuln).forEach(([k, v]: any) => {
//       if (v?.is_vulnerable) add(`Vulnerability: ${k}`, JSON.stringify(v));
//     });
//   }
//   if (issues.length === 0 && !raw) {
//     issues.push({ title: 'SSLyze skipped', detail: 'Local sslyze not found. Install via pipx/pip (e.g., pipx install sslyze).' });
//   }

//   if (process.env.SAVE_RAW === '1' && raw) {
//     await fs.writeJson(outJson, raw, { spaces: 2 }).catch(() => {});
//   }

//   return { issues, raw };
// }

import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import which from 'which';
import { ScannerResult, Issue } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

// Convert Windows paths to Docker format
function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

export async function runSSLyze(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);
  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'SSLyze skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }
  const outJson = path.join(outDir, 'sslyze.json');
  let raw: any = null;
  let dockerWorked = false;

  console.log(`⤵️ Running SSLyze against ${target} (Docker preferred)...`);

  // Try Docker first
  try {
    await ensureDockerImage('nablabs/sslyze');

    const dockerArgs = [
      'run', '--rm',
      '-v', `${dockerVolumePath(outDir)}:/out`,
      'nablabs/sslyze',
      '--json_out=/out/sslyze.json',
      target
    ];

    const dockerRes = await execa('docker', dockerArgs, { reject: false, all: true });
    dockerWorked = await fs.pathExists(outJson);

    if (!dockerWorked && dockerRes.all) {
      try { raw = JSON.parse(dockerRes.all); } catch { raw = null; }
    }
  } catch (err) {
    console.warn('⚠️ Docker run failed for SSLyze:', err);
  }

  // Fallback to local binary
  if (!dockerWorked && !raw) {
    console.log('↪️ Falling back to local SSLyze ...');
    const localBin = await which('sslyze').catch(() => null);

    if (localBin) {
      const localRes = await execa(localBin, [`--json_out=${outJson}`, target], { reject: false })
        .catch(() => null);

      if (await fs.pathExists(outJson)) {
        raw = await fs.readJson(outJson).catch(() => null);
      } else if (localRes?.stdout) {
        try { raw = JSON.parse(localRes.stdout); } catch { raw = null; }
      }
    } else {
      console.warn('❌ Local sslyze not found.');
    }
  }

  const issues: Issue[] = [];
  if (raw && raw.server_scan_results) {
    const r = raw.server_scan_results[0] || {};
    const add = (title: string, detail: string) => issues.push({ title, detail });

    // Weak ciphersuites
    const cipherRes = r?.scan_result?.tls_1_2_cipher_suites || r?.scan_result?.accepted_cipher_suites;
    if (cipherRes && Array.isArray(cipherRes)) {
      cipherRes.filter((c: any) => c?.cipher_suite?.is_weak).forEach((c: any) => {
        add('Weak cipher suite', c?.cipher_suite?.name || 'unknown');
      });
    }

    // Certificate issues
    const cert = r?.scan_result?.certificate_info || r?.certificate_info;
    const pv = cert?.path_validation_result;
    if (pv?.errors?.length) {
      pv.errors.forEach((e: string) => add('Certificate path validation error', e));
    }
    if (cert?.certificate_has_weak_key) {
      add('Weak certificate key', 'Certificate key considered weak');
    }

    // Heartbleed / CCS / ROBOT / etc.
    const vuln = r?.scan_result?.vulnerabilities || {};
    Object.entries(vuln).forEach(([k, v]: any) => {
      if (v?.is_vulnerable) add(`Vulnerability: ${k}`, JSON.stringify(v));
    });
  }

  if (issues.length === 0 && !raw) {
    issues.push({
      title: 'SSLyze skipped',
      detail: 'Neither Docker image nor local sslyze found. Install via pipx/pip (e.g., pipx install sslyze).'
    });
  }

  if (process.env.SAVE_RAW === '1' && raw) {
    await fs.writeJson(outJson, raw, { spaces: 2 }).catch(() => {});
  }

  return { issues, raw };
}
