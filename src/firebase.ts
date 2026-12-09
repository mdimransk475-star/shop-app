import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { Language } from './types/parchi';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const APP_ADMIN_EMAIL = 'mdimransk475@gmail.com';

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
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function extractRawErrorText(error: unknown): string {
  const raw =
    error && typeof error === 'object' && 'code' in error
      ? `${String((error as { code: unknown }).code)} ${error instanceof Error ? error.message : ''}`
      : error instanceof Error
        ? error.message
        : String(error || '');

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
      if (parsed.error) return parsed.error;
    } catch {
      // fall through
    }
  }
  return raw;
}

export function formatFirebaseErrorMessage(
  error: unknown,
  lang: Language,
  fallbackContext: 'auth' | 'read' | 'write' | 'delete' | 'sync' = 'write'
): string {
  const msg = extractRawErrorText(error);
  const lower = msg.toLowerCase();

  // Firebase Auth errors
  if (lower.includes('popup-closed-by-user')) {
    return lang === 'bn'
      ? 'Google সাইন ইন পপআপ বন্ধ করা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      : 'Google sign-in popup was closed. Please try again.';
  }
  if (lower.includes('popup-blocked')) {
    return lang === 'bn'
      ? 'ব্রাউজার সাইন-ইন পপআপ ব্লক করেছে। অনুগ্রহ করে পপআপ অনুমতি দিন এবং আবার চেষ্টা করুন।'
      : 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
  }
  if (lower.includes('unauthorized-domain')) {
    return lang === 'bn'
      ? 'এই ডোমেইনটি Firebase Authentication-এ অনুমোদিত নয়। Firebase Console > Authentication > Settings > Authorized domains-এ ডোমেইনটি যোগ করুন।'
      : 'This domain is not authorized for Firebase Auth. Add it in Firebase Console > Authentication > Settings > Authorized domains.';
  }
  if (lower.includes('operation-not-allowed')) {
    return lang === 'bn'
      ? 'Firebase Console-এ Google সাইন-ইন সক্রিয় করা নেই। Authentication > Sign-in method থেকে Google চালু করুন।'
      : 'Google sign-in is not enabled in Firebase Console. Enable Google under Authentication > Sign-in method.';
  }
  if (lower.includes('network-request-failed')) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ ব্যর্থ হয়েছে। নেটওয়ার্ক পরীক্ষা করে আবার চেষ্টা করুন।'
      : 'Network error during sign-in. Please check your internet connection.';
  }

  // Firestore errors
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return lang === 'bn'
      ? 'অনুমতি নেই (Permission Denied): আপনি কেবল আপনার নিজের নিবন্ধিত দোকান ও পণ্যে পরিবর্তন করতে পারবেন। সঠিক Google অ্যাকাউন্ট দিয়ে সাইন ইন করেছেন কিনা দেখুন।'
      : 'Permission denied: you can only modify your own shops and products with a verified Google account.';
  }
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return lang === 'bn'
      ? 'Firestore-এর দৈনিক ফ্রি কোটা শেষ হয়ে গেছে। আগামীকাল (Pacific মধ্যরাত) আবার রিসেট হবে।'
      : 'Firestore daily free quota exceeded. It resets tomorrow at midnight Pacific.';
  }
  if (lower.includes('unavailable') || lower.includes('client is offline')) {
    return lang === 'bn'
      ? 'Firestore সার্ভারের সাথে সংযোগ করা যাচ্ছে না। ইন্টারনেট সংযোগ পরীক্ষা করুন।'
      : 'Cannot reach Firestore right now. Please check your internet connection.';
  }
  if (lower.includes('200kb') || lower.includes('exceeds')) {
    return lang === 'bn'
      ? 'ছবির আকার ২০০ KB-এর বেশি। অনুগ্রহ করে ছোট ছবি ব্যবহার করুন।'
      : 'Image exceeds the 200KB limit. Please choose a smaller photo.';
  }

  if (fallbackContext === 'auth') {
    return lang === 'bn'
      ? `Google সাইন-ইন ব্যর্থ হয়েছে: ${msg}`
      : `Google sign-in failed: ${msg}`;
  }
  if (fallbackContext === 'read') {
    return lang === 'bn'
      ? `Firestore থেকে তথ্য লোড করতে সমস্যা হয়েছে: ${msg}`
      : `Could not load data from Firestore: ${msg}`;
  }
  if (fallbackContext === 'delete') {
    return lang === 'bn'
      ? `Firestore থেকে মুছতে ব্যর্থ হয়েছে: ${msg}`
      : `Could not delete from Firestore: ${msg}`;
  }
  if (fallbackContext === 'sync') {
    return lang === 'bn'
      ? `লোকাল দোকান Firestore-এ সিঙ্ক করতে সমস্যা হয়েছে: ${msg}`
      : `Could not sync local shops to Firestore: ${msg}`;
  }
  return lang === 'bn'
    ? `Firestore-এ সেভ করতে সমস্যা হয়েছে: ${msg}`
    : `Could not save to Firestore: ${msg}`;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutGoogle() {
  return signOut(auth);
}
