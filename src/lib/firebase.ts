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
fullTimerProvider.setCustomParameters({ prompt: 'select_account' });

const internProvider = new GoogleAuthProvider();
internProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory token cache (never stored in localStorage or sessionStorage)
let cachedGmailAccessToken: string | null = null;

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
  cachedGmailAccessToken = portal === 'full-timer' ? (credential?.accessToken ?? null) : null;
  return { user: result.user, gmailAccessToken: cachedGmailAccessToken };
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export async function getIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return await user.getIdToken();
}

export function subscribeAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedGmailAccessToken = null;
    }
    callback(user);
  });
}

export async function logoutUser() {
  cachedGmailAccessToken = null;
  await auth.signOut();
}
