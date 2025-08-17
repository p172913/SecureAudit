// import React, { useEffect, useMemo, useState } from 'react';

// type Report = { id: string; timestamp: number; size: number; hasPdf: boolean; jsonPath?: string | null };
// type ReportDetails = { timestamp?: string; url?: string };

// export default function Dashboard() {
//   const [reports, setReports] = useState<Report[]>([]);
//   const [detailsById, setDetailsById] = useState<Record<string, ReportDetails>>({});

//   useEffect(() => {
//     fetch('/api/reports')
//       .then(r => r.json())
//       .then((items: Report[]) => setReports(items))
//       .catch(console.error);
//   }, []);

//   // Fetch details (JSON) to get human-friendly timestamp/url when available
//   useEffect(() => {
//     const abort = new AbortController();
//     const toFetch = reports.filter(r => r.jsonPath && !detailsById[r.id]);
//     if (toFetch.length === 0) return;
//     (async () => {
//       const entries = await Promise.all(toFetch.map(async r => {
//         try {
//           const res = await fetch(r.jsonPath!, { signal: abort.signal });
//           if (!res.ok) throw new Error(String(res.status));
//           const json = await res.json();
//           return [r.id, { timestamp: json.timestamp as string | undefined, url: json.url as string | undefined }] as const;
//         } catch {
//           return [r.id, {}] as const;
//         }
//       }));
//       setDetailsById(prev => ({ ...prev, ...Object.fromEntries(entries) }));
//     })();
//     return () => abort.abort();
//   }, [reports, detailsById]);

//   const items = useMemo(() => {
//     // Sort by numeric timestamp when valid; otherwise keep original order
//     return [...reports].sort((a, b) => (isFinite(a.timestamp) ? a.timestamp : 0) - (isFinite(b.timestamp) ? b.timestamp : 0)).reverse();
//   }, [reports]);

//   const formatWhen = (r: Report): string => {
//     const details = detailsById[r.id];
//     if (details?.timestamp) return details.timestamp;
//     if (isFinite(r.timestamp) && r.timestamp > 0) return new Date(r.timestamp).toLocaleString();
//     // Fallback: show folder name
//     return r.id;
//   };

//   return (
//     <div style={{ padding: 18 }}>
//       <h1>Scan Reports</h1>
//       {items.length === 0 && <div>No reports yet</div>}
//       <div style={{ display: 'grid', gap: 12 }}>
//         {items.map(r => (
//           <div key={r.id} style={{ border: '1px solid #ddd', padding: 12 }}>
//             <div>
//               <strong>{formatWhen(r)}</strong>
//               {detailsById[r.id]?.url ? <span style={{ marginLeft: 8, color: '#666' }}>• {detailsById[r.id]!.url}</span> : null}
//               <span style={{ marginLeft: 8 }}>— {(r.size / 1024).toFixed(1)} KB</span>
//             </div>
//             <div style={{ marginTop: 8 }}>
//               {r.hasPdf ? (
//                 <iframe src={`/api/reports/${r.id}/pdf`} style={{ width: '100%', height: 480, border: 0 }} title={r.id} />
//               ) : <div>No PDF available</div>}
//             </div>
//           </div>
//         ))}
//       </div>
//     </div>
//   );
// }
// web/src/components/Dashboard.tsx
import { useEffect, useMemo, useState } from "react";

type ReportMeta = {
  id: string;
  timestamp: string;
  hasPdf: boolean;
  pdfUrl: string | null;
  jsonUrl: string | null;
};

type Issue = { title: string; detail: string };
type ReportJson = {
  url?: string;
  timestamp?: string;
  scans?: Record<string, { issues?: Issue[] } | undefined>;
};

export default function Dashboard() {
  const [reports, setReports] = useState<ReportMeta[]>([]);
  const [detailsById, setDetailsById] = useState<Record<string, ReportJson>>({});

  const fetchReports = () => {
    fetch("/api/reports")
      .then(r => r.json())
      .then(setReports)
      .catch(console.error);
  };

  useEffect(() => {
    fetchReports();
    const timer = setInterval(fetchReports, 5000); // poll every 5s
    return () => clearInterval(timer);
  }, []);

  // Fetch each report.json for details and scan content
  useEffect(() => {
    const abort = new AbortController();
    const missing = reports.filter(r => r.jsonUrl && !detailsById[r.id]);
    if (missing.length === 0) return;
    (async () => {
      const entries = await Promise.all(
        missing.map(async r => {
          try {
            const res = await fetch(r.jsonUrl!, { signal: abort.signal });
            if (!res.ok) throw new Error(String(res.status));
            const json = (await res.json()) as ReportJson;
            return [r.id, json] as const;
          } catch {
            return [r.id, {}] as const;
          }
        })
      );
      setDetailsById(prev => ({ ...prev, ...Object.fromEntries(entries) }));
    })();
    return () => abort.abort();
  }, [reports, detailsById]);

  const items = useMemo(() => reports, [reports]);

  const parseIsoFromFolderId = (id: string): Date | null => {
    const m = id.match(/^(\d{4}-\d{2}-\d{2}T)(\d{2})-(\d{2})-(\d{2})-(\d{3,4})Z$/);
    if (!m) return null;
    const iso = `${m[1]}${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`;
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  };

  const formatWhen = (r: ReportMeta): string => {
    const details = detailsById[r.id];
    if (details?.timestamp) return details.timestamp;
    const fromId = parseIsoFromFolderId(r.timestamp) || parseIsoFromFolderId(r.id);
    if (fromId) return fromId.toLocaleString();
    const d = new Date(r.timestamp);
    if (!isNaN(d.getTime())) return d.toLocaleString();
    return r.id;
  };

  const renderScanIssues = (json: ReportJson | undefined) => {
    const scans = json?.scans || {};
    const tools = Object.keys(scans);
    if (tools.length === 0) return <div>No scan data</div>;
    return (
      <div style={{ display: "grid", gap: 12 }}>
        {tools.map(tool => {
          const issues = scans[tool]?.issues || [];
          return (
            <div key={tool} style={{ border: "1px solid #ddd", padding: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>{tool} — {issues.length} issue{issues.length === 1 ? "" : "s"}</div>
              {issues.length === 0 ? (
                <div style={{ color: "#666" }}>No issues found.</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {issues.map((i, idx) => (
                    <li key={idx}>
                      <div style={{ fontWeight: 500 }}>{i.title}</div>
                      {i.detail ? <div style={{ color: "#444", whiteSpace: "pre-wrap" }}>{i.detail}</div> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ padding: 24 }}>
      <h1>Scan Reports</h1>
      {items.length === 0 && <div>No reports yet</div>}
      {items.map(r => {
        const json = detailsById[r.id];
        return (
          <div key={r.id} style={{ marginBottom: 24, border: "1px solid #eee", padding: 12 }}>
            <div>
              <strong>{formatWhen(r)}</strong>
              {json?.url ? <span style={{ marginLeft: 8, color: "#666" }}>• {json.url}</span> : null}
              {r.pdfUrl ? <a href={r.pdfUrl} target="_blank" rel="noreferrer" style={{ marginLeft: 12 }}>Open PDF</a> : null}
            </div>
            <div style={{ marginTop: 8 }}>
              {r.jsonUrl ? (
                json ? renderScanIssues(json) : <div>Loading...</div>
              ) : (
                <div>No JSON available</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
