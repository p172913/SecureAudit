import { Command } from "commander";
import fs from "fs";
import path from "path";
import { runNikto } from "./scanners/nikto.js";
import { writeReport as generatePDF } from "./reporter.js";
import type { FullReport } from "./types.js";
import { fileURLToPath } from "url";
import { runZAP } from "./scanners/zap.js";
// import { runTrivy } from "./scanners/trivy.js";
import { runNmap } from "./scanners/nmap.js";
// import { runMasscan } from "./scanners/masscan.js";
import { runW3af } from "./scanners/w3af.js";
import { runTestSSL } from "./scanners/testssl.js";
import { runSSLyze } from "./scanners/sslyze.js";
import { runOpenVAS } from "./scanners/openvas.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const program = new Command();

async function performScan(target: string, extra?: { openvasJson?: string }) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reportDir = path.join(__dirname, "../reports", timestamp);
  fs.mkdirSync(reportDir, { recursive: true });

  // If user provided an OpenVAS JSON path, copy it so the OpenVAS scanner can parse it
  if (extra?.openvasJson) {
    try {
      const src = path.resolve(extra.openvasJson);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(reportDir, 'openvas.json'));
      } else {
        console.warn(`Provided --openvas-json path not found: ${src}`);
      }
    } catch (e: any) {
      console.warn('Failed to include OpenVAS JSON:', e?.message || e);
    }
  }

  console.log(`Scanning ${target}...`);
  const [
    niktoOutput,
    zapOutput,
    w3afOutput,
    nmapOutput,
    testsslOutput,
    sslyzeOutput,
    openvasOutput
  ] = await Promise.all([
    runNikto(target, reportDir),
    runZAP(target, reportDir),
    runW3af(target, reportDir),
    runNmap(target, reportDir),
    runTestSSL(target, reportDir),
    runSSLyze(target, reportDir),
    runOpenVAS(target, reportDir)
  ]);

  const data: FullReport = {
    url: target,
    timestamp: new Date().toLocaleString(),
    scans: {
      Nikto: niktoOutput,
      ZAP: zapOutput,
      W3af: w3afOutput,
      Nmap: nmapOutput,
      TestSSL: testsslOutput,
      SSLyze: sslyzeOutput,
      OpenVAS: openvasOutput
    }
  };

  // reporter.writeReport will persist both JSON and PDF in the same folder
  await generatePDF(data, path.join(reportDir, "report.pdf"));

  console.log(`Report saved in ${reportDir}`);
}

// Backwards-compatible root option: `node build/cli.js --url <target>`
program
  .option("--url <target>", "Target URL to scan")
  .option("--quick", "Run a faster scan by skipping heavy scanners")
  .option("--skip-openvas", "Skip OpenVAS scanner (useful for faster test runs)")
  .option("--openvas-json <path>", "Path to an exported OpenVAS JSON report to include")
  .action(async (options: { url?: string; openvasJson?: string; quick?: boolean }) => {
    if (options?.url) {
      if ((options as any).quick) process.env.QUICK = '1';
      if ((options as any)["skip-openvas"]) process.env.SKIP_OPENVAS = '1';
      await performScan(options.url, { openvasJson: options.openvasJson });
    } else {
      program.help();
    }
  });

program
  .command("scan")
  .description("Run security scans on target and generate PDF report")
  .option("--url <target>", "Target URL to scan")
  .option("--quick", "Run a faster scan by skipping heavy scanners")
  .option("--skip-openvas", "Skip OpenVAS scanner (useful for faster test runs)")
  .option("--openvas-json <path>", "Path to an exported OpenVAS JSON report to include")
  .action(async (options) => {
    const target = options.url;
    if (!target) {
      console.error("Error: --url is required");
      process.exit(1);
    }
    if (options.quick) process.env.QUICK = '1';
    if (options["skip-openvas"]) process.env.SKIP_OPENVAS = '1';
    await performScan(target, { openvasJson: options.openvasJson });
  });
  program.parse(process.argv);