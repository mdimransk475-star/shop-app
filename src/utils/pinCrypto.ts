const PBKDF2_ITERATIONS_PIN = 100000;
const PBKDF2_ITERATIONS_OTP = 50000;

export const SHOP_PIN_ALGO = 'PBKDF2-SHA256-100000';
export const SHOP_PIN_VERSION = 2;

export interface HashedPinRecord {
  pinHash: string;
  pinSalt: string;
  pinAlgo: string;
  pinVersion: number;
}

export interface HashedOtpRecord {
  otpHash: string;
  otpSalt: string;
}

function getCryptoApi(): Crypto {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error(
      'Web Crypto API is required for secure Shop PIN encryption. Please use HTTPS or a modern browser.'
    );
  }
  return globalThis.crypto;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = String(hex || '').trim().toLowerCase();
  if (!/^[a-f0-9]+$/.test(clean) || clean.length % 2 !== 0) {
    return new Uint8Array(new ArrayBuffer(0));
  }
  const out = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function generateSaltHex(byteLength = 16): string {
  const cryptoApi = getCryptoApi();
  const bytes = new Uint8Array(byteLength);
  cryptoApi.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function generateNumericOtp(digits = 6): string {
  const cryptoApi = getCryptoApi();
  const max = Math.pow(10, digits);
  const limit = Math.floor(0xffffffff / max) * max;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    cryptoApi.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return String(val % max).padStart(digits, '0');
}

export async function hashSecretWithSalt(
  secret: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS_PIN
): Promise<string> {
  const cryptoApi = getCryptoApi();
  const encoder = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(String(secret)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  if (!left || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

export async function createHashedPinRecord(
  pin: string
): Promise<HashedPinRecord> {
  const clean = String(pin || '').trim();
  const pinSalt = generateSaltHex(16);
  const pinHash = await hashSecretWithSalt(
    clean,
    pinSalt,
    PBKDF2_ITERATIONS_PIN
  );
  return {
    pinHash,
    pinSalt,
    pinAlgo: SHOP_PIN_ALGO,
    pinVersion: SHOP_PIN_VERSION,
  };
}

export async function verifyPinAgainstHashRecord(
  enteredPin: string,
  pinHash: string,
  pinSalt: string,
  iterations = PBKDF2_ITERATIONS_PIN
): Promise<boolean> {
  if (!pinHash || !pinSalt) return false;
  const candidateHash = await hashSecretWithSalt(
    String(enteredPin || '').trim(),
    pinSalt,
    iterations
  );
  return constantTimeEqualHex(candidateHash, pinHash);
}

export async function createHashedOtpRecord(
  otp: string
): Promise<HashedOtpRecord> {
  const otpSalt = generateSaltHex(16);
  const otpHash = await hashSecretWithSalt(
    String(otp || '').trim(),
    otpSalt,
    PBKDF2_ITERATIONS_OTP
  );
  return { otpHash, otpSalt };
}

export async function verifyOtpAgainstHashRecord(
  enteredOtp: string,
  otpHash: string,
  otpSalt: string
): Promise<boolean> {
  if (!otpHash || !otpSalt) return false;
  const candidateHash = await hashSecretWithSalt(
    String(enteredOtp || '').trim(),
    otpSalt,
    PBKDF2_ITERATIONS_OTP
  );
  return constantTimeEqualHex(candidateHash, otpHash);
}

export function maskEmailAddress(email: string): string {
  const trimmed = String(email || '').trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 1) return trimmed;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const maskedLocal =
    local.length <= 2
      ? `${local[0]}*`
      : `${local[0]}${'*'.repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}`;
  return `${maskedLocal}@${domain}`;
}
