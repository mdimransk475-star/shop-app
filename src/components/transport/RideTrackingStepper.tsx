import { CheckCircle2, XCircle } from 'lucide-react';
import { RIDE_STATUS_FLOW } from '../../config/appConfig';
import { translateRideStatus } from '../../i18n/translations';
import { Language, RideBookingStatus } from '../../types/parchi';

interface RideTrackingStepperProps {
  lang: Language;
  status: RideBookingStatus;
}

export function RideTrackingStepper({ lang, status }: RideTrackingStepperProps) {
  if (status === 'cancelled') {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-700">
        <XCircle className="h-4 w-4 shrink-0" />
        <span>{translateRideStatus(lang, 'cancelled')}</span>
      </div>
    );
  }

  const activeIdx = Math.max(0, RIDE_STATUS_FLOW.indexOf(status));

  return (
    <div className="rounded-xl border border-stone-200 bg-[#f7faf8] p-3">
      <div className="grid grid-cols-5 gap-1.5">
        {RIDE_STATUS_FLOW.map((step, idx) => {
          const completed = idx <= activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <div key={step} className="flex flex-col items-center text-center">
              <div
                className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold transition-colors ${
                  completed
                    ? 'border-[#14532d] bg-[#14532d] text-white'
                    : 'border-stone-300 bg-white text-stone-400'
                } ${isCurrent ? 'ring-2 ring-[#14532d]/25' : ''}`}
              >
                {completed ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
              </div>
              <span
                className={`mt-1.5 text-[10px] leading-tight ${
                  isCurrent
                    ? 'font-extrabold text-[#14532d]'
                    : completed
                      ? 'font-semibold text-stone-800'
                      : 'font-medium text-stone-400'
                }`}
              >
                {translateRideStatus(lang, step)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
