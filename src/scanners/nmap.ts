// src/scanners/nmap.ts
import { execa } from 'execa';
import fs from 'fs-extra';
import path from 'path';
import { ScannerResult, Issue } from '../types.js';
import { ensureDockerImage } from '../utils/docker.js';

function dockerVolumePath(p: string) {
  return process.platform === 'win32'
    ? p.replace(/\\/g, '/').replace(/^([A-Z]):/, (_, d) => `/${d.toLowerCase()}`)
    : p;
}

export async function runNmap(target: string, outDir: string): Promise<ScannerResult> {
  await fs.ensureDir(outDir);
  if (process.env.QUICK === '1') {
    return { issues: [{ title: 'Nmap skipped (quick mode)', detail: 'Skipped to speed up the scan.' }], raw: null };
  }

  // Normalize target for nmap (expects host/IP, not URL)
  const normalizedTarget = (() => {
    try {
      if (/^https?:\/\//i.test(target)) return new URL(target).hostname;
      return target;
    } catch { return target; }
  })();

  // Run nmap via docker and write XML to mounted folder. If docker/nmap is unavailable, continue gracefully.
  const xmlOut = path.join(outDir, 'nmap.xml');
  await ensureDockerImage('instrumentisto/nmap');
  const dockerArgs = [
    'run', '--rm',
    '-v', `${dockerVolumePath(outDir)}:/tmp/reports`,
    // instrumentisto/nmap is a common lightweight image with nmap as entrypoint
    'instrumentisto/nmap',
    '-sV', '--script', 'vuln', normalizedTarget, '-oX', '/tmp/reports/nmap.xml'
  ];

  console.log('⤵️ Running Nmap (docker) ...');
  await execa('docker', dockerArgs, { stdio: 'inherit' }).catch(e => {
    console.warn('Nmap container error (continuing):', e.message);
  });

  // Fallback: if docker didn't produce a file, try local nmap to stdout and save
  if (!await fs.pathExists(xmlOut)) {
    console.log('↪️ Falling back to local nmap ...');
    const { stdout } = await execa('nmap', ['-sV', '--script', 'vuln', normalizedTarget, '-oX', '-']).catch(() => ({ stdout: '' } as any));
    if (stdout) await fs.writeFile(xmlOut, stdout).catch(() => {});
  }

  const xml = (await fs.readFile(xmlOut, 'utf8').catch(() => ''));
  // Save xml alongside report for visibility
  if (xml && process.env.SAVE_RAW === '1') {
    await fs.writeFile(path.join(outDir, 'nmap.xml'), xml).catch(() => {});
  }

  // Very lightweight XML extraction of <script id="..." output="..."> occurrences
  const issues: Issue[] = [];
  if (xml) {
    const decode = (s: string) => s
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');

    const scriptTagRegex = /<script[^>]*id="([^"]+)"[^>]*output="([^"]*)"[^>]*>/g;
    let m: RegExpExecArray | null;
    while ((m = scriptTagRegex.exec(xml)) !== null) {
      const id = decode(m[1]);
      const output = decode(m[2]);
      issues.push({ title: id, detail: output });
    }

    // Also attempt to pull <table> style vulnerability markers with VULNERABLE keyword in script content
    const vulnLineRegex = /VULNERABLE[\s\S]*?(?=<\/script>|$)/gi;
    const titleRegex = /<script[^>]*id="([^"]+)"/i;
    const blocks = xml.split('<script').slice(1).map(b => '<script' + b);
    for (const block of blocks) {
      if (/VULNERABLE/i.test(block)) {
        const titleMatch = titleRegex.exec(block);
        const title = titleMatch ? decode(titleMatch[1]) : 'nmap-vulnerability';
        const summaryMatch = vulnLineRegex.exec(block);
        const detail = summaryMatch ? decode(summaryMatch[0].replace(/<[^>]+>/g, ' ')).trim() : 'Vulnerable finding';
        issues.push({ title, detail });
      }
    }
  }
  if (issues.length === 0) {
    // Try to extract open ports as issues
    const portRegex = /<port[^>]*portid="(\d+)"[^>]*>\s*<state[^>]*state="open"/g;
    let pm: RegExpExecArray | null;
    while ((pm = portRegex.exec(xml)) !== null) {
      issues.push({ title: 'Open Port', detail: `TCP ${pm[1]}` });
    }
    if (issues.length === 0) issues.push({ title: 'Nmap completed', detail: 'No open ports or vulnerabilities detected.' });
  }

  return { issues, raw: xml || null };
}
