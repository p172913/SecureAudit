import path from 'path';
import fs from 'fs-extra';
import ejs from 'ejs';
import puppeteer from 'puppeteer';
import { FullReport } from './types.js';
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// export async function writeReport(report: FullReport) {
//   const ts = Date.now().toString();
//   const dir = path.resolve('reports', ts);
//   await fs.ensureDir(dir);

//   // 1) Save raw JSON
//   const jsonPath = path.join(dir, 'report.json');
//   await fs.writeJson(jsonPath, report, { spaces: 2 });

//   // 2) Prepare scans for template (already in report.scans)
//   const templatePath = path.resolve(__dirname, 'templates', 'report.ejs');
//   const html = await ejs.renderFile(templatePath, {
//     url: report.url,
//     timestamp: report.timestamp,
//     scans: report.scans
//   });

//   // 3) Render to PDF
//   const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
//   const page = await browser.newPage();
//   await page.setContent(html, { waitUntil: 'networkidle0' });
//   const pdfPath = path.join(dir, 'report.pdf');
//   await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, margin: { top: '20px', bottom: '20px' } });
//   await browser.close();

//   return { jsonPath, pdfPath };
// }
export async function writeReport(report: FullReport, pdfPath: string) {
  const dir = path.dirname(pdfPath);
  await fs.ensureDir(dir);

  const jsonPath = path.join(dir, 'report.json');
  await fs.writeJson(jsonPath, report, { spaces: 2 });

  const templatePath = path.resolve(__dirname, 'templates', 'report.ejs');
  const html = await ejs.renderFile(templatePath, {
    url: report.url,
    timestamp: report.timestamp,
    scans: report.scans
  });

  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(120000);
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.emulateMediaType('screen').catch(() => {});
  await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
  await browser.close();

  return { jsonPath, pdfPath };
}

