import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, (firebaseConfig as any).firestoreDatabaseId);
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});

const baseGoogleProvider = new GoogleAuthProvider();
baseGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export const DRIVE_AND_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export const WORKSPACE_SCOPES = [
  ...DRIVE_AND_SHEETS_SCOPES,
  GMAIL_SEND_SCOPE,
] as const;

// In-memory token cache (never stored in localStorage or sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleTokenExpiresAt = 0;
let cachedTokenIncludesGmail = false;
const workspaceTokenListeners = new Set<() => void>();

function emitGoogleWorkspaceTokenChange() {
  for (const listener of workspaceTokenListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeGoogleWorkspaceToken(listener: () => void): () => void {
  workspaceTokenListeners.add(listener);
  return () => {
    workspaceTokenListeners.delete(listener);
  };
}

export type SignInPortal = 'full-timer' | 'intern' | 'leadership';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((providerItem) => ({
          providerId: providerItem.providerId,
          email: providerItem.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

function isOAuthVerificationOrDeniedError(err: any): boolean {
  const msg = String(err?.message || err?.code || '').toLowerCase();
  return (
    msg.includes('access_denied') ||
    msg.includes('403') ||
    msg.includes('verification') ||
    msg.includes('admin_policy_enforced')
  );
}

function createWorkspaceProvider(includeGmail = true, loginHintEmail?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_AND_SHEETS_SCOPES) {
    provider.addScope(scope);
  }
  if (includeGmail) {
    provider.addScope(GMAIL_SEND_SCOPE);
  }
  if (loginHintEmail) {
    provider.setCustomParameters({ login_hint: loginHintEmail });
  } else {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  return provider;
}

export async function signInWithGoogle(
  _portal: SignInPortal = 'full-timer'
): Promise<{ user: User; gmailAccessToken: string | null }> {
  // Use standard Firebase Google Sign-In (OpenID profile + email only) at login so
  // Interns, Executives, and Leadership never hit unverified OAuth 403 access_denied screens.
  // Drive, Sheets, and Gmail permissions are requested on-demand inside the app when needed.
  try {
    const result = await signInWithPopup(auth, baseGoogleProvider);
    cachedGoogleAccessToken = null;
    cachedGoogleTokenExpiresAt = 0;
    cachedTokenIncludesGmail = false;
    emitGoogleWorkspaceTokenChange();
    return { user: result.user, gmailAccessToken: null };
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google Sign-In popup was closed before completing. Please try again.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
    }
    throw err;
  }
}

export async function signInWithGoogleBasic(
  portal: SignInPortal = 'full-timer'
): Promise<{ user: User; gmailAccessToken: null }> {
  const res = await signInWithGoogle(portal);
  return { user: res.user, gmailAccessToken: null };
}

export async function signInWithGoogleWorkspace(
  _portal: SignInPortal = 'full-timer'
): Promise<{ user: User; gmailAccessToken: string | null }> {
  const provider = createWorkspaceProvider(true);
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedGoogleAccessToken = credential?.accessToken ?? null;
    cachedGoogleTokenExpiresAt = cachedGoogleAccessToken ? Date.now() + 50 * 60 * 1000 : 0;
    cachedTokenIncludesGmail = Boolean(cachedGoogleAccessToken);
    emitGoogleWorkspaceTokenChange();
    return { user: result.user, gmailAccessToken: cachedGoogleAccessToken };
  } catch (err: any) {
    if (isOAuthVerificationOrDeniedError(err)) {
      const e = new Error(
        'Google Workspace permissions (Drive / Sheets / Mail) are restricted to approved OAuth Test Users. Please sign in normally.'
      ) as Error & { code?: string };
      e.code = 'OAUTH_UNVERIFIED_BLOCKED';
      throw e;
    }
    throw err;
  }
}

export async function reconnectGoogleWorkspace(
  mode: 'all' | 'drive' | 'gmail' = 'all'
): Promise<string | null> {
  const includeGmail = mode === 'all' || mode === 'gmail';
  const provider = createWorkspaceProvider(includeGmail, auth.currentUser?.email);
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedGoogleAccessToken = credential?.accessToken ?? null;
    cachedGoogleTokenExpiresAt = cachedGoogleAccessToken ? Date.now() + 50 * 60 * 1000 : 0;
    cachedTokenIncludesGmail = Boolean(cachedGoogleAccessToken) && includeGmail;
    emitGoogleWorkspaceTokenChange();
    return cachedGoogleAccessToken;
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    if (
      isOAuthVerificationOrDeniedError(err) ||
      code === 'auth/popup-closed-by-user'
    ) {
      throw new Error(
        'Google Workspace permissions (Drive / Sheets / Mail) are currently restricted to approved OAuth Test Users in Google Cloud Console. You can still use the app, upload photos, and download PDF / Excel reports without connecting Drive.'
      );
    }
    throw err;
  }
}

export function getGoogleWorkspaceAccessToken(): string | null {
  if (!cachedGoogleAccessToken) return null;
  if (cachedGoogleTokenExpiresAt > 0 && Date.now() > cachedGoogleTokenExpiresAt) {
    cachedGoogleAccessToken = null;
    cachedGoogleTokenExpiresAt = 0;
    cachedTokenIncludesGmail = false;
    emitGoogleWorkspaceTokenChange();
    return null;
  }
  return cachedGoogleAccessToken;
}

export async function ensureGoogleDriveAccessToken(): Promise<string | null> {
  const existing = getGoogleWorkspaceAccessToken();
  if (existing) return existing;
  try {
    return await reconnectGoogleWorkspace('all');
  } catch {
    return null;
  }
}

export async function ensureGmailAccessToken(): Promise<string | null> {
  const existing = getGoogleWorkspaceAccessToken();
  if (existing && cachedTokenIncludesGmail) return existing;
  return await reconnectGoogleWorkspace('all');
}

export function getGmailAccessToken(): string | null {
  const existing = getGoogleWorkspaceAccessToken();
  return existing && cachedTokenIncludesGmail ? existing : null;
}

export function clearGoogleWorkspaceAccessToken() {
  cachedGoogleAccessToken = null;
  cachedGoogleTokenExpiresAt = 0;
  cachedTokenIncludesGmail = false;
  emitGoogleWorkspaceTokenChange();
}

export async function getIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return await user.getIdToken(forceRefresh);
}

export function subscribeAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      clearGoogleWorkspaceAccessToken();
    }
    callback(user);
  });
}

export async function logoutUser() {
  clearGoogleWorkspaceAccessToken();
  await auth.signOut();
}
