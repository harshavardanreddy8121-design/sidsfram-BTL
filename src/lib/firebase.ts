import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const fullTimerProvider = new GoogleAuthProvider();
fullTimerProvider.addScope('https://www.googleapis.com/auth/gmail.send');
fullTimerProvider.addScope('https://www.googleapis.com/auth/drive.file');
fullTimerProvider.setCustomParameters({ prompt: 'select_account' });

const internProvider = new GoogleAuthProvider();
internProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory token cache (never stored in localStorage or sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleTokenExpiresAt = 0;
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

export type SignInPortal = 'full-timer' | 'intern';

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

export async function signInWithGoogle(
  portal: SignInPortal = 'full-timer'
): Promise<{ user: User; gmailAccessToken: string | null }> {
  const selectedProvider = portal === 'intern' ? internProvider : fullTimerProvider;
  const result = await signInWithPopup(auth, selectedProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (portal === 'full-timer' && credential?.accessToken) {
    cachedGoogleAccessToken = credential.accessToken;
    cachedGoogleTokenExpiresAt = Date.now() + 50 * 60 * 1000;
  } else {
    cachedGoogleAccessToken = null;
    cachedGoogleTokenExpiresAt = 0;
  }
  emitGoogleWorkspaceTokenChange();
  return { user: result.user, gmailAccessToken: cachedGoogleAccessToken };
}

export async function reconnectGoogleWorkspace(): Promise<string | null> {
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/gmail.send');
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  if (auth.currentUser?.email) {
    provider.setCustomParameters({ login_hint: auth.currentUser.email });
  } else {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGoogleAccessToken = credential?.accessToken ?? null;
  cachedGoogleTokenExpiresAt = cachedGoogleAccessToken ? Date.now() + 50 * 60 * 1000 : 0;
  emitGoogleWorkspaceTokenChange();
  return cachedGoogleAccessToken;
}

export function getGoogleWorkspaceAccessToken(): string | null {
  if (!cachedGoogleAccessToken) return null;
  if (cachedGoogleTokenExpiresAt > 0 && Date.now() > cachedGoogleTokenExpiresAt) {
    cachedGoogleAccessToken = null;
    cachedGoogleTokenExpiresAt = 0;
    emitGoogleWorkspaceTokenChange();
    return null;
  }
  return cachedGoogleAccessToken;
}

export function getGmailAccessToken(): string | null {
  return getGoogleWorkspaceAccessToken();
}

export function clearGoogleWorkspaceAccessToken() {
  cachedGoogleAccessToken = null;
  cachedGoogleTokenExpiresAt = 0;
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
