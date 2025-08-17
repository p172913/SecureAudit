export type Issue = { title: string; detail: string };

export type ScannerResult = {
  issues: Issue[];
  raw?: any; // raw scanner JSON if you want to store it
};

export type FullReport = {
  url: string;
  timestamp: string;
  scans: {
    ZAP?: ScannerResult;
    Trivy?: ScannerResult;
    Nikto?: ScannerResult;
    W3af?: ScannerResult;
    Masscan?: ScannerResult;
    Nmap?: ScannerResult;
    TestSSL?: ScannerResult;
    SSLyze?: ScannerResult;
    OpenVAS?: ScannerResult;
  };
};