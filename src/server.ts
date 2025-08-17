// import express from 'express';
// import fs from 'fs-extra';
// import path from 'path';

// const app = express();
// app.use(express.json());
// // Prefer serving Vite build in production (web/dist). Fallback to build/web if present
// app.use(express.static(path.resolve('web', 'dist')));
// app.use(express.static(path.resolve('build', 'web')));

// app.get('/api/reports', async (req, res) => {
//   const base = path.resolve('reports');
//   if (!await fs.pathExists(base)) return res.json([]);
//   const items = await fs.readdir(base);
//   const data = await Promise.all(items.map(async id => {
//     const pdf = path.join(base, id, 'report.pdf');
//     const json = path.join(base, id, 'report.json');
//     const pdfExists = await fs.pathExists(pdf);
//     const jsonExists = await fs.pathExists(json);
//     const stats = pdfExists ? await fs.stat(pdf) : null;
//     return {
//       id,
//       timestamp: Number(id),
//       size: stats?.size ?? 0,
//       hasPdf: pdfExists,
//       jsonPath: jsonExists ? `/api/reports/${id}/json` : null
//     };
//   }));
//   // newest first
//   res.json(data.sort((a, b) => b.timestamp - a.timestamp));
// });

// app.get('/api/reports/:id/pdf', (req, res) => {
//   const pdfPath = path.join('reports', req.params.id, 'report.pdf');
//   res.sendFile(path.resolve(pdfPath));
// });

// app.get('/api/reports/:id/json', (req, res) => {
//   const jsonPath = path.join('reports', req.params.id, 'report.json');
//   res.sendFile(path.resolve(jsonPath));
// });

// // SPA fallback for unknown routes
// app.get('*', (req, res) => {
//   const candidate = path.resolve('web', 'dist', 'index.html');
//   const fallback = path.resolve('build', 'web', 'index.html');
//   if (fs.existsSync(candidate)) return res.sendFile(candidate);
//   if (fs.existsSync(fallback)) return res.sendFile(fallback);
//   res.status(404).send('Not Found');
// });

// const PORT = process.env.PORT || 4000;
// app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
// src/server.ts
import express from "express";
import fs from "fs";
import path from "path";

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;
const reportsDir = path.resolve(process.cwd(), "reports");

// serve built frontend in production (optional)
// app.use(express.static(path.resolve(process.cwd(), "build", "web")));

app.get("/api/reports", (req, res) => {
  if (!fs.existsSync(reportsDir)) return res.json([]);
  const entries = fs.readdirSync(reportsDir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(d => d.name)
    .sort((a, b) => b.localeCompare(a)); // newest first

  const data = entries.map(id => {
    const folder = path.join(reportsDir, id);
    const jsonPath = path.join(folder, "report.json");
    const pdfPath = path.join(folder, "report.pdf");
    const hasJson = fs.existsSync(jsonPath);
    const hasPdf = fs.existsSync(pdfPath);
    let meta = { id, timestamp: id, hasJson, hasPdf, jsonUrl: null as string | null, pdfUrl: null as string | null };
    if (hasJson) meta.jsonUrl = `/api/reports/${id}/json`;
    if (hasPdf) meta.pdfUrl = `/api/reports/${id}/pdf`;
    return meta;
  });

  res.json(data);
});

app.get("/api/reports/:id/json", (req, res) => {
  const jsonPath = path.join(reportsDir, req.params.id, "report.json");
  if (!fs.existsSync(jsonPath)) return res.status(404).send("Not found");
  res.sendFile(path.resolve(jsonPath));
});

app.get("/api/reports/:id/pdf", (req, res) => {
  const pdfPath = path.join(reportsDir, req.params.id, "report.pdf");
  if (!fs.existsSync(pdfPath)) return res.status(404).send("Not found");
  res.sendFile(path.resolve(pdfPath));
});

app.listen(PORT, () => {
  console.log(`Backend listening: http://localhost:${PORT}`);
});
