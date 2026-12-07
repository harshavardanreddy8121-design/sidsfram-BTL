import { clearGoogleWorkspaceAccessToken, getGoogleWorkspaceAccessToken, getIdToken } from './firebase';

export interface ApiRequestOptions extends RequestInit {
  responseType?: 'json' | 'blob';
}

export async function apiFetch<T = any>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { responseType, ...fetchOptions } = options;

  const makeRequest = async (forceRefresh: boolean) => {
    const idToken = await getIdToken(forceRefresh);
    if (!idToken) {
      throw new Error('Authentication required. Please sign in.');
    }

    const headers = new Headers(fetchOptions.headers || {});
    headers.set('Authorization', `Bearer ${idToken}`);

    const googleToken = getGoogleWorkspaceAccessToken();
    if (googleToken) {
      headers.set('X-Gmail-Access-Token', googleToken);
      headers.set('X-Google-Access-Token', googleToken);
    }

    if (!(fetchOptions.body instanceof FormData) && !headers.has('Content-Type') && fetchOptions.body) {
      headers.set('Content-Type', 'application/json');
    }

    return fetch(path, { ...fetchOptions, headers });
  };

  let res = await makeRequest(false);
  if (res.status === 401) {
    const peekText = await res.clone().text().catch(() => '');
    if (!peekText.includes('DRIVE_AUTH_REQUIRED')) {
      res = await makeRequest(true);
    }
  }

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    let errCode: string | undefined;
    const rawText = await res.text().catch(() => '');
    if (rawText) {
      try {
        const errBody = JSON.parse(rawText);
        if (errBody?.error) errMsg = errBody.error;
        if (errBody?.code) errCode = errBody.code;
      } catch {
        errMsg = rawText.slice(0, 220);
      }
    }
    if (errCode === 'DRIVE_AUTH_REQUIRED') {
      clearGoogleWorkspaceAccessToken();
    }
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = errCode;
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (
    responseType === 'blob' ||
    contentType.includes('application/pdf') ||
    contentType.startsWith('image/') ||
    contentType.startsWith('video/')
  ) {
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
