import { getGmailAccessToken, getIdToken } from './firebase';

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const idToken = await getIdToken();
  if (!idToken) {
    throw new Error('Authentication required. Please sign in.');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${idToken}`);

  const gmailToken = getGmailAccessToken();
  if (gmailToken) {
    headers.set('X-Gmail-Access-Token', gmailToken);
  }

  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error) errMsg = errBody.error;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(errMsg);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    return (await res.blob()) as unknown as T;
  }

  return (await res.json()) as T;
}

export async function downloadReportPdf(
  payload: {
    event: Record<string, any>;
    sales: Record<string, any>[];
    feedback: Record<string, any>[];
    competitors: Record<string, any>[];
    trials: Record<string, any>[];
    leadsCount: number;
    reportData: Record<string, any>;
    reportVersion: number;
  },
  filename: string
) {
  const blob = await apiFetch<Blob>('/api/reports/pdf', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
