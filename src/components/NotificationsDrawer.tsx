import { useMemo, useState } from 'react';
import {
  Bell,
  Car,
  CheckCheck,
  Package,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getTranslator } from '../i18n/translations';
import {
  deleteNotificationInFirestore,
  markAllNotificationsReadInFirestore,
  markNotificationReadInFirestore,
} from '../services/marketplaceExtrasService';
import { AppNotification, Language, Screen } from '../types/parchi';
import { formatOrderDate } from '../utils/helpers';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Language;
  userId?: string;
  notifications: AppNotification[];
  onNavigateScreen: (screen: Screen) => void;
  onNotify?: (msg: string, tone?: 'info' | 'error') => void;
}

export function NotificationsDrawer({
  open,
  onClose,
  lang,
  userId,
  notifications,
  onNavigateScreen,
  onNotify,
}: NotificationsDrawerProps) {
  const tr = getTranslator(lang);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [markingAll, setMarkingAll] = useState(false);

  const unreadIds = useMemo(
    () => notifications.filter((n) => !n.isRead).map((n) => n.id),
    [notifications]
  );

  const displayed = useMemo(
    () =>
      filterMode === 'unread'
        ? notifications.filter((n) => !n.isRead)
        : notifications,
    [notifications, filterMode]
  );

  if (!open) return null;

  async function handleMarkAllRead() {
    if (!userId || unreadIds.length === 0) return;
    setMarkingAll(true);
    try {
      await markAllNotificationsReadInFirestore(userId, unreadIds);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Could not mark notifications read.',
        'error'
      );
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleOpenNotification(notif: AppNotification) {
    if (userId && !notif.isRead) {
      void markNotificationReadInFirestore(userId, notif.id).catch(() => {});
    }
    if (notif.targetScreen) {
      onNavigateScreen(notif.targetScreen);
      onClose();
    }
  }

  async function handleDelete(notifId: string) {
    if (!userId) return;
    try {
      await deleteNotificationInFirestore(userId, notifId);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to remove notification.',
        'error'
      );
    }
  }

  function renderIcon(cat: AppNotification['category']) {
    if (cat === 'ride') return <Car className="h-4 w-4 text-[#14532d]" />;
    if (cat === 'offer') return <Sparkles className="h-4 w-4 text-amber-600" />;
    if (cat === 'order') return <Package className="h-4 w-4 text-[#14532d]" />;
    return <Bell className="h-4 w-4 text-[#14532d]" />;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notifications-drawer-title"
    >
      <div
        className="flex h-full w-full max-w-full flex-col overflow-hidden bg-white shadow-2xl sm:max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef6f1] text-[#14532d]">
              <Bell className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="notifications-drawer-title"
                className="font-display truncate text-base font-bold text-stone-900"
              >
                {tr.notificationsTitle}
              </h2>
              <p className="text-[11px] text-stone-500">
                {unreadIds.length > 0
                  ? `${unreadIds.length} ${lang === 'bn' ? 'টি অপঠিত' : 'unread'}`
                  : lang === 'bn'
                    ? 'সব পড়া হয়েছে'
                    : 'All caught up'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr.cancel}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter & Mark All */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-[#f6f8f7] px-4 py-2.5 sm:px-5">
          <div className="inline-flex shrink-0 rounded-xl border border-stone-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                filterMode === 'all'
                  ? 'bg-[#14532d] text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tr.allFilterLabel} ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unread')}
              className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                filterMode === 'unread'
                  ? 'bg-[#14532d] text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tr.unreadFilterLabel} ({unreadIds.length})
            </button>
          </div>

          {userId && unreadIds.length > 0 && (
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#14532d] hover:underline disabled:opacity-50"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>{tr.markAllReadBtn}</span>
            </button>
          )}
        </div>

        {/* List */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {!userId ? (
            <div className="rounded-2xl border border-stone-200 bg-[#f8fbf9] p-6 text-center text-xs text-stone-600">
              {tr.notificationsSignInHint}
            </div>
          ) : displayed.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-[#f8fbf9] p-6 text-center text-xs text-stone-500">
              {tr.noNotificationsYet}
            </div>
          ) : (
            displayed.map((n) => {
              const title =
                lang === 'bn' && n.titleBn ? n.titleBn : n.title;
              const message =
                lang === 'bn' && n.messageBn ? n.messageBn : n.message;

              return (
                <div
                  key={n.id}
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 transition-colors ${
                    n.isRead
                      ? 'border-stone-200 bg-white'
                      : 'border-[#14532d]/30 bg-[#eef6f1]/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenNotification(n)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-stone-200">
                      {renderIcon(n.category)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {!n.isRead && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#14532d]" />
                        )}
                        <p className="truncate font-display text-xs font-bold text-stone-900 sm:text-sm">
                          {title}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-stone-600">
                        {message}
                      </p>
                      {n.createdAt && (
                        <p className="mt-1 font-mono-nums text-[10px] text-stone-400">
                          {formatOrderDate(n.createdAt, lang)}
                        </p>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(n.id)}
                    aria-label={tr.deleteBtn}
                    className="shrink-0 rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
