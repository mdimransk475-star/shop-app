import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';
import { Language } from './types/parchi';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(
  app,
  firebaseConfig.storageBucket
    ? `gs://${firebaseConfig.storageBucket}`
    : undefined
);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const APP_ADMIN_EMAIL = 'mdimransk475@gmail.com';

export function isPrimaryAdminUser(user: User | null): boolean {
  return Boolean(
    user && user.emailVerified && user.email === APP_ADMIN_EMAIL
  );
}

export async function checkIsAdminUser(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === APP_ADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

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
  let base = '';
  let serverResponse = '';
  let statusCode = '';

  if (error && typeof error === 'object') {
    const obj = error as {
      code?: unknown;
      status?: unknown;
      serverResponse?: unknown;
      customData?: { serverResponse?: unknown };
      message?: unknown;
    };
    const codePart = obj.code ? String(obj.code) : '';
    const msgPart =
      error instanceof Error
        ? error.message
        : obj.message
          ? String(obj.message)
          : '';
    base = `${codePart} ${msgPart}`.trim();
    if (obj.status) statusCode = String(obj.status);
    if (obj.serverResponse) {
      serverResponse = String(obj.serverResponse);
    } else if (obj.customData?.serverResponse) {
      serverResponse = String(obj.customData.serverResponse);
    }
  } else {
    base = String(error || '');
  }

  if (base.startsWith('{')) {
    try {
      const parsed = JSON.parse(base) as Partial<FirestoreErrorInfo>;
      if (parsed.error) return parsed.error;
    } catch {
      // fall through
    }
  }

  return [base, statusCode ? `status:${statusCode}` : '', serverResponse]
    .filter(Boolean)
    .join(' ');
}

export function isStorageBucketMissingError(error: unknown): boolean {
  const text = extractRawErrorText(error).toLowerCase();
  return (
    text.includes('nosuchbucket') ||
    text.includes('storage-bucket-not-found') ||
    (text.includes('storage/unknown') &&
      (text.includes('404') || text.includes('not found')))
  );
}

export function formatFirebaseErrorMessage(
  error: unknown,
  lang: Language,
  fallbackContext: 'auth' | 'read' | 'write' | 'delete' | 'sync' | 'upload' = 'write'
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

  // Firebase Storage errors
  if (isStorageBucketMissingError(error)) {
    return lang === 'bn'
      ? 'Firebase Storage বাকেট এখনও সক্রিয় করা হয়নি (404 Not Found)। Firebase Console → Storage → Get started-এ গিয়ে Storage চালু করুন এবং storage.rules পাবলিশ করুন — অথবা নিচের "কম্প্যাক্ট ফটো সেভ করুন" ব্যবহার করুন।'
      : 'Firebase Storage bucket is not initialized yet in this project (HTTP 404). Enable Storage in Firebase Console → Storage → Get started and publish storage.rules, or use "Save Compact Photo" below.';
  }
  if (lower.includes('storage/unauthenticated')) {
    return lang === 'bn'
      ? 'ছবি আপলোড করতে Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।'
      : 'Please sign in with your verified Google account to upload images.';
  }
  if (lower.includes('storage/unauthorized')) {
    return lang === 'bn'
      ? 'ছবি আপলোডের অনুমতি নেই (Storage Unauthorized)। আপনার Google অ্যাকাউন্ট দিয়ে সাইন ইন করেছেন কিনা এবং Firebase Storage Rules কনফিগার করা আছে কিনা দেখুন।'
      : 'Storage permission denied. Make sure you are signed in with the shop owner Google account and storage.rules is published.';
  }
  if (lower.includes('storage/canceled')) {
    return lang === 'bn'
      ? 'ছবি আপলোড বাতিল করা হয়েছে।'
      : 'Image upload was canceled.';
  }
  if (lower.includes('storage/quota-exceeded')) {
    return lang === 'bn'
      ? 'Firebase Storage-এর ফ্রি কোটা পূর্ণ হয়েছে।'
      : 'Firebase Storage quota exceeded.';
  }
  if (lower.includes('storage/retry-limit-exceeded')) {
    return lang === 'bn'
      ? 'নেটওয়ার্ক ধীর হওয়ার কারণে ছবি আপলোড সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
      : 'Upload timed out due to slow network. Please try again.';
  }

  // Firestore errors
  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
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
      ? 'ছবির আকার সীমার চেয়ে বড়। অনুগ্রহ করে ছোট বা কম সাইজের ছবি ব্যবহার করুন।'
      : 'Image exceeds the size limit. Please choose a smaller photo.';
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
  if (fallbackContext === 'upload') {
    return lang === 'bn'
      ? `ছবি আপলোড করতে সমস্যা হয়েছে: ${msg}`
      : `Could not upload image: ${msg}`;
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
