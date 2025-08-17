// Minimal shims to satisfy TypeScript module resolution for ESM-style .js imports
// pointing to local .ts sources under NodeNext. This avoids IDE/linter TS2307 warnings.

import type { ScannerResult } from '../types.js';

declare module './scanners/testssl.js' {
  export function runTestSSL(target: string, outDir: string): Promise<ScannerResult>;
}

declare module './scanners/openvas.js' {
  export function runOpenVAS(target: string, outDir: string): Promise<ScannerResult>;
}

declare module './scanners/sslyze.js' {
  export function runSSLyze(target: string, outDir: string): Promise<ScannerResult>;
}

