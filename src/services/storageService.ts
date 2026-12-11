import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { APP_ADMIN_EMAIL, auth, storage } from '../firebase';
import { Language, ProductImage } from '../types/parchi';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif)$/i;

const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB before optimization

export function validateProductImageFile(
  file: File,
  lang: Language
): string | null {
  if (!file) {
    return lang === 'bn'
      ? 'অনুগ্রহ করে একটি ছবির ফাইল নির্বাচন করুন।'
      : 'Please select an image file.';
  }
  const typeLower = (file.type || '').toLowerCase();
  const hasValidMime = ALLOWED_IMAGE_TYPES.has(typeLower);
  const hasValidExt = ALLOWED_IMAGE_EXTENSIONS.test(file.name || '');

  if (!hasValidMime && !(typeLower === '' && hasValidExt)) {
    return lang === 'bn'
      ? 'শুধুমাত্র JPG, PNG, WebP বা GIF ছবি আপলোড করা যাবে।'
      : 'Only JPG, PNG, WebP, or GIF image files are supported.';
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    return lang === 'bn'
      ? 'ছবির ফাইল ১০ MB-এর বেশি হতে পারবে না।'
      : 'Image file size must be 10 MB or less.';
  }
  return null;
}

export async function optimizeProductImageToBlob(
  file: File,
  maxDimension = 1080,
  quality = 0.84
): Promise<{ blob: Blob; contentType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
      img.onload = () => {
        const largestSide = Math.max(img.width, img.height);
        const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas optimization unavailable.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const targetType = 'image/jpeg';
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Could not optimize image.'));
              return;
            }
            resolve({ blob, contentType: targetType });
          },
          targetType,
          quality
        );
      };
      img.src = String(e.target?.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function safeSegment(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  return cleaned || fallback;
}

export interface UploadProductImageParams {
  file: File;
  ownerUid: string;
  shopId: string;
  productId: string;
  lang: Language;
  onProgress?: (percent: number) => void;
}

export async function uploadProductImageToStorage({
  file,
  ownerUid,
  shopId,
  productId,
  lang,
  onProgress,
}: UploadProductImageParams): Promise<ProductImage> {
  const validationErr = validateProductImageFile(file, lang);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'ছবি আপলোড করতে আগে Google দিয়ে সাইন ইন করুন।'
          : 'Please sign in with Google first to upload product images.'
      ),
      { code: 'storage/unauthenticated' }
    );
  }
  if (!user.emailVerified) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'ছবি আপলোড করতে ভেরিফায়েড Google অ্যাকাউন্ট প্রয়োজন।'
          : 'A verified Google account is required to upload images.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  // Ensure a fresh auth token is available for Firebase Storage security rules
  await user.getIdToken();

  const { blob, contentType } = await optimizeProductImageToBlob(
    file,
    1080,
    0.84
  );

  const imageId = `img_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const storagePath = `products/${safeSegment(ownerUid, user.uid)}/${safeSegment(
    shopId,
    'shop'
  )}/${safeSegment(productId, 'prod')}/${imageId}.jpg`;

  const storageRef = ref(storage, storagePath);

  return new Promise<ProductImage>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (err) => {
        reject(err);
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({
            id: imageId,
            url,
            storagePath,
            name: file.name.slice(0, 80),
            sizeBytes: blob.size,
            contentType,
            uploadedAt: new Date().toISOString(),
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteProductImageFromStorage(
  storagePath?: string
): Promise<void> {
  if (!storagePath || !storagePath.startsWith('products/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete old image from Storage:', err);
  }
}

export interface UploadShopPhotoParams {
  file: File;
  ownerUid: string;
  shopId: string;
  lang: Language;
  onProgress?: (percent: number) => void;
}

export interface UploadedShopPhotoResult {
  url: string;
  storagePath: string;
  sizeBytes: number;
  contentType: string;
}

export async function uploadShopPhotoToStorage({
  file,
  ownerUid,
  shopId,
  lang,
  onProgress,
}: UploadShopPhotoParams): Promise<UploadedShopPhotoResult> {
  const validationErr = validateProductImageFile(file, lang);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'দোকানের ছবি আপলোড করতে আগে Google দিয়ে সাইন ইন করুন।'
          : 'Please sign in with Google first to upload a shop photo.'
      ),
      { code: 'storage/unauthenticated' }
    );
  }
  if (!user.emailVerified) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'দোকানের ছবি আপলোড করতে ভেরিফায়েড Google অ্যাকাউন্ট প্রয়োজন।'
          : 'A verified Google account is required to upload a shop photo.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  await user.getIdToken();

  const { blob, contentType } = await optimizeProductImageToBlob(
    file,
    1200,
    0.85
  );

  const photoId = `shop_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const storagePath = `shops/${safeSegment(ownerUid, user.uid)}/${safeSegment(
    shopId,
    'shop'
  )}/${photoId}.jpg`;

  const storageRef = ref(storage, storagePath);

  return new Promise<UploadedShopPhotoResult>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (err) => {
        reject(err);
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({
            url,
            storagePath,
            sizeBytes: blob.size,
            contentType,
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteShopPhotoFromStorage(
  storagePath?: string
): Promise<void> {
  if (!storagePath || !storagePath.startsWith('shops/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete old shop photo from Storage:', err);
  }
}

export interface UploadHomepageImageParams {
  file: File;
  assetKey: string;
  lang: Language;
  onProgress?: (percent: number) => void;
}

export async function uploadHomepageImageToStorage({
  file,
  assetKey,
  lang,
  onProgress,
}: UploadHomepageImageParams): Promise<{ url: string; storagePath: string }> {
  const validationErr = validateProductImageFile(file, lang);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'ব্যানার আপলোড করতে Google দিয়ে সাইন ইন করুন।'
          : 'Please sign in with Google to upload homepage banners.'
      ),
      { code: 'storage/unauthenticated' }
    );
  }
  if (!user.emailVerified || user.email !== APP_ADMIN_EMAIL) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'কেবলমাত্র Primary Super Admin হোমপেজ ব্যানার আপলোড করতে পারবেন।'
          : 'Only the Primary Super Admin can upload homepage banners.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  await user.getIdToken();

  const { blob, contentType } = await optimizeProductImageToBlob(
    file,
    1400,
    0.85
  );

  const storagePath = `homepage/${safeSegment(
    assetKey,
    'banner'
  )}_${Date.now().toString(36)}.jpg`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (err) => reject(err),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({ url, storagePath });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteHomepageImageFromStorage(
  storagePath?: string
): Promise<void> {
  if (!storagePath || !storagePath.startsWith('homepage/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete old homepage banner from Storage:', err);
  }
}

export interface UploadTransportAssetParams {
  file: File;
  kind: 'driver_profile' | 'driver_licence' | 'vehicle_photo' | 'category_photo';
  driverUid?: string;
  vehicleId?: string;
  categoryId?: string;
  lang: Language;
  onProgress?: (percent: number) => void;
}

export async function uploadTransportAssetToStorage({
  file,
  kind,
  driverUid,
  vehicleId,
  categoryId,
  lang,
  onProgress,
}: UploadTransportAssetParams): Promise<{ url: string; storagePath: string }> {
  const validationErr = validateProductImageFile(file, lang);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'ছবি আপলোড করতে আগে Google দিয়ে সাইন ইন করুন।'
          : 'Please sign in with Google first to upload transport images.'
      ),
      { code: 'storage/unauthenticated' }
    );
  }
  if (!user.emailVerified) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'ছবি আপলোড করতে ভেরিফায়েড Google অ্যাকাউন্ট প্রয়োজন।'
          : 'A verified Google account is required to upload transport images.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  if (
    kind === 'category_photo' &&
    user.email !== APP_ADMIN_EMAIL
  ) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'কেবলমাত্র Primary Super Admin গাড়ির ক্যাটাগরি ছবি আপলোড করতে পারবেন।'
          : 'Only the Primary Super Admin can upload vehicle category photos.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  await user.getIdToken();

  const { blob, contentType } = await optimizeProductImageToBlob(
    file,
    1200,
    0.85
  );

  const unique = `${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
  const owner = safeSegment(driverUid || user.uid, user.uid);

  let storagePath = '';
  if (kind === 'driver_profile') {
    storagePath = `transport/drivers/${owner}/profile/avatar_${unique}.jpg`;
  } else if (kind === 'driver_licence') {
    storagePath = `transport/drivers/${owner}/licence/dl_${unique}.jpg`;
  } else if (kind === 'vehicle_photo') {
    storagePath = `transport/vehicles/${owner}/${safeSegment(
      vehicleId || 'veh',
      'veh'
    )}/veh_${unique}.jpg`;
  } else {
    storagePath = `transport/categories/${safeSegment(
      categoryId || 'cat',
      'cat'
    )}_${unique}.jpg`;
  }

  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (err) => reject(err),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({ url, storagePath });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteTransportAssetFromStorage(
  storagePath?: string
): Promise<void> {
  if (!storagePath || !storagePath.startsWith('transport/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete old transport asset from Storage:', err);
  }
}

export async function uploadOfferImageToStorage({
  file,
  ownerUid,
  shopId,
  offerId,
  lang,
  onProgress,
}: {
  file: File;
  ownerUid: string;
  shopId: string;
  offerId: string;
  lang: Language;
  onProgress?: (percent: number) => void;
}): Promise<{ url: string; storagePath: string }> {
  const validationErr = validateProductImageFile(file, lang);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'অফারের ছবি আপলোড করতে আগে সাইন ইন করুন।'
          : 'Please sign in first to upload offer images.'
      ),
      { code: 'storage/unauthenticated' }
    );
  }
  if (!user.emailVerified) {
    throw Object.assign(
      new Error(
        lang === 'bn'
          ? 'অফারের ছবি আপলোড করতে ভেরিফায়েড অ্যাকাউন্ট প্রয়োজন।'
          : 'A verified account is required to upload offer images.'
      ),
      { code: 'storage/unauthorized' }
    );
  }

  await user.getIdToken();

  const { blob, contentType } = await optimizeProductImageToBlob(
    file,
    1200,
    0.84
  );

  const unique = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const storagePath = `offers/${safeSegment(ownerUid, user.uid)}/${safeSegment(
    shopId,
    'shop'
  )}/${safeSegment(offerId, 'offer')}/offer_${unique}.jpg`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, blob, {
      contentType,
      cacheControl: 'public,max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (err) => reject(err),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({ url, storagePath });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteOfferImageFromStorage(
  storagePath?: string
): Promise<void> {
  if (!storagePath || !storagePath.startsWith('offers/')) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'storage/object-not-found') return;
    console.warn('Could not delete old offer image from Storage:', err);
  }
}

