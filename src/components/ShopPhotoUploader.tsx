import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ImageOff,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  formatFirebaseErrorMessage,
  isStorageBucketMissingError,
} from '../firebase';
import { getTranslator } from '../i18n/translations';
import {
  deleteShopPhotoFromStorage,
  uploadShopPhotoToStorage,
  validateProductImageFile,
} from '../services/storageService';
import { Language, ShopCategory } from '../types/parchi';
import { compressImageFile } from '../utils/helpers';
import { DefaultShopPlaceholder } from './DefaultShopPlaceholder';

interface ShopPhotoUploaderProps {
  lang: Language;
  ownerUid?: string;
  shopId: string;
  shopName?: string;
  category?: ShopCategory;
  isFirestoreBacked: boolean;
  isAuthenticated: boolean;
  photoUrl: string;
  photoStoragePath: string;
  hasUnsavedChanges?: boolean;
  onChange: (next: { photoUrl: string; photoStoragePath: string }) => void;
  onFeedback?: (type: 'error' | 'info' | 'success', msg: string) => void;
}

export function ShopPhotoUploader({
  lang,
  ownerUid,
  shopId,
  shopName,
  category = 'Kirana',
  isFirestoreBacked,
  isAuthenticated,
  photoUrl,
  photoStoragePath,
  hasUnsavedChanges = false,
  onChange,
  onFeedback,
}: ShopPhotoUploaderProps) {
  const tr = getTranslator(lang);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const lastBlobUrlRef = useRef<string | null>(null);

  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingFallbackFile, setPendingFallbackFile] = useState<File | null>(
    null
  );
  const [savingCompact, setSavingCompact] = useState(false);

  const displayedUrl = localPreviewUrl || photoUrl;

  useEffect(() => {
    setImgBroken(false);
  }, [displayedUrl]);

  useEffect(() => {
    return () => {
      if (lastBlobUrlRef.current) {
        URL.revokeObjectURL(lastBlobUrlRef.current);
        lastBlobUrlRef.current = null;
      }
    };
  }, []);

  function clearTempBlobPreview() {
    if (lastBlobUrlRef.current) {
      URL.revokeObjectURL(lastBlobUrlRef.current);
      lastBlobUrlRef.current = null;
    }
    setLocalPreviewUrl(null);
  }

  async function processCompactFallback(file: File): Promise<string> {
    const dataUrl = await compressImageFile(file, 480, 0.76);
    if (dataUrl.length > 180000) {
      throw new Error(
        lang === 'bn'
          ? 'কম্প্যাক্ট ছবির আকার অনেক বড়। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।'
          : 'Compressed shop photo is still too large for Firestore.'
      );
    }
    return dataUrl;
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validationErr = validateProductImageFile(file, lang);
    if (validationErr) {
      setLocalError(validationErr);
      onFeedback?.('error', validationErr);
      return;
    }

    setLocalError(null);
    setPendingFallbackFile(null);

    // Show immediate local preview while uploading
    clearTempBlobPreview();
    const previewBlobUrl = URL.createObjectURL(file);
    lastBlobUrlRef.current = previewBlobUrl;
    setLocalPreviewUrl(previewBlobUrl);

    try {
      if (isFirestoreBacked) {
        if (!isAuthenticated) {
          throw Object.assign(
            new Error(
              lang === 'bn'
                ? 'দোকানের ছবি আপলোড করতে আগে Google দিয়ে সাইন ইন করুন।'
                : 'Please sign in with Google first to upload a shop photo.'
            ),
            { code: 'storage/unauthenticated' }
          );
        }

        setUploadProgress(0);
        const uploaded = await uploadShopPhotoToStorage({
          file,
          ownerUid: ownerUid || '',
          shopId,
          lang,
          onProgress: (pct) => setUploadProgress(pct),
        });

        clearTempBlobPreview();
        onChange({
          photoUrl: uploaded.url,
          photoStoragePath: uploaded.storagePath,
        });
        onFeedback?.(
          'success',
          lang === 'bn'
            ? 'দোকানের ছবি আপলোড হয়েছে! সেভ বাটনে ক্লিক করে সংরক্ষণ করুন।'
            : 'Shop photo uploaded! Click Save to update your storefront.'
        );
      } else {
        setUploadProgress(40);
        const compactUrl = await processCompactFallback(file);
        clearTempBlobPreview();
        onChange({
          photoUrl: compactUrl,
          photoStoragePath: '',
        });
      }
    } catch (err) {
      clearTempBlobPreview();
      const msg = formatFirebaseErrorMessage(err, lang, 'upload');
      setLocalError(msg);
      if (isStorageBucketMissingError(err) && isAuthenticated) {
        setPendingFallbackFile(file);
      }
      onFeedback?.('error', msg);
    } finally {
      setUploadProgress(null);
    }
  }

  async function handleUseCompactFallback() {
    if (!pendingFallbackFile || !isAuthenticated) return;
    setSavingCompact(true);
    try {
      const compactUrl = await processCompactFallback(pendingFallbackFile);
      onChange({
        photoUrl: compactUrl,
        photoStoragePath: '',
      });
      setLocalError(null);
      setPendingFallbackFile(null);
      onFeedback?.(
        'success',
        lang === 'bn'
          ? 'কম্প্যাক্ট দোকানের ছবি প্রস্তুত হয়েছে! এখন সেভ করুন।'
          : 'Compact shop photo ready! Click Save to update your shop.'
      );
    } catch (err) {
      setLocalError(formatFirebaseErrorMessage(err, lang, 'upload'));
    } finally {
      setSavingCompact(false);
    }
  }

  function handleRemovePhoto() {
    clearTempBlobPreview();
    setLocalError(null);
    setPendingFallbackFile(null);
    // Only delete immediately if it was a freshly uploaded unsaved Storage photo,
    // otherwise parent handles deleting old Storage path after Firestore save succeeds.
    if (photoStoragePath && hasUnsavedChanges) {
      void deleteShopPhotoFromStorage(photoStoragePath);
    }
    onChange({ photoUrl: '', photoStoragePath: '' });
  }

  const isUploading = uploadProgress !== null;

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-[#f6f8f7] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-stone-900">
            {tr.shopPhotoSectionTitle}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
            {tr.shopPhotoHint}
          </p>
        </div>
        {hasUnsavedChanges && photoUrl && !isUploading && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#eef6f1] px-2.5 py-0.5 text-[10px] font-bold text-[#14532d]">
            <CheckCircle2 className="h-3 w-3" />
            <span>{tr.shopPhotoPreviewBadge}</span>
          </span>
        )}
      </div>

      {/* Hidden inputs for Gallery & Camera */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Live Storefront Card Preview */}
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div className="relative aspect-[16/10] w-full max-h-[240px] overflow-hidden bg-[#eef5f0]">
          {displayedUrl && !imgBroken ? (
            <img
              src={displayedUrl}
              alt={shopName || tr.shopPhotoUploadedBadge}
              referrerPolicy="no-referrer"
              onError={() => setImgBroken(true)}
              className="h-full w-full object-cover"
            />
          ) : displayedUrl && imgBroken ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-stone-400">
              <ImageOff className="h-7 w-7" />
              <span className="text-xs font-medium">{tr.noImageAvailable}</span>
            </div>
          ) : (
            <DefaultShopPlaceholder
              lang={lang}
              shopName={shopName}
              category={category}
            />
          )}

          {/* Upload Progress Overlay */}
          {isUploading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 px-6 text-white backdrop-blur-[2px]">
              <Loader2 className="h-7 w-7 animate-spin" />
              <p className="text-xs font-bold">
                {tr.shopPhotoUploading(uploadProgress ?? 0)}
              </p>
              <div className="h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${uploadProgress ?? 0}%` }}
                />
              </div>
            </div>
          )}

          {!displayedUrl && !isUploading && (
            <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#14532d] shadow-xs">
              {tr.shopPhotoDefaultLabel}
            </span>
          )}
        </div>

        {!displayedUrl && !isUploading && (
          <p className="border-t border-stone-100 px-3 py-2 text-[11px] text-stone-500">
            {tr.shopPhotoDefaultHint}
          </p>
        )}
      </div>

      {/* Action Buttons: Upload from Gallery / Take Photo / Replace / Remove */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isUploading}
          onClick={() => galleryInputRef.current?.click()}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#14532d] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#0f4022] disabled:opacity-55 sm:flex-none whitespace-nowrap"
        >
          {photoUrl ? (
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ImagePlus className="h-4 w-4 shrink-0" />
          )}
          <span>{photoUrl ? tr.changeShopPhotoBtn : tr.uploadShopPhotoBtn}</span>
        </button>

        <button
          type="button"
          disabled={isUploading}
          onClick={() => cameraInputRef.current?.click()}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#14532d]/25 bg-white px-3.5 text-xs font-bold text-[#14532d] transition-colors hover:bg-[#eef6f1] disabled:opacity-55 whitespace-nowrap"
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span>{tr.takeShopPhotoBtn}</span>
        </button>

        {photoUrl && (
          <button
            type="button"
            disabled={isUploading}
            onClick={handleRemovePhoto}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-55 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>{tr.removeShopPhotoBtn}</span>
          </button>
        )}
      </div>

      {localError && (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">
          <p>{localError}</p>
          {pendingFallbackFile && isAuthenticated && (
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
    </div>
  );
}
