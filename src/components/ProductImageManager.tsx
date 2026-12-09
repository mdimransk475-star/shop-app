import { useRef, useState } from 'react';
import {
  ImageOff,
  ImagePlus,
  Link2,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { MAX_PRODUCT_IMAGES } from '../config/appConfig';
import {
  formatFirebaseErrorMessage,
  isStorageBucketMissingError,
} from '../firebase';
import { getTranslator } from '../i18n/translations';
import {
  deleteProductImageFromStorage,
  uploadProductImageToStorage,
  validateProductImageFile,
} from '../services/storageService';
import { Language, ProductImage } from '../types/parchi';
import { compressImageFile, syncProductImageFields } from '../utils/helpers';

interface ProductImageManagerProps {
  lang: Language;
  ownerUid?: string;
  shopId: string;
  productId: string;
  isFirestoreBacked: boolean;
  isAuthenticated: boolean;
  images: ProductImage[];
  onChange: (nextImages: ProductImage[]) => void;
  onFeedback?: (type: 'error' | 'info' | 'success', msg: string) => void;
}

type PendingFallback =
  | { mode: 'add'; files: File[] }
  | { mode: 'replace'; targetId: string; file: File };

const MAX_COMPACT_DATA_URLS = 4;

export function ProductImageManager({
  lang,
  ownerUid,
  shopId,
  productId,
  isFirestoreBacked,
  isAuthenticated,
  images,
  onChange,
  onFeedback,
}: ProductImageManagerProps) {
  const tr = getTranslator(lang);
  const multiInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const [urlInput, setUrlInput] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingLabel, setUploadingLabel] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingFallback, setPendingFallback] =
    useState<PendingFallback | null>(null);
  const [savingCompact, setSavingCompact] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  async function createCompactImage(file: File): Promise<ProductImage> {
    const dataUrl = await compressImageFile(file, 360, 0.74);
    if (dataUrl.length > 180000) {
      throw new Error(
        lang === 'bn'
          ? 'কম্প্যাক্ট ছবির আকার অনেক বড়। ছোট ছবি দিন।'
          : 'Compressed image is still too large for Firestore.'
      );
    }
    return {
      id: `compact_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      url: dataUrl,
      name: file.name.slice(0, 80),
      sizeBytes: dataUrl.length,
      contentType: 'image/jpeg',
      uploadedAt: new Date().toISOString(),
    };
  }

  async function processSingleUpload(file: File): Promise<ProductImage> {
    const validationErr = validateProductImageFile(file, lang);
    if (validationErr) {
      throw new Error(validationErr);
    }

    if (isFirestoreBacked) {
      if (!isAuthenticated) {
        throw Object.assign(
          new Error(
            lang === 'bn'
              ? 'ছবি আপলোড করতে আগে Google দিয়ে সাইন ইন করুন।'
              : 'Please sign in with Google first to upload product images.'
          ),
          { code: 'storage/unauthenticated' }
        );
      }
      return uploadProductImageToStorage({
        file,
        ownerUid: ownerUid || '',
        shopId,
        productId,
        lang,
        onProgress: (pct) => setUploadProgress(pct),
      });
    }

    // Local-only fallback for unmigrated localStorage shops
    return createCompactImage(file);
  }

  async function handleMultiFileSelect(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const remainingSlots = MAX_PRODUCT_IMAGES - images.length;
    if (remainingSlots <= 0) {
      const msg =
        lang === 'bn'
          ? `সর্বোচ্চ ${MAX_PRODUCT_IMAGES}টি ছবি যোগ করা যাবে।`
          : `Maximum ${MAX_PRODUCT_IMAGES} images allowed per product.`;
      setLocalError(msg);
      setPendingFallback(null);
      onFeedback?.('error', msg);
      return;
    }

    const queue = fileList.slice(0, remainingSlots);
    setLocalError(null);
    setPendingFallback(null);
    const uploaded: ProductImage[] = [];

    try {
      for (let i = 0; i < queue.length; i += 1) {
        const f = queue[i];
        setUploadingLabel(`${i + 1}/${queue.length}: ${f.name}`);
        setUploadProgress(0);
        const result = await processSingleUpload(f);
        uploaded.push(result);
      }

      const combined = syncProductImageFields([
        ...images,
        ...uploaded.map((img, idx) => ({
          ...img,
          isPrimary: images.length === 0 && idx === 0,
        })),
      ]).images;

      onChange(combined);
      const okMsg =
        lang === 'bn'
          ? `${uploaded.length}টি ছবি আপলোড হয়েছে। সেভ করতে ভুলবেন না।`
          : `Uploaded ${uploaded.length} image${uploaded.length === 1 ? '' : 's'}. Save product to publish.`;
      onFeedback?.('success', okMsg);
    } catch (err) {
      const msg = formatFirebaseErrorMessage(err, lang, 'upload');
      setLocalError(msg);
      if (isStorageBucketMissingError(err) && isAuthenticated) {
        setPendingFallback({ mode: 'add', files: queue });
      }
      onFeedback?.('error', msg);
    } finally {
      setUploadProgress(null);
      setUploadingLabel('');
    }
  }

  async function handleReplaceFileSelect(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    const targetId = replaceTargetId;
    e.target.value = '';
    setReplaceTargetId(null);
    if (!file || !targetId) return;

    const oldImage = images.find((img) => img.id === targetId);
    setLocalError(null);
    setPendingFallback(null);

    try {
      setUploadingLabel(file.name);
      setUploadProgress(0);
      const replacement = await processSingleUpload(file);
      const next = images.map((img) =>
        img.id === targetId
          ? { ...replacement, isPrimary: Boolean(img.isPrimary) }
          : img
      );
      onChange(syncProductImageFields(next).images);
      if (oldImage?.storagePath) {
        void deleteProductImageFromStorage(oldImage.storagePath);
      }
      onFeedback?.(
        'success',
        lang === 'bn'
          ? 'ছবি বদলানো হয়েছে। পরিবর্তন সেভ করুন।'
          : 'Image replaced. Save product to publish.'
      );
    } catch (err) {
      const msg = formatFirebaseErrorMessage(err, lang, 'upload');
      setLocalError(msg);
      if (isStorageBucketMissingError(err) && isAuthenticated) {
        setPendingFallback({ mode: 'replace', targetId, file });
      }
      onFeedback?.('error', msg);
    } finally {
      setUploadProgress(null);
      setUploadingLabel('');
    }
  }

  async function handleUseCompactFallback() {
    if (!pendingFallback || !isAuthenticated) return;
    setSavingCompact(true);
    try {
      const existingCompactCount = images.filter((i) =>
        i.url.startsWith('data:')
      ).length;

      if (pendingFallback.mode === 'add') {
        const allowedSlots = Math.max(
          0,
          Math.min(
            MAX_COMPACT_DATA_URLS - existingCompactCount,
            MAX_PRODUCT_IMAGES - images.length
          )
        );
        if (allowedSlots <= 0) {
          setLocalError(
            lang === 'bn'
              ? `Firestore-এ সর্বোচ্চ ${MAX_COMPACT_DATA_URLS}টি কম্প্যাক্ট ছবি সংরক্ষণ করা যাবে (Firebase Storage চালু হলে ৮টি পর্যন্ত রাখা যাবে)।`
              : `Up to ${MAX_COMPACT_DATA_URLS} compact photos fit safely per product in Firestore (enable Firebase Storage for up to ${MAX_PRODUCT_IMAGES}).`
          );
          return;
        }
        const batch = pendingFallback.files.slice(0, allowedSlots);
        const converted: ProductImage[] = [];
        for (const f of batch) {
          converted.push(await createCompactImage(f));
        }
        const combined = syncProductImageFields([
          ...images,
          ...converted.map((img, idx) => ({
            ...img,
            isPrimary: images.length === 0 && idx === 0,
          })),
        ]).images;
        onChange(combined);
        setLocalError(null);
        setPendingFallback(null);
        onFeedback?.(
          'success',
          lang === 'bn'
            ? `${converted.length}টি কম্প্যাক্ট ছবি প্রস্তুত হয়েছে! এখন "পরিবর্তন সেভ করুন" বাটনে ক্লিক করুন।`
            : `Prepared ${converted.length} compact photo${converted.length === 1 ? '' : 's'}! Click Save to sync to Firestore.`
        );
      } else {
        const replacement = await createCompactImage(pendingFallback.file);
        const next = images.map((img) =>
          img.id === pendingFallback.targetId
            ? { ...replacement, isPrimary: Boolean(img.isPrimary) }
            : img
        );
        onChange(syncProductImageFields(next).images);
        setLocalError(null);
        setPendingFallback(null);
        onFeedback?.(
          'success',
          lang === 'bn'
            ? 'কম্প্যাক্ট ছবি বদলানো হয়েছে। এখন সেভ করুন।'
            : 'Compact photo replaced. Click Save to sync to Firestore.'
        );
      }
    } catch (err) {
      setLocalError(formatFirebaseErrorMessage(err, lang, 'upload'));
    } finally {
      setSavingCompact(false);
    }
  }

  function handleAddUrl() {
    const clean = urlInput.trim();
    if (!clean) return;
    if (!/^https?:\/\/.+/i.test(clean)) {
      setLocalError(
        lang === 'bn'
          ? 'সঠিক http:// বা https:// ছবির URL দিন।'
          : 'Please enter a valid http:// or https:// image URL.'
      );
      return;
    }
    if (images.length >= MAX_PRODUCT_IMAGES) {
      setLocalError(
        lang === 'bn'
          ? `সর্বোচ্চ ${MAX_PRODUCT_IMAGES}টি ছবি যোগ করা যাবে।`
          : `Maximum ${MAX_PRODUCT_IMAGES} images allowed.`
      );
      return;
    }
    setLocalError(null);
    setPendingFallback(null);
    const nextItem: ProductImage = {
      id: `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      url: clean,
      isPrimary: images.length === 0,
      uploadedAt: new Date().toISOString(),
    };
    onChange(syncProductImageFields([...images, nextItem]).images);
    setUrlInput('');
  }

  function handleSetPrimary(targetId: string) {
    const next = images.map((img) => ({
      ...img,
      isPrimary: img.id === targetId,
    }));
    onChange(syncProductImageFields(next).images);
  }

  function handleDeleteImage(target: ProductImage) {
    const remaining = images.filter((img) => img.id !== target.id);
    onChange(syncProductImageFields(remaining).images);
    if (target.storagePath) {
      void deleteProductImageFromStorage(target.storagePath);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-[#f6f8f7] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-stone-900">
            {tr.multiImageTitle} ({images.length}/{MAX_PRODUCT_IMAGES})
          </p>
          <p className="mt-0.5 text-[11px] text-stone-500">
            {tr.multiImageHint}
          </p>
        </div>

        <button
          type="button"
          disabled={uploadProgress !== null || images.length >= MAX_PRODUCT_IMAGES}
          onClick={() => multiInputRef.current?.click()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-50 whitespace-nowrap"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span>{tr.uploadMultiPhotosBtn}</span>
        </button>
      </div>

      {/* Hidden inputs for multi-upload and individual replace */}
      <input
        ref={multiInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        onChange={handleMultiFileSelect}
        className="hidden"
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleReplaceFileSelect}
        className="hidden"
      />

      {/* Upload Progress Indicator */}
      {uploadProgress !== null && (
        <div className="rounded-xl border border-[#14532d]/20 bg-white p-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#14532d]">
            <span className="truncate">{uploadingLabel}</span>
            <span className="font-mono-nums shrink-0">
              {tr.uploadingProgress(uploadProgress)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
            <div
              className="h-full bg-[#14532d] transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Optional URL Add Input */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddUrl();
              }
            }}
            placeholder={tr.pasteUrlPh}
            className="min-h-[38px] w-full rounded-xl border border-stone-300 bg-white pl-8 pr-3 text-xs text-stone-900 focus:border-[#14532d] focus:outline-none"
          />
        </div>
        <button
          type="button"
          disabled={images.length >= MAX_PRODUCT_IMAGES}
          onClick={handleAddUrl}
          className="min-h-[38px] shrink-0 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50 disabled:opacity-50"
        >
          {tr.addImageUrlBtn}
        </button>
      </div>

      {localError && (
        <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">
          <p>{localError}</p>
          {pendingFallback && isAuthenticated && (
            <button
              type="button"
              disabled={savingCompact}
              onClick={() => void handleUseCompactFallback()}
              className="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] disabled:opacity-60"
            >
              {lang === 'bn'
                ? 'কম্প্যাক্ট ফটো হিসেবে Firestore-এ সংরক্ষণ করুন'
                : 'Save Compact Photo to Cloud (Firestore)'}
            </button>
          )}
        </div>
      )}

      {/* Image Thumbnail Grid */}
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {images.map((img, idx) => {
            const isPrimary = Boolean(img.isPrimary || idx === 0);
            const broken = Boolean(brokenIds[img.id]);
            return (
              <div
                key={img.id}
                className={`overflow-hidden rounded-xl border bg-white p-2 ${
                  isPrimary ? 'border-[#14532d]' : 'border-stone-200'
                }`}
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-stone-100">
                  {!broken ? (
                    <img
                      src={img.url}
                      alt={img.name || `Product ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenIds((prev) => ({ ...prev, [img.id]: true }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-stone-400">
                      <ImageOff className="h-5 w-5" />
                    </div>
                  )}
                  {isPrimary && (
                    <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-[#14532d] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      <Star className="h-2.5 w-2.5 fill-current" />
                      {tr.primaryBadge}
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {!isPrimary && (
                    <button
                      type="button"
                      onClick={() => handleSetPrimary(img.id)}
                      className="min-h-[30px] flex-1 rounded-lg border border-[#14532d]/30 bg-[#eef6f1] px-2 text-[11px] font-bold text-[#14532d] hover:bg-[#dff0e5]"
                    >
                      {tr.setPrimaryBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReplaceTargetId(img.id);
                      replaceInputRef.current?.click();
                    }}
                    title={tr.replacePhotoBtn}
                    className="inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{tr.replacePhotoBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteImage(img)}
                    title={tr.deletePhotoBtn}
                    className="inline-flex min-h-[30px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
