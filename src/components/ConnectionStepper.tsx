'use client';

import React from 'react';
import { Check, Eye, CalendarCheck, IdCard, Handshake, ShieldCheck, XCircle, AlertTriangle } from 'lucide-react';

interface ConnectionStepperProps {
  stage?: string | null; // REQUESTED, ACCEPTED, DECLINED, VISIT_NEGOTIATION, CLOSED
  dealOutcome?: string | null; // IN_PROGRESS, AWAITING_CONFIRMATION, DEAL_VERIFIED, UNDER_VERIFICATION, DEAL_UNSUCCESSFUL
  leadId?: string | null;
  compact?: boolean;
}

const STEPS = [
  { key: 1, label: 'Viewed', icon: Eye },
  { key: 2, label: 'Connected', icon: CalendarCheck },
  { key: 3, label: 'Lead ID', icon: IdCard },
  { key: 4, label: 'Visit / Deal', icon: Handshake },
  { key: 5, label: 'Confirmed', icon: ShieldCheck },
];

export default function ConnectionStepper({
  stage,
  dealOutcome,
  leadId,
  compact = false,
}: ConnectionStepperProps) {
  let activeStep = 1;
  if (stage === 'REQUESTED') activeStep = 2;
  else if (stage === 'ACCEPTED') activeStep = 3;
  else if (stage === 'VISIT_NEGOTIATION') activeStep = 4;
  else if (stage === 'CLOSED' || dealOutcome === 'DEAL_VERIFIED' || dealOutcome === 'UNDER_VERIFICATION' || dealOutcome === 'DEAL_UNSUCCESSFUL') activeStep = 5;
  else if (dealOutcome === 'AWAITING_CONFIRMATION') activeStep = 4;

  const isDeclined = stage === 'DECLINED';
  const isVerified = dealOutcome === 'DEAL_VERIFIED';
  const isDispute = dealOutcome === 'UNDER_VERIFICATION';
  const isFailed = dealOutcome === 'DEAL_UNSUCCESSFUL';

  return (
    <div className="w-full">
      <div className="flex items-center justify-between relative">
        <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-gray-200 -translate-y-1/2 z-0" />
        {!isDeclined && (
          <div
            className={`absolute top-1/2 left-0 h-0.5 -translate-y-1/2 z-0 transition-all duration-300 ${
              isVerified ? 'bg-emerald-500' : isDispute ? 'bg-amber-500' : isFailed ? 'bg-red-400' : 'bg-blue-600'
            }`}
            style={{ width: `${((activeStep - 1) / (STEPS.length - 1)) * 100}%` }}
          />
        )}

        {STEPS.map((s) => {
          const Icon = s.icon;
          const completed = !isDeclined && s.key < activeStep;
          const current = !isDeclined && s.key === activeStep;
          const sizeCls = compact ? 'w-7 h-7' : 'w-8 h-8 sm:w-9 sm:h-9';

          let circleCls = 'bg-white border-2 border-gray-200 text-gray-400';
          if (isDeclined && s.key === 2) {
            circleCls = 'bg-red-500 border-red-500 text-white';
          } else if (isVerified && s.key <= 5) {
            circleCls = 'bg-emerald-600 border-emerald-600 text-white shadow-xs';
          } else if (isDispute && s.key === 5) {
            circleCls = 'bg-amber-500 border-amber-500 text-white ring-4 ring-amber-100';
          } else if (isFailed && s.key === 5) {
            circleCls = 'bg-red-500 border-red-500 text-white ring-4 ring-red-100';
          } else if (completed) {
            circleCls = 'bg-blue-600 border-blue-600 text-white';
          } else if (current) {
            circleCls = 'bg-blue-600 border-blue-600 text-white ring-4 ring-blue-100';
          }

          return (
            <div key={s.key} className="relative z-10 flex flex-col items-center">
              <div className={`${sizeCls} rounded-full flex items-center justify-center transition-all ${circleCls}`}>
                {isDeclined && s.key === 2 ? (
                  <XCircle className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                ) : isDispute && s.key === 5 ? (
                  <AlertTriangle className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                ) : completed || (isVerified && s.key === 5) ? (
                  <Check className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                ) : (
                  <Icon className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                )}
              </div>
              {!compact && (
                <span
                  className={`mt-1.5 text-[10px] font-bold text-center whitespace-nowrap ${
                    completed || current ? 'text-gray-900' : 'text-gray-400'
                  }`}
                >
                  {s.label}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {leadId && !compact && (
        <div className="mt-3 flex justify-center">
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-black font-mono">
            Lead ID: {leadId}
          </span>
        </div>
      )}
    </div>
  );
}
