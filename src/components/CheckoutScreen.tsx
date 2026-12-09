import { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Check, Copy, Mail, MessageCircle, Store, Truck } from 'lucide-react';
import { EMAILJS_CONFIG, STORAGE_KEYS } from '../config/appConfig';
import { formatFirebaseErrorMessage } from '../firebase';
import { getTranslator } from '../i18n/translations';
import { saveOrderToFirestore } from '../services/firestoreService';
import {
  CustomerDetails,
  Language,
  OrderMode,
  OrderRecord,
  Shop,
} from '../types/parchi';
import {
  buildOrderSlip,
  copyTextToClipboard,
  getCartStats,
  isEmailJsConfigured,
  isShopOpenForOrders,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
  recordOrderToHistory,
  saveOrders,
} from '../utils/helpers';

interface CheckoutScreenProps {
  lang: Language;
  shop: Shop;
  cart: Record<string, number>;
  customParchi: string;
  orderMode: OrderMode;
  onChangeOrderMode: (mode: OrderMode) => void;
  currentUser: User | null;
  onSignInGoogle: () => Promise<void>;
  onOrderComplete?: () => void;
}

interface StatusState {
  type: 'success' | 'info' | 'error';
  message: string;
}

export function CheckoutScreen({
  lang,
  shop,
  cart,
  customParchi,
  orderMode,
  onChangeOrderMode,
  currentUser,
  onSignInGoogle,
  onOrderComplete,
}: CheckoutScreenProps) {
  const tr = getTranslator(lang);

  const [custName, setCustName] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_NAME) || ''
  );
  const [custPhone, setCustPhone] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || ''
  );
  const [custLandmark, setCustLandmark] = useState(
    () =>
      localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) ||
      localStorage.getItem(STORAGE_KEYS.VILLAGE_LOCATION) ||
      ''
  );
  const [custEmail, setCustEmail] = useState(
    () => localStorage.getItem(STORAGE_KEYS.CUST_EMAIL) || ''
  );
  const [shopEmail, setShopEmail] = useState(() => shop.email || '');

  const [formError, setFormError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<StatusState | null>(null);
  const emailJsInitRef = useRef(false);

  useEffect(() => {
    setShopEmail(shop.email || '');
    setFormError(null);
    setStatusBanner(null);
  }, [shop.id, shop.email]);

  const { lines, total } = getCartStats(shop, cart);
  const parchiText = customParchi.trim();
  const latestWa = normalizeIndianWhatsApp(shop.whatsapp);
  const hasValidWa = isValidIndian12DigitWhatsApp(latestWa);
  const shopOpen = isShopOpenForOrders(shop);

  function validateForm(): CustomerDetails | null {
    const name = custName.trim();
    const rawDigits = custPhone.replace(/\D/g, '');
    const landmark = custLandmark.trim();

    if (
      !name ||
      rawDigits.length < 10 ||
      (orderMode === 'delivery' && !landmark)
    ) {
      setFormError(
        lang === 'bn'
          ? 'অনুগ্রহ করে আপনার নাম, ১০ সংখ্যার মোবাইল নম্বর এবং গ্রামের ল্যান্ডমার্ক লিখুন।'
          : orderMode === 'pickup'
            ? 'Please enter your Name and 10-digit Mobile Number.'
            : 'Please enter your Name, 10-digit Mobile Number, and Village Landmark.'
      );
      return null;
    }

    setFormError(null);
    const cleanPhone = rawDigits.slice(-10);
    // Keep non-empty customerLandmark for Firestore security rule compatibility
    const resolvedLandmark = landmark || 'Direct Shop Pickup (Counter)';
    localStorage.setItem(STORAGE_KEYS.CUST_NAME, name);
    localStorage.setItem(STORAGE_KEYS.CUST_PHONE, cleanPhone);
    if (landmark) {
      localStorage.setItem(STORAGE_KEYS.CUST_LANDMARK, landmark);
    }
    localStorage.setItem(STORAGE_KEYS.CUST_EMAIL, custEmail.trim());

    return {
      name,
      phone: cleanPhone,
      landmark: resolvedLandmark,
      custEmail: custEmail.trim(),
      shopEmail: shopEmail.trim(),
    };
  }

  async function syncOrderToCloudIfPossible(
    saved: OrderRecord
  ): Promise<{ synced: boolean; errorMsg?: string }> {
    if (!currentUser || !shop.ownerUid) return { synced: false };
    try {
      await saveOrderToFirestore(saved, shop.ownerUid, currentUser.uid);
      const existing = loadOrders();
      const updated = existing.map((o) =>
        o.orderId === saved.orderId
          ? { ...o, syncedToFirestore: true, status: 'placed' as const }
          : o
      );
      saveOrders(updated);
      return { synced: true };
    } catch (err) {
      return {
        synced: false,
        errorMsg: formatFirebaseErrorMessage(err, lang, 'write'),
      };
    }
  }

  function triggerOrderEmail(
    customer: CustomerDetails,
    orderData: ReturnType<typeof buildOrderSlip>,
    prefixNote = '',
    hasSyncError = false
  ) {
    if (!isEmailJsConfigured()) {
      setStatusBanner({
        type: hasSyncError ? 'error' : 'success',
        message: `${prefixNote}${
          lang === 'bn'
            ? 'অর্ডার স্লিপ সংরক্ষিত হয়েছে।'
            : 'Order slip recorded cleanly.'
        }`,
      });
      return;
    }

    if (typeof window.emailjs === 'undefined') {
      setStatusBanner({
        type: hasSyncError ? 'error' : 'info',
        message: `${prefixNote}EmailJS SDK unavailable offline. WhatsApp and Copy Order Slip still work.`,
      });
      return;
    }

    if (!emailJsInitRef.current) {
      window.emailjs.init({ publicKey: EMAILJS_CONFIG.publicKey });
      emailJsInitRef.current = true;
    }

    setStatusBanner({
      type: 'info',
      message: `${prefixNote}Sending order email via EmailJS...`,
    });

    const templateParams = {
      shop_name: orderData.shop.name,
      customer_name: customer.name,
      customer_phone: customer.phone,
      customer_landmark: customer.landmark,
      customer_email: customer.custEmail || 'Not provided',
      shopkeeper_email: customer.shopEmail || 'Not provided',
      to_email: customer.shopEmail || customer.custEmail || '',
      order_items: orderData.itemLinesText || 'None (Custom Parchi only)',
      custom_parchi: orderData.parchiText || 'None',
      order_total: orderData.totalDisplay,
      payment_mode:
        orderMode === 'pickup'
          ? 'Direct Shop Order (Counter / Local)'
          : 'Cash on Delivery (COD)',
      full_parchi_slip: orderData.msg,
    };

    window.emailjs
      .send(
        EMAILJS_CONFIG.serviceId,
        EMAILJS_CONFIG.templateId,
        templateParams
      )
      .then(() => {
        setStatusBanner({
          type: 'success',
          message: `${prefixNote}Order email sent via EmailJS!`,
        });
      })
      .catch((err: unknown) => {
        const reason =
          err && typeof err === 'object' && 'text' in err
            ? String((err as { text: unknown }).text)
            : err instanceof Error
              ? err.message
              : 'Request failed';
        setStatusBanner({
          type: 'error',
          message: `${prefixNote}EmailJS failed (${reason}).`,
        });
      });
  }

  async function handleWhatsAppOrder() {
    const customer = validateForm();
    if (!customer) return;

    const orderData = buildOrderSlip(
      shop,
      lines,
      total,
      customParchi,
      customer,
      orderMode
    );
    const waNumber = normalizeIndianWhatsApp(shop.whatsapp);

    if (!isValidIndian12DigitWhatsApp(waNumber)) {
      setFormError(
        lang === 'bn'
          ? 'দোকানের WhatsApp নম্বর সঠিক নয়। দোকানদার মোডে ৯১ দিয়ে শুরু ১২ সংখ্যার নম্বর সেভ করুন।'
          : 'Shop WhatsApp number is invalid or incomplete. Please save a 12-digit number starting with 91 in Shopkeeper Mode.'
      );
      return;
    }

    const saved = recordOrderToHistory(customer, orderData, 'whatsapp');
    openWhatsAppAnchor(waNumber, orderData.msg);
    const { synced, errorMsg } = await syncOrderToCloudIfPossible(saved);
    const cloudSuffix = synced
      ? lang === 'bn'
        ? ' (Firestore-এ সেভ হয়েছে)'
        : ' (synced to Firestore)'
      : errorMsg
        ? ` (${errorMsg})`
        : '';
    triggerOrderEmail(
      customer,
      orderData,
      lang === 'bn'
        ? `সেভ হয়েছে (${saved.orderId})${cloudSuffix} এবং +${waNumber}-এ WhatsApp খোলা হয়েছে। `
        : `Saved (${saved.orderId})${cloudSuffix} & WhatsApp opened for +${waNumber}. `,
      Boolean(errorMsg)
    );
    onOrderComplete?.();
  }

  async function handleCopyOrderSlip() {
    const customer = validateForm();
    if (!customer) return;

    const orderData = buildOrderSlip(
      shop,
      lines,
      total,
      customParchi,
      customer,
      orderMode
    );
    const waNumber = normalizeIndianWhatsApp(shop.whatsapp);
    const waDisplay = isValidIndian12DigitWhatsApp(waNumber)
      ? `+${waNumber}`
      : 'Not set';
    const fullCopyText = `${orderData.msg}\n\nShop WhatsApp: ${waDisplay}`;

    const saved = recordOrderToHistory(customer, orderData, 'copy');
    const copied = await copyTextToClipboard(fullCopyText);
    const { synced, errorMsg } = await syncOrderToCloudIfPossible(saved);
    const cloudSuffix = synced
      ? lang === 'bn'
        ? ' ও Firestore'
        : ' & Firestore'
      : '';
    const errNote = errorMsg ? ` (${errorMsg})` : '';

    if (copied) {
      setStatusBanner({
        type: errorMsg ? 'error' : 'success',
        message:
          lang === 'bn'
            ? `অর্ডার স্লিপ সেভ হয়েছে (${saved.orderId}${cloudSuffix}) ও কপি হয়েছে! WhatsApp (${waDisplay}) বা SMS-এ পেস্ট করুন।${errNote}`
            : `Order slip saved (${saved.orderId}${cloudSuffix}) & copied! Paste directly in WhatsApp (${waDisplay}) or SMS.${errNote}`,
      });
    } else {
      setStatusBanner({
        type: 'error',
        message:
          lang === 'bn'
            ? `অর্ডার সেভ হয়েছে (${saved.orderId}${cloudSuffix}), কিন্তু ব্রাউজার অটো-কপি ব্লক করেছে।${errNote}`
            : `Order saved (${saved.orderId}${cloudSuffix}), but auto-copy was blocked by the browser.${errNote}`,
      });
    }
    onOrderComplete?.();
  }

  async function handleEmailOnlyOrder() {
    const customer = validateForm();
    if (!customer) return;

    const orderData = buildOrderSlip(
      shop,
      lines,
      total,
      customParchi,
      customer,
      orderMode
    );
    const saved = recordOrderToHistory(customer, orderData, 'email');
    const { synced, errorMsg } = await syncOrderToCloudIfPossible(saved);
    const cloudSuffix = synced
      ? lang === 'bn'
        ? ' (Firestore-এ সেভ হয়েছে)'
        : ' (synced to Firestore)'
      : errorMsg
        ? ` (${errorMsg})`
        : '';
    triggerOrderEmail(
      customer,
      orderData,
      lang === 'bn'
        ? `সেভ হয়েছে (${saved.orderId})${cloudSuffix}। `
        : `Saved (${saved.orderId})${cloudSuffix}. `,
      Boolean(errorMsg)
    );
    onOrderComplete?.();
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Column: Fulfillment Choice + Address + Payment */}
      <div className="space-y-4 lg:col-span-7">
        {!shopOpen && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
            {tr.shopClosedBanner}
          </div>
        )}

        {/* Explicit Distinction: Village Parchi Home Delivery vs Direct Shop Order */}
        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5">
          <h2 className="font-display text-base font-bold text-stone-900">
            {tr.orderMethodSection}
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onChangeOrderMode('delivery')}
              className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                orderMode === 'delivery'
                  ? 'border-[#14532d] bg-[#eef6f1] shadow-xs'
                  : 'border-stone-200 bg-white hover:border-[#14532d]/40'
              }`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  orderMode === 'delivery'
                    ? 'bg-[#14532d] text-white'
                    : 'bg-[#f5f8f6] text-[#14532d]'
                }`}
              >
                <Truck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-stone-900">
                  {tr.homeDeliveryTitle}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-stone-600">
                  {tr.homeDeliveryDesc}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChangeOrderMode('pickup')}
              className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                orderMode === 'pickup'
                  ? 'border-[#14532d] bg-[#eef6f1] shadow-xs'
                  : 'border-stone-200 bg-white hover:border-[#14532d]/40'
              }`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  orderMode === 'pickup'
                    ? 'bg-[#14532d] text-white'
                    : 'bg-[#f5f8f6] text-[#14532d]'
                }`}
              >
                <Store className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-stone-900">
                  {tr.directShopTitle}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-stone-600">
                  {tr.directShopDesc}
                </p>
              </div>
            </button>
          </div>
        </section>

        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5">
          <h2 className="font-display text-base font-bold text-stone-900">
            {tr.deliveryAddress}
          </h2>

          <div className="mt-3 space-y-3">
            <div>
              <label
                htmlFor="custName"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {tr.yourName}
              </label>
              <input
                id="custName"
                type="text"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder={tr.namePh}
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="custPhone"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {tr.mobileNumber}
              </label>
              <input
                id="custPhone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={custPhone}
                onChange={(e) =>
                  setCustPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                placeholder={tr.phonePh}
                className="font-mono-nums min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="custLandmark"
                className="mb-1 block text-xs font-semibold text-stone-700"
              >
                {orderMode === 'pickup'
                  ? tr.pickupAddressNote
                  : tr.landmarkLabel}
              </label>
              <input
                id="custLandmark"
                type="text"
                value={custLandmark}
                onChange={(e) => setCustLandmark(e.target.value)}
                placeholder={
                  orderMode === 'pickup' ? tr.pickupAddressPh : tr.landmarkPh
                }
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="custEmail"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.custEmailLabel}
                </label>
                <input
                  id="custEmail"
                  type="email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="customer@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="shopEmail"
                  className="mb-1 block text-xs font-semibold text-stone-700"
                >
                  {tr.shopEmailLabel}
                </label>
                <input
                  id="shopEmail"
                  type="email"
                  value={shopEmail}
                  onChange={(e) => setShopEmail(e.target.value)}
                  placeholder="shop@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5">
          <h2 className="font-display text-base font-bold text-stone-900">
            {tr.paymentMethod}
          </h2>
          <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl border border-[#14532d]/20 bg-[#eef6f1] px-4 py-3 text-sm font-semibold text-[#14532d]">
            <Check className="h-4 w-4 shrink-0" />
            <span>
              {orderMode === 'pickup' ? tr.payAtShopLabel : tr.codLabel}
            </span>
          </div>
        </section>
      </div>

      {/* Right Column: Order Summary & Actions */}
      <div className="space-y-4 lg:col-span-5">
        <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-stone-900">
              {tr.orderSummary}
            </h2>
            <span className="text-xs font-bold text-[#14532d]">
              {orderMode === 'pickup'
                ? tr.orderMethodDirectBadge
                : tr.orderMethodHomeBadge}
            </span>
          </div>

          <div className="mt-2 border-b border-stone-100 pb-2.5">
            <p className="text-sm font-bold text-stone-900">
              {shop.name}{' '}
              <span className="font-normal text-stone-500">
                ({shop.distanceMeters}m {tr.away})
              </span>
            </p>
            <p
              className={`mt-1 text-xs font-semibold ${
                hasValidWa ? 'text-[#14532d]' : 'text-red-700'
              }`}
            >
              {hasValidWa ? tr.orderGoesToWa(latestWa) : tr.waNotSet}
            </p>
          </div>

          <div className="mt-3 space-y-2">
            {lines.length === 0 ? (
              <p className="text-xs text-stone-500">{tr.onlyCustomParchi}</p>
            ) : (
              lines.map((line) => (
                <div
                  key={line.id}
                  className="flex items-start justify-between gap-3 text-sm text-stone-700"
                >
                  <span>
                    {line.name} ({line.unit}) × {line.qty}
                  </span>
                  <span className="font-mono-nums font-bold text-stone-900">
                    ₹{line.subtotal}
                  </span>
                </div>
              ))
            )}
          </div>

          {parchiText && (
            <div className="mt-3 rounded-2xl border border-dashed border-[#14532d]/30 bg-[#eef6f1]/60 p-3 text-xs text-stone-800 whitespace-pre-wrap">
              <p className="mb-1 font-bold text-[#14532d]">
                {tr.customParchiTag}:
              </p>
              {parchiText}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between border-t border-stone-200 pt-3 text-base font-extrabold text-stone-900">
            <span>{tr.orderTotal}</span>
            <span className="font-mono-nums text-[#14532d]">
              {parchiText
                ? total > 0
                  ? `₹${total} + Parchi`
                  : tr.toBeBilled
                : `₹${total}`}
            </span>
          </div>
        </section>

        {shop.ownerUid && !currentUser && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-xs text-stone-700">
            <span className="flex-1 min-w-[180px]">
              {tr.checkoutSignInPrompt}
            </span>
            <button
              type="button"
              onClick={onSignInGoogle}
              className="min-h-[38px] rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
            >
              {tr.signInGoogleBtn}
            </button>
          </div>
        )}

        {formError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleWhatsAppOrder}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#14532d] px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#0f4022]"
          >
            <MessageCircle className="h-4 w-4 shrink-0" />
            <span>{tr.orderWhatsAppBtn}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyOrderSlip}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-bold text-stone-900 transition-colors hover:bg-stone-50"
          >
            <Copy className="h-4 w-4 shrink-0" />
            <span>{tr.copySlipBtn}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleEmailOnlyOrder}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-[#14532d] transition-colors hover:bg-stone-50"
        >
          <Mail className="h-4 w-4 shrink-0" />
          <span>{tr.sendEmailBtn}</span>
        </button>

        {statusBanner && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
              statusBanner.type === 'success'
                ? 'border-[#14532d]/20 bg-[#eef6f1] text-[#14532d]'
                : statusBanner.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            {statusBanner.message}
          </div>
        )}
      </div>
    </div>
  );
}
