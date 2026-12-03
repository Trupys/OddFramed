"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Check, Zap, Sparkles, ShieldCheck, Loader2, Clock } from "lucide-react";
import { formatBytes, STORAGE_LIMITS, PHOTO_LIMITS } from "@/lib/constants";
import { useFocusTrap } from "@/lib/use-focus-trap";

const PLAN_ORDER = ["free", "pro", "ultra"];

type PricingModalProps = {
  isOpen: boolean;
  onClose: () => void;
  currentPlan?: string;
  /** False until payments are set up: paid plans show "Coming soon". */
  paymentsEnabled?: boolean;
};

export function PricingModal({ isOpen, onClose, currentPlan = "free", paymentsEnabled = false }: PricingModalProps) {
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, isOpen);

  // Escape closes the window, like clicking outside it.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleUpgrade = async (planTarget: string) => {
    if (planTarget === currentPlan) return;

    try {
      setLoadingPlan(planTarget);
      setErrorMsg(null);

      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planTarget }),
      });

      const data = await res.json();

      if (!res.ok || !data.url) {
        throw new Error(data.error || "Failed to initiate Stripe Checkout session");
      }

      window.location.assign(data.url);
    } catch (err) {
      console.error("Upgrade checkout error:", err);
      setErrorMsg(err instanceof Error && err.message ? err.message : "Failed to launch payment checkout");
      setLoadingPlan(null);
    }
  };

  const plans = [
    {
      id: "free",
      name: "Free",
      price: "$0",
      period: "forever",
      storage: formatBytes(STORAGE_LIMITS.free),
      photos: `${PHOTO_LIMITS.free} Photos`,
      description: "Great for trying out OddFramed",
      features: [
        "Interactive Map & 3D Globe",
        "Automatic Location & Camera Data",
        "Collections & Sorting",
        `${formatBytes(STORAGE_LIMITS.free)} Cloud Storage`,
      ],
      popular: false,
    },
    {
      id: "pro",
      name: "Pro",
      price: "$3.99",
      period: "/ month",
      storage: formatBytes(STORAGE_LIMITS.pro),
      photos: `${PHOTO_LIMITS.pro.toLocaleString()} Photos`,
      description: "Perfect for active photographers",
      features: [
        "All Free Features Included",
        `${formatBytes(STORAGE_LIMITS.pro)} Cloud Storage`,
        `Up to ${PHOTO_LIMITS.pro.toLocaleString()} Full-Resolution Photos`,
        "Cancel Anytime",
      ],
      popular: true,
    },
    {
      id: "ultra",
      name: "Ultra",
      price: "$9.99",
      period: "/ month",
      storage: formatBytes(STORAGE_LIMITS.ultra),
      photos: `${PHOTO_LIMITS.ultra.toLocaleString()} Photos`,
      description: "Maximum capacity for massive archives",
      features: [
        "All Pro Features Included",
        `${formatBytes(STORAGE_LIMITS.ultra)} Cloud Storage`,
        `Up to ${PHOTO_LIMITS.ultra.toLocaleString()} Full-Resolution Photos`,
        "Cancel Anytime",
      ],
      popular: false,
    },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-background/70 backdrop-blur-md animate-in fade-in duration-200"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Upgrade storage and limits" className="relative bg-card w-full max-w-4xl max-h-[90dvh] rounded-2xl shadow-2xl border border-border flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border bg-muted/20">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-foreground text-background rounded-lg">
              <Zap size={20} />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">Upgrade Storage & Limits</h2>
              <p className="text-xs text-muted-foreground">
                {paymentsEnabled ? "More room for your photos" : "Paid plans are coming soon"}
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            aria-label="Close"
            className="p-2 rounded-full transition-colors text-muted-foreground hover:text-foreground"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 sm:p-8 overflow-y-auto flex flex-col gap-6 bg-background">
          {!paymentsEnabled && (
            <div className="p-3.5 rounded-lg bg-muted/40 border border-border/60 text-muted-foreground text-xs font-medium text-center">
              Pro and Ultra are coming soon. Everything on the Free plan works today.
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium text-center">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((plan) => {
              const isCurrent = currentPlan.toLowerCase() === plan.id;
              const isDowngrade = PLAN_ORDER.indexOf(plan.id) < PLAN_ORDER.indexOf(currentPlan.toLowerCase());
              const isLoading = loadingPlan === plan.id;

              return (
                <div 
                  key={plan.id}
                  className={`relative flex flex-col justify-between p-6 rounded-xl border transition-all duration-200 ${
                    plan.popular 
                      ? 'border-foreground shadow-lg bg-muted/10' 
                      : 'border-border bg-card hover:border-border/80'
                  }`}
                >
                  {plan.popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-foreground text-background text-[10px] font-extrabold uppercase rounded-full shadow-sm flex items-center gap-1 whitespace-nowrap">
                      <Sparkles size={12} /> Popular Choice
                    </div>
                  )}

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-bold">{plan.name}</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">{plan.description}</p>
                    </div>

                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-black tracking-tight">{plan.price}</span>
                      <span className="text-xs text-muted-foreground">{plan.period}</span>
                    </div>

                    <div className="p-3 rounded-lg bg-muted/40 border border-border/50 text-xs font-semibold flex justify-between items-center">
                      <span>{plan.storage}</span>
                      <span className="text-muted-foreground">•</span>
                      <span>{plan.photos}</span>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-border/50">
                      {plan.features.map((feat, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Check size={14} className="text-foreground shrink-0" />
                          <span>{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-6 mt-4">
                    {isCurrent ? (
                      <button 
                        disabled 
                        className="w-full py-2.5 rounded-lg border border-border bg-muted/50 text-muted-foreground text-xs font-semibold flex items-center justify-center gap-1.5 cursor-default"
                      >
                        <ShieldCheck size={14} /> Current Plan
                      </button>
                    ) : !paymentsEnabled ? (
                      <button
                        disabled
                        className="w-full py-2.5 rounded-lg border border-dashed border-border bg-muted/30 text-muted-foreground text-xs font-semibold flex items-center justify-center gap-1.5 cursor-default"
                      >
                        <Clock size={14} /> Coming soon
                      </button>
                    ) : (
                      <button
                        disabled={loadingPlan !== null}
                        onClick={() => handleUpgrade(plan.id)}
                        className={`w-full py-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm ${
                          plan.popular 
                            ? 'bg-foreground text-background hover:opacity-90' 
                            : 'border border-border bg-card text-foreground/75 hover:text-foreground hover:border-foreground/50'
                        }`}
                      >
                        {isLoading ? (
                          <>
                            <Loader2 size={14} className="animate-spin" /> Redirecting to Checkout...
                          </>
                        ) : (
                          <>
                            {isDowngrade ? "Switch to" : "Upgrade to"} {plan.name}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </div>,
    document.body
  );
}
