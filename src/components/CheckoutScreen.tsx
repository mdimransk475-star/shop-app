import { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Mail,
  MessageCircle,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import { EMAILJS_CONFIG, STORAGE_KEYS } from '../config/appConfig';
import { formatFirebaseErrorMessage } from '../firebase';
import { getTranslator } from '../i18n/translations';
import {
  PlaceOrderShopInput,
  placeOrdersInFirestore,
  saveOrderToFirestore,
} from '../services/firestoreService';
import { sendInAppNotificationSafe } from '../services/marketplaceExtrasService';
import {
  CartByShop,
  CustomerDetails,
  Language,
  Offer,
  OrderGroupRecord,
  OrderMode,
  OrderRecord,
  ParchiByShop,
  Shop,
} from '../types/parchi';
import {
  buildOrderSlip,
  copyTextToClipboard,
  getMultiShopCartEntries,
  isEmailJsConfigured,
  isShopOpenForOrders,
  isValidIndian12DigitWhatsApp,
  loadOrders,
  normalizeIndianWhatsApp,
  openWhatsAppAnchor,
  recordOrderToHistory,
  saveOrders,
} from '../utils/helpers';
import { calculateCartOfferDiscounts } from '../utils/istTime';
import { OfferCountdownBadge } from './OfferCountdownBadge';
import { OrderConfirmationModal } from './OrderConfirmationModal';

interface CheckoutScreenProps {
  lang: Language;
  shops: Shop[];
  cartByShop: CartByShop;
  parchiByShop: ParchiByShop;
  orderMode: OrderMode;
  offers?: Offer[];
  onChangeOrderMode: (mode: OrderMode) => void;
  currentUser: User | null;
  onSignInGoogle: () => Promise<void>;
  onOpenProfile?: () => void;
  onOrderComplete?: (orderedShopIds: string[]) => void;
  onTrackOrders?: () => void;
  onContinueShopping?: () => void;
}

interface StatusState {
  type: 'success' | 'info' | 'error';
  message: string;
}

export function CheckoutScreen({
  lang,
  shops,
  cartByShop,
  parchiByShop,
  orderMode,
  offers = [],
  onChangeOrderMode,
  currentUser,
  onSignInGoogle,
  onOpenProfile,
  onOrderComplete,
  onTrackOrders,
  onContinueShopping,
}: CheckoutScreenProps) {
  const tr = getTranslator(lang);

  const [custName, setCustName] = useState(
    () =>
      localStorage.getItem(STORAGE_KEYS.CUST_NAME) ||
      currentUser?.displayName ||
      ''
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
    () =>
      localStorage.getItem(STORAGE_KEYS.CUST_EMAIL) ||
      currentUser?.email ||
      ''
  );

  const entries = getMultiShopCartEntries(shops, cartByShop, parchiByShop);
  const primaryShop = entries[0]?.shop || null;

  const [shopEmail, setShopEmail] = useState(() => primaryShop?.email || '');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<StatusState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const emailJsInitRef = useRef(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [confirmedOrderGroup, setConfirmedOrderGroup] =
    useState<OrderGroupRecord | null>(null);
  const [showConfirmationModal, setShowConfirmationModal] = useState(false);

  useEffect(() => {
    setCustName(
      localStorage.getItem(STORAGE_KEYS.CUST_NAME) ||
        currentUser?.displayName ||
        ''
    );
    setCustPhone(localStorage.getItem(STORAGE_KEYS.CUST_PHONE) || '');
    setCustLandmark(
      localStorage.getItem(STORAGE_KEYS.CUST_LANDMARK) ||
        localStorage.getItem(STORAGE_KEYS.VILLAGE_LOCATION) ||
        ''
    );
    setCustEmail(
      localStorage.getItem(STORAGE_KEYS.CUST_EMAIL) ||
        currentUser?.email ||
        ''
    );
  }, [currentUser?.uid, currentUser?.displayName, currentUser?.email]);

  useEffect(() => {
    if (primaryShop) {
      setShopEmail(primaryShop.email || '');
    }
    setFormError(null);
    setStatusBanner(null);
  }, [primaryShop?.id, primaryShop?.email]);

  useEffect(() => {
    if (offers.length === 0) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [offers.length]);

  let grossSubtotal = 0;
  let totalDiscount = 0;
  let grandTotal = 0;
  let anyParchi = false;

  const enrichedEntries = entries.map((entry) => {
    const offerCalc = calculateCartOfferDiscounts(
      entry.shop,
      entry.lines,
      offers,
      nowMs
    );
    grossSubtotal += entry.total;
    totalDiscount += offerCalc.discountTotal;
    grandTotal += offerCalc.finalTotal;
    if (entry.parchiText.length > 0) anyParchi = true;
    return { ...entry, offerCalc };
  });

  const anyShopClosed = enrichedEntries.some(
    (e) => !isShopOpenForOrders(e.shop)
  );
  const singleShopEntry =
    enrichedEntries.length === 1 ? enrichedEntries[0] : null;
  const singleShopWa = singleShopEntry
    ? normalizeIndianWhatsApp(singleShopEntry.shop.whatsapp)
    : '';
  const hasSingleShopValidWa = Boolean(
    singleShopEntry && isValidIndian12DigitWhatsApp(singleShopWa)
  );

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

  async function handlePlaceOrder() {
    if (submitLockRef.current || submitting) return;
    setStatusBanner(null);

    if (!currentUser) {
      setFormError(tr.verifyToPlaceOrderErr);
      return;
    }
    if (!currentUser.emailVerified) {
      setFormError(tr.unverifiedToPlaceOrderErr);
      return;
    }

    const customer = validateForm();
    if (!customer) return;

    if (entries.length === 0) {
      setFormError(tr.cartEmptyTitle);
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const freshNow = Date.now();
      const shopOrders: PlaceOrderShopInput[] = entries.map((entry) => {
        const freshOffer = calculateCartOfferDiscounts(
          entry.shop,
          entry.lines,
          offers,
          freshNow
        );
        const slip = buildOrderSlip(
          entry.shop,
          entry.lines,
          entry.total,
          entry.parchiText,
          { ...customer, shopEmail: entry.shop.email || customer.shopEmail },
          orderMode,
          {
            discountTotal: freshOffer.discountTotal,
            appliedOfferIds: freshOffer.appliedOffers.map((o) => o.id),
            appliedOfferTitles: freshOffer.appliedOffers.map((o) => o.title),
          }
        );
        return {
          shop: entry.shop,
          orderData: {
            msg: slip.msg,
            parchiText: slip.parchiText,
            totalDisplay: slip.totalDisplay,
            total: slip.total,
            subtotal: slip.subtotal,
            discountTotal: slip.discountTotal,
            appliedOfferIds: slip.appliedOfferIds,
            lines: slip.lines.map((l) => ({
              name: l.name,
              unit: l.unit,
              price: Number(l.price),
              qty: Number(l.qty),
              subtotal: Number(l.subtotal),
            })),
          },
        };
      });

      // Firestore atomic commit FIRST — only proceed if cloud save succeeds
      const result = await placeOrdersInFirestore({
        customerUid: currentUser.uid,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerLandmark: customer.landmark,
        customerEmail: customer.custEmail,
        orderMode,
        channel: 'app',
        shopOrders,
      });

      // Save each confirmed order into UID-scoped local cache using matching Firestore IDs
      result.orders.forEach((ord, idx) => {
        const input = shopOrders[idx];
        const cached = recordOrderToHistory(
          customer,
          {
            ...input.orderData,
            itemLinesText: '',
            lines: entries[idx].lines,
            shop: input.shop,
          },
          'app',
          currentUser.uid,
          {
            orderId: ord.orderId,
            parentOrderId: ord.parentOrderId,
          }
        );
        const existing = loadOrders(currentUser.uid);
        saveOrders(
          existing.map((o) =>
            o.orderId === cached.orderId
              ? { ...o, syncedToFirestore: true, status: 'placed' as const }
              : o
          ),
          currentUser.uid
        );

        if (input.shop.ownerUid) {
          void sendInAppNotificationSafe({
            recipientUid: input.shop.ownerUid,
            actorUid: currentUser.uid,
            category: 'order',
            title: `New Order ${ord.orderId} · ${input.shop.name}`,
            titleBn: `নতুন অর্ডার ${ord.orderId} · ${input.shop.name}`,
            message: `${customer.name} placed an order (${ord.totalDisplay}).`,
            messageBn: `${customer.name} একটি নতুন অর্ডার দিয়েছেন (${ord.totalDisplay})।`,
            targetScreen: 'shopkeeper',
            targetEntityId: ord.orderId,
          });
        }
      });

      setConfirmedOrderGroup(result.group);
      setShowConfirmationModal(true);
      onOrderComplete?.(entries.map((e) => e.shop.id));
    } catch (err) {
      setFormError(formatFirebaseErrorMessage(err, lang, 'write'));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  async function syncSingleOrderBestEffort(
    shop: Shop,
    saved: OrderRecord
  ): Promise<{ synced: boolean; errorMsg?: string }> {
    if (!currentUser || !currentUser.emailVerified || !shop.ownerUid) {
      return { synced: false };
    }
    try {
      await saveOrderToFirestore(saved, shop.ownerUid, currentUser.uid);
      const existing = loadOrders(currentUser.uid);
      saveOrders(
        existing.map((o) =>
          o.orderId === saved.orderId
            ? { ...o, syncedToFirestore: true, status: 'placed' as const }
            : o
        ),
        currentUser.uid
      );
      return { synced: true };
    } catch (err) {
      return {
        synced: false,
        errorMsg: formatFirebaseErrorMessage(err, lang, 'write'),
      };
    }
  }

  async function handleCopyOrderSlip() {
    const customer = validateForm();
    if (!customer || entries.length === 0) return;

    const slipBlocks: string[] = [];
    for (const entry of enrichedEntries) {
      const slip = buildOrderSlip(
        entry.shop,
        entry.lines,
        entry.total,
        entry.parchiText,
        customer,
        orderMode,
        {
          discountTotal: entry.offerCalc.discountTotal,
          appliedOfferIds: entry.offerCalc.appliedOffers.map((o) => o.id),
          appliedOfferTitles: entry.offerCalc.appliedOffers.map((o) => o.title),
        }
      );
      const waNumber = normalizeIndianWhatsApp(entry.shop.whatsapp);
      const waDisplay = isValidIndian12DigitWhatsApp(waNumber)
        ? `+${waNumber}`
        : 'Not set';
      slipBlocks.push(`${slip.msg}\nShop WhatsApp: ${waDisplay}`);
    }

    const copied = await copyTextToClipboard(slipBlocks.join('\n\n---\n\n'));
    setStatusBanner({
      type: copied ? 'success' : 'error',
      message: copied
        ? lang === 'bn'
          ? 'অর্ডার স্লিপ কপি হয়েছে! এখন Place Order চাপুন বা শেয়ার করুন।'
          : 'Order slip copied to clipboard! Click Place Order above to submit.'
        : lang === 'bn'
          ? 'ব্রাউজার অটো-কপি ব্লক করেছে।'
          : 'Auto-copy was blocked by the browser.',
    });
  }

  async function handleOptionalWhatsAppShare() {
    if (!singleShopEntry) return;
    const customer = validateForm();
    if (!customer) return;

    const slip = buildOrderSlip(
      singleShopEntry.shop,
      singleShopEntry.lines,
      singleShopEntry.total,
      singleShopEntry.parchiText,
      customer,
      orderMode,
      {
        discountTotal: singleShopEntry.offerCalc.discountTotal,
        appliedOfferIds: singleShopEntry.offerCalc.appliedOffers.map(
          (o) => o.id
        ),
        appliedOfferTitles: singleShopEntry.offerCalc.appliedOffers.map(
          (o) => o.title
        ),
      }
    );
    const waNumber = normalizeIndianWhatsApp(singleShopEntry.shop.whatsapp);
    if (!isValidIndian12DigitWhatsApp(waNumber)) {
      setFormError(
        lang === 'bn'
          ? 'দোকানের WhatsApp নম্বর সঠিক নয়।'
          : 'Shop WhatsApp number is invalid or incomplete.'
      );
      return;
    }

    if (currentUser?.emailVerified && singleShopEntry.shop.ownerUid) {
      const saved = recordOrderToHistory(
        customer,
        slip,
        'whatsapp',
        currentUser.uid
      );
      await syncSingleOrderBestEffort(singleShopEntry.shop, saved);
    }
    openWhatsAppAnchor(waNumber, slip.msg);
  }

  function triggerOrderEmailOptional() {
    if (!singleShopEntry) return;
    const customer = validateForm();
    if (!customer) return;

    const orderData = buildOrderSlip(
      singleShopEntry.shop,
      singleShopEntry.lines,
      singleShopEntry.total,
      singleShopEntry.parchiText,
      customer,
      orderMode,
      {
        discountTotal: singleShopEntry.offerCalc.discountTotal,
        appliedOfferIds: singleShopEntry.offerCalc.appliedOffers.map(
          (o) => o.id
        ),
        appliedOfferTitles: singleShopEntry.offerCalc.appliedOffers.map(
          (o) => o.title
        ),
      }
    );

    if (!isEmailJsConfigured() || typeof window.emailjs === 'undefined') {
      setStatusBanner({
        type: 'info',
        message:
          lang === 'bn'
            ? 'ইমেইল সার্ভিস কনফিগার করা নেই। উপরের Place Order বাটন দিয়ে সরাসরি অর্ডার করুন।'
            : 'Email service is not configured. Use Place Order above to submit directly.',
      });
      return;
    }

    if (!emailJsInitRef.current) {
      window.emailjs.init({ publicKey: EMAILJS_CONFIG.publicKey });
      emailJsInitRef.current = true;
    }

    setStatusBanner({
      type: 'info',
      message: 'Sending order email via EmailJS...',
    });

    window.emailjs
      .send(EMAILJS_CONFIG.serviceId, EMAILJS_CONFIG.templateId, {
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
      })
      .then(() => {
        setStatusBanner({
          type: 'success',
          message: 'Order email sent via EmailJS!',
        });
      })
      .catch(() => {
        setStatusBanner({
          type: 'error',
          message: 'EmailJS could not send the email right now.',
        });
      });
  }

  return (
    <>
      {entries.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef6f1] text-[#14532d]">
            <ShoppingBag className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-stone-900">
            {tr.cartEmptyTitle}
          </h2>
          <p className="mt-1.5 text-xs text-stone-500">{tr.cartEmptyHint}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {onContinueShopping && (
              <button
                type="button"
                onClick={onContinueShopping}
                className="min-h-[44px] rounded-xl bg-[#14532d] px-5 text-xs font-bold text-white hover:bg-[#0f4022]"
              >
                {tr.continueShoppingBtn}
              </button>
            )}
            {onTrackOrders && (
              <button
                type="button"
                onClick={onTrackOrders}
                className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-5 text-xs font-bold text-stone-800 hover:bg-stone-50"
              >
                {tr.trackOrderBtn}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Fulfillment Choice + Address + Payment */}
          <div className="space-y-4 lg:col-span-7">
            {anyShopClosed && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
                {tr.shopClosedBanner}
              </div>
            )}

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
                      setCustPhone(
                        e.target.value.replace(/\D/g, '').slice(0, 10)
                      )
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
                      orderMode === 'pickup'
                        ? tr.pickupAddressPh
                        : tr.landmarkPh
                    }
                    className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 text-sm text-stone-900 focus:border-[#14532d] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className={singleShopEntry ? '' : 'sm:col-span-2'}>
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
                  {singleShopEntry && (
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
                  )}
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

          {/* Right Column: Order Summary & Primary Place Order Action */}
          <div className="space-y-4 lg:col-span-5">
            <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-2xs sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-stone-900">
                    {tr.orderSummary}
                  </h2>
                  <p className="text-[11px] font-semibold text-stone-500">
                    {tr.multiShopCartShopsCount(enrichedEntries.length)}
                  </p>
                </div>
                <span className="text-xs font-bold text-[#14532d]">
                  {orderMode === 'pickup'
                    ? tr.orderMethodDirectBadge
                    : tr.orderMethodHomeBadge}
                </span>
              </div>

              <div className="mt-3 space-y-4">
                {enrichedEntries.map(({ shop, lines, parchiText, offerCalc, total }) => (
                  <div
                    key={shop.id}
                    className="space-y-2 rounded-2xl border border-stone-200/80 bg-[#f5f8f6] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-stone-200/70 pb-2">
                      <p className="truncate text-xs font-extrabold text-stone-900 sm:text-sm">
                        {shop.name}{' '}
                        <span className="font-normal text-stone-500">
                          ({shop.distanceMeters}m {tr.away})
                        </span>
                      </p>
                      <span className="font-mono-nums text-xs font-extrabold text-[#14532d]">
                        ₹{offerCalc.finalTotal}
                      </span>
                    </div>

                    {lines.length === 0 ? (
                      <p className="text-xs text-stone-500">
                        {tr.onlyCustomParchi}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {lines.map((line) => (
                          <div
                            key={`${shop.id}-${line.id}`}
                            className="flex items-start justify-between gap-2 text-xs text-stone-700"
                          >
                            <span>
                              {line.name} ({line.unit}) × {line.qty}
                            </span>
                            <span className="font-mono-nums font-bold text-stone-900">
                              ₹{line.subtotal}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {parchiText && (
                      <div className="rounded-xl border border-dashed border-[#14532d]/30 bg-white p-2.5 text-xs text-stone-800 whitespace-pre-wrap">
                        <p className="mb-0.5 font-bold text-[#14532d]">
                          {tr.customParchiTag}:
                        </p>
                        {parchiText}
                      </div>
                    )}

                    {offerCalc.discountTotal > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-white p-2.5 text-[11px]">
                        <div className="flex items-center justify-between font-bold text-[#15803d]">
                          <span className="inline-flex items-center gap-1">
                            <Sparkles className="h-3 w-3" />
                            <span>
                              {tr.offerDiscountLabel} ({tr.orderSummary} ₹{total})
                            </span>
                          </span>
                          <span className="font-mono-nums">
                            -₹{offerCalc.discountTotal}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {offerCalc.appliedOffers.map((o) => (
                            <OfferCountdownBadge
                              key={o.id}
                              offer={o}
                              lang={lang}
                              compact
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {totalDiscount > 0 && (
                <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-[#eef6f1] px-3 py-2 text-xs font-bold text-[#15803d]">
                  <span>
                    {tr.offerDiscountLabel} ({tr.orderSummary} ₹{grossSubtotal})
                  </span>
                  <span className="font-mono-nums">-₹{totalDiscount}</span>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-stone-200 pt-3 text-base font-extrabold text-stone-900">
                <span>
                  {totalDiscount > 0 ? tr.netPayableLabel : tr.orderTotal}
                </span>
                <span className="font-mono-nums text-[#14532d]">
                  {anyParchi
                    ? grandTotal > 0 || grossSubtotal > 0
                      ? `₹${grandTotal} + Parchi`
                      : tr.toBeBilled
                    : `₹${grandTotal}`}
                </span>
              </div>
            </section>

            {!currentUser && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                <span className="min-w-[180px] flex-1 font-medium">
                  {tr.verifyToPlaceOrderErr}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="min-h-[38px] rounded-xl bg-[#14532d] px-3.5 text-xs font-bold text-white hover:bg-[#0f4022] whitespace-nowrap"
                  >
                    {tr.signInGoogleBtn}
                  </button>
                  {onOpenProfile && (
                    <button
                      type="button"
                      onClick={onOpenProfile}
                      className="min-h-[38px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-[#14532d] hover:bg-[#eef6f1] whitespace-nowrap"
                    >
                      {tr.emailSignInTab}
                    </button>
                  )}
                </div>
              </div>
            )}

            {currentUser && !currentUser.emailVerified && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                <span className="flex-1">{tr.unverifiedToPlaceOrderErr}</span>
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    className="min-h-[36px] rounded-xl bg-amber-900 px-3.5 text-xs font-bold text-white hover:bg-amber-950 whitespace-nowrap"
                  >
                    {tr.navProfile}
                  </button>
                )}
              </div>
            )}

            {formError && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                {formError}
              </div>
            )}

            {/* Primary Checkout Action */}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePlaceOrder()}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#14532d] px-5 py-3.5 text-sm font-extrabold text-white shadow-md transition-colors hover:bg-[#0f4022] disabled:cursor-not-allowed disabled:opacity-60 sm:text-base"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin shrink-0" />
                  <span>{tr.placingOrderBtn}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>{tr.placeOrderBtn}</span>
                </>
              )}
            </button>

            {/* Optional Manual Sharing Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyOrderSlip()}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" />
                <span>{tr.copySlipBtn}</span>
              </button>

              {hasSingleShopValidWa && (
                <button
                  type="button"
                  onClick={() => void handleOptionalWhatsAppShare()}
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-[#eef6f1] px-3 text-xs font-bold text-[#14532d] hover:bg-emerald-100/70"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{tr.contactWhatsAppBtn}</span>
                </button>
              )}

              {singleShopEntry && isEmailJsConfigured() && (
                <button
                  type="button"
                  onClick={triggerOrderEmailOptional}
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-700 hover:bg-stone-50"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span>{tr.sendEmailBtn}</span>
                </button>
              )}
            </div>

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
      )}

      <OrderConfirmationModal
        open={showConfirmationModal}
        lang={lang}
        orderGroup={confirmedOrderGroup}
        onTrackOrder={() => {
          setShowConfirmationModal(false);
          onTrackOrders?.();
        }}
        onContinueShopping={() => {
          setShowConfirmationModal(false);
          onContinueShopping?.();
        }}
        onClose={() => setShowConfirmationModal(false)}
      />
    </>
  );
}
