import { SignInPortal } from './firebase';

let cachedServerSharedUrl: string | null = null;

function normalizeStandaloneOrigin(raw: string): string {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  return clean.replace('://ais-dev-', '://ais-pre-');
}

export function getImmediateStandaloneBaseUrl(): string {
  if (typeof window === 'undefined') return cachedServerSharedUrl || '';
  if (cachedServerSharedUrl && !cachedServerSharedUrl.includes('aistudio.google.com')) {
    return cachedServerSharedUrl;
  }
  const origin = normalizeStandaloneOrigin(window.location.origin);
  if (origin && !origin.includes('aistudio.google.com')) {
    return origin;
  }
  return '';
}

export async function resolveStandaloneBaseUrl(): Promise<string> {
  const immediate = getImmediateStandaloneBaseUrl();
  try {
    const res = await fetch('/api/public/app-config');
    if (res.ok) {
      const data = await res.json();
      const url = normalizeStandaloneOrigin(data?.sharedAppUrl || '');
      if (url && !url.includes('aistudio.google.com')) {
        cachedServerSharedUrl = url;
        return url;
      }
    }
  } catch {
    // ignore and use client fallback
  }
  return immediate;
}

export function buildShareAppUrl(baseUrl: string, portal?: SignInPortal | 'all'): string {
  const cleanBase = normalizeStandaloneOrigin(baseUrl);
  if (!cleanBase) return '';
  if (!portal || portal === 'all') return cleanBase;
  return `${cleanBase}/?portal=${encodeURIComponent(portal)}`;
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
