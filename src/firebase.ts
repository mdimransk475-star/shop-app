import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
  UserCredential,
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

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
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

export function isEmailPasswordDisabledError(error: unknown): boolean {
  const lower = extractRawErrorText(error).toLowerCase();
  return (
    lower.includes('operation-not-allowed') ||
    lower.includes('operation_not_allowed') ||
    lower.includes('password_login_disabled') ||
    lower.includes('admin-only-operation') ||
    lower.includes('admin_only_operation')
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
      ? `এই ডোমেইনটি Firebase প্রজেক্ট "${FIREBASE_PROJECT_ID}"-এ অনুমোদিত নয়। Firebase Console > Authentication > Settings > Authorized domains-এ ডোমেইনটি যোগ করুন।`
      : `This domain is not authorized for Firebase project "${FIREBASE_PROJECT_ID}". Add it under Firebase Console > Authentication > Settings > Authorized domains.`;
  }
  if (lower.includes('admin-only-operation') || lower.includes('admin_only_operation')) {
    return lang === 'bn'
      ? `Firebase প্রজেক্ট "${FIREBASE_PROJECT_ID}"-এ নতুন অ্যাকাউন্ট তৈরি অ্যাডমিন দ্বারা সীমাবদ্ধ করা আছে। Authentication > Settings > User actions থেকে নতুন সাইন-আপ চালু করুন বা Google দিয়ে সাইন ইন করুন।`
      : `New user sign-up is restricted by Firebase project "${FIREBASE_PROJECT_ID}". Enable user sign-ups under Authentication > Settings > User actions or sign in with Google.`;
  }
  if (
    lower.includes('operation-not-allowed') ||
    lower.includes('operation_not_allowed') ||
    lower.includes('password_login_disabled')
  ) {
    return lang === 'bn'
      ? `সক্রিয় Firebase প্রজেক্ট "${FIREBASE_PROJECT_ID}"-এ Email/Password সাইন-ইন এখনও চালু (Save) করা হয়নি। Firebase Console-এ "${FIREBASE_PROJECT_ID}" প্রজেক্টটি নির্বাচন করে Authentication > Sign-in method > Email/Password চালু করে Save করুন।`
      : `Email/Password sign-in is disabled on the connected Firebase project "${FIREBASE_PROJECT_ID}". Make sure you selected project "${FIREBASE_PROJECT_ID}" in Firebase Console > Authentication > Sign-in method, enabled Email/Password, and clicked Save.`;
  }
  if (lower.includes('user-disabled')) {
    return lang === 'bn'
      ? 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।'
      : 'This account has been disabled. Please contact support.';
  }
  if (lower.includes('invalid-credential') || lower.includes('wrong-password')) {
    return lang === 'bn'
      ? 'ইমেল বা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার যাচাই করুন।'
      : 'Incorrect email or password. Please check and try again.';
  }
  if (lower.includes('user-not-found') || lower.includes('email_not_found')) {
    return lang === 'bn'
      ? 'এই ইমেলে কোনো অ্যাকাউন্ট পাওয়া যায়নি। প্রথমে সাইন আপ করুন।'
      : 'No account found with this email. Please sign up first.';
  }
  if (lower.includes('email-already-in-use') || lower.includes('email-already-exists')) {
    return lang === 'bn'
      ? 'এই ইমেল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা আছে। অনুগ্রহ করে সাইন ইন করুন।'
      : 'An account already exists with this email. Please sign in instead.';
  }
  if (lower.includes('weak-password')) {
    return lang === 'bn'
      ? 'পাসওয়ার্ড অন্তত ৬ অক্ষরের হতে হবে।'
      : 'Password must be at least 6 characters long.';
  }
  if (lower.includes('missing-password')) {
    return lang === 'bn'
      ? 'অনুগ্রহ করে পাসওয়ার্ড লিখুন।'
      : 'Please enter your password.';
  }
  if (
    lower.includes('invalid-email') ||
    lower.includes('invalid_email') ||
    lower.includes('missing-email') ||
    lower.includes('missing_email')
  ) {
    return lang === 'bn'
      ? 'অনুগ্রহ করে একটি সঠিক নিবন্ধিত ইমেল ঠিকানা লিখুন।'
      : 'Please enter a valid registered email address.';
  }
  if (lower.includes('too-many-requests')) {
    return lang === 'bn'
      ? 'অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
      : 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('network-request-failed')) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ ব্যর্থ হয়েছে। নেটওয়ার্ক পরীক্ষা করে আবার চেষ্টা করুন।'
      : 'Network error during authentication. Please check your internet connection.';
  }

  // Firebase Storage errors
  if (isStorageBucketMissingError(error)) {
    return lang === 'bn'
      ? 'Firebase Storage বাকেট এখনও সক্রিয় করা হয়নি (404 Not Found)। Firebase Console → Storage → Get started-এ গিয়ে Storage চালু করুন এবং storage.rules পাবলিশ করুন — অথবা নিচের "কম্প্যাক্ট ফটো সেভ করুন" ব্যবহার করুন।'
      : 'Firebase Storage bucket is not initialized yet in this project (HTTP 404). Enable Storage in Firebase Console → Storage → Get started and publish storage.rules, or use "Save Compact Photo" below.';
  }
  if (lower.includes('storage/unauthenticated')) {
    return lang === 'bn'
      ? 'ছবি আপলোড করতে আপনার অ্যাকাউন্ট দিয়ে সাইন ইন করুন।'
      : 'Please sign in with your verified account to upload images.';
  }
  if (lower.includes('storage/unauthorized')) {
    return lang === 'bn'
      ? 'ছবি আপলোডের অনুমতি নেই (Storage Unauthorized)। আপনার মালিক অ্যাকাউন্ট দিয়ে সাইন ইন করেছেন কিনা এবং Firebase Storage Rules কনফিগার করা আছে কিনা দেখুন।'
      : 'Storage permission denied. Make sure you are signed in with the shop owner account and storage.rules is published.';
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
      ? 'অনুমতি নেই (Permission Denied): আপনি কেবল আপনার নিজের যাচাইকৃত দোকান ও তথ্যে পরিবর্তন করতে পারবেন। সঠিক যাচাইকৃত অ্যাকাউন্ট দিয়ে সাইন ইন করেছেন কিনা দেখুন।'
      : 'Permission denied: make sure you are signed in with the verified owner account that has permission for this action.';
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
      ? `অথেনটিকেশন ব্যর্থ হয়েছে: ${msg}`
      : `Authentication failed: ${msg}`;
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

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export interface EmailSignUpResult {
  credential: UserCredential;
  displayName: string;
  verificationEmailSent: boolean;
  verificationErrorCode?: string;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<EmailSignUpResult> {
  const cleanEmail = email.trim();
  const cleanName = displayName.trim().slice(0, 120);
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);

  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName });
    try {
      await cred.user.reload();
      await cred.user.getIdToken(true);
    } catch {
      // ignore non-fatal profile reload error
    }
  }

  let verificationEmailSent = false;
  let verificationErrorCode: string | undefined;
  try {
    await sendEmailVerification(cred.user);
    verificationEmailSent = true;
  } catch (err) {
    verificationErrorCode =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : 'unknown';
  }

  return {
    credential: cred,
    displayName: cred.user.displayName || cleanName,
    verificationEmailSent,
    verificationErrorCode,
  };
}

export async function resendVerificationEmail(user: User) {
  return sendEmailVerification(user);
}

export async function sendPasswordResetForEmail(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function signOutGoogle() {
  return signOut(auth);
}
