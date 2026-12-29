"use client";
// AuthModal — elegant, modern authentication dialog.
// Flow: PhoneField (indicatif pays intégré + numéro local) → check-phone →
// (new) PIN create+confirm / (existing) PIN login.
// All inside a shadcn Dialog with smooth Framer Motion step transitions.
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { VibeLogo } from "@/components/vibe/vibe-logo";
import { PhoneField } from "@/components/vibe/phone-field";
import { useVibe } from "@/lib/vibe/store";
import { GEO_COUNTRIES, getCountry, type GeoCountry } from "@/lib/vibe/geo/countries";
import { useI18n } from "@/lib/vibe/i18n";
import { toast } from "sonner";

type Step = "phone" | "pin-create" | "pin-confirm" | "pin-login";

const otpSlotClass =
  "h-12 w-11 sm:h-14 sm:w-12 text-lg sm:text-xl font-semibold rounded-xl border border-input bg-muted/40 dark:bg-white/[0.04] text-foreground";

export function AuthModal({ open, onOpenChange, onSuccess }: { open: boolean; onOpenChange: (o: boolean) => void; onSuccess: () => void }) {
  const { t, apiErr } = useI18n();
  const setMe = useVibe((s) => s.setMe);
  const [step, setStep] = useState<Step>("phone");
  // FR par défaut — PhoneField affine au montage (localStorage du visiteur,
  // puis détection géo /api/vibe/detect).
  const [country, setCountry] = useState<GeoCountry>(
    () => getCountry("FR") ?? GEO_COUNTRIES[0]
  );
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [loading, setLoading] = useState(false);

  // Reset state on close so the modal is fresh for the next open.
  // Intercepting onOpenChange (an event handler) is the lint-compliant way
  // to reset state: no useEffect, no ref access during render.
  function handleOpenChange(o: boolean) {
    if (!o) {
      setStep("phone");
      setPhone("");
      setPin("");
      setConfirmPin("");
      setLoading(false);
    }
    onOpenChange(o);
  }

  const fullPhone = useMemo(() => `${country.dial}${phone.replace(/\s/g, "")}`, [country, phone]);

  async function checkPhone() {
    if (phone.replace(/\s/g, "").length < 6) {
      toast.error(t("landing.auth.invalidPhone"));
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/vibe/auth/check-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setStep(data.exists ? "pin-login" : "pin-create");
    } catch (e: any) {
      toast.error(apiErr(e.message) || t("landing.auth.error"));
    } finally {
      setLoading(false);
    }
  }

  async function register() {
    setLoading(true);
    try {
      const res = await fetch("/api/vibe/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, pin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.user) {
        setMe(data.user);
        useVibe.getState().setRates(data.rates ?? {});
      }
      toast.success(t("landing.auth.welcome"));
      onOpenChange(false);
      onSuccess();
    } catch (e: any) {
      toast.error(apiErr(e.message) || t("landing.auth.error"));
      setStep("pin-create");
      setPin("");
      setConfirmPin("");
    } finally {
      setLoading(false);
    }
  }

  async function login() {
    setLoading(true);
    try {
      const res = await fetch("/api/vibe/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: fullPhone, pin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.user) {
        setMe(data.user);
        useVibe.getState().setRates(data.rates ?? {});
      }
      toast.success(t("landing.auth.welcomeBack"));
      onOpenChange(false);
      onSuccess();
    } catch (e: any) {
      toast.error(apiErr(e.message) || t("landing.auth.error"));
      setPin("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-[420px] sm:max-w-[420px] flex-col gap-0 overflow-hidden rounded-2xl sm:rounded-3xl border border-border v-bg-app! v-fg p-0 shadow-2xl"
      >
        {/* Header épuré adaptatif (clair par défaut, sombre en mode nuit) */}
        <div className="shrink-0 border-b border-border px-5 pt-5 pb-4 sm:px-6 sm:pt-6 sm:pb-5">
          <div className="flex items-center justify-between gap-2">
            <VibeLogo className="[&_svg]:h-8 [&_svg]:w-8" />
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                {step === "phone" && t("landing.auth.stepBadge")}
                {(step === "pin-create" || step === "pin-confirm" || step === "pin-login") && t("landing.auth.security")}
              </span>
              <DialogClose
                aria-label={t("common.close")}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </DialogClose>
            </div>
          </div>
          <div className="mt-4">
            <DialogTitle className="font-display text-lg sm:text-xl font-bold text-foreground">
              {step === "phone" && t("landing.auth.titlePhone")}
              {step === "pin-create" && t("landing.auth.titleCreate")}
              {step === "pin-confirm" && t("landing.auth.titleConfirm")}
              {step === "pin-login" && t("landing.auth.titleLogin")}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-sm mt-1">
              {step === "phone" && t("landing.auth.descPhone")}
              {step === "pin-create" && t("landing.auth.descCreate")}
              {step === "pin-confirm" && t("landing.auth.descConfirm")}
              {step === "pin-login" && t("landing.auth.descLogin")}
            </DialogDescription>
          </div>
        </div>

        {/* Corps scrollable sur petits écrans / clavier ouvert */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6 flex flex-col">
          <AnimatePresence mode="wait">
            {step === "phone" && (
              <motion.div key="phone" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col">
                <label className="text-xs font-semibold text-muted-foreground mb-2">{t("landing.auth.phone")}</label>
                <PhoneField
                  value={{ country, local: phone }}
                  onChange={(v) => {
                    setCountry(v.country);
                    setPhone(v.local);
                  }}
                  onEnter={checkPhone}
                  placeholder={t("landing.auth.phonePlaceholder")}
                  ariaLabel={t("landing.auth.phone")}
                />
                <button
                  onClick={checkPhone}
                  disabled={loading}
                  className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                >
                  {loading ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> {t("landing.auth.checking")}</>
                  ) : (
                    <>{t("common.continue")} <ArrowRight className="h-4 w-4" /></>
                  )}
                </button>
                <p className="text-[11px] text-muted-foreground text-center mt-4 leading-relaxed">
                  {t("landing.auth.legal1")}<br />{t("landing.auth.legal2")}
                </p>
              </motion.div>
            )}

            {step === "pin-create" && (
              <motion.div key="pin-create" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
                <BackBtn onClick={() => setStep("phone")} />
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <InputOTP maxLength={4} value={pin} onChange={setPin}>
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
                <AnimatePresence>
                  {pin.length === 4 && (
                    <motion.button
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      onClick={() => setStep("pin-confirm")}
                      className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    >
                      {t("common.continue")} <ArrowRight className="h-4 w-4" />
                    </motion.button>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {step === "pin-confirm" && (
              <motion.div key="pin-confirm" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
                <BackBtn onClick={() => { setConfirmPin(""); setStep("pin-create"); }} />
                <InputOTP
                  maxLength={4}
                  value={confirmPin}
                  disabled={loading}
                  onChange={(v) => {
                    setConfirmPin(v);
                    if (v.length === 4 && v === pin) register();
                    else if (v.length === 4 && v !== pin) toast.error(t("landing.auth.pinMismatch"));
                  }}
                >
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
                {loading && (
                  <p className="text-sm text-muted-foreground mt-5 flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> {t("landing.auth.creating")}
                  </p>
                )}
              </motion.div>
            )}

            {step === "pin-login" && (
              <motion.div key="pin-login" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
                <BackBtn onClick={() => setStep("phone")} />
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
                  <KeyRound className="h-5 w-5" />
                </div>
                <InputOTP maxLength={4} value={pin} disabled={loading} onChange={setPin}>
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
                <AnimatePresence>
                  {pin.length === 4 && (
                    <motion.button
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      disabled={loading}
                      onClick={login}
                      className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t("landing.auth.signIn")}
                    </motion.button>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BackBtn({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} className="self-start mb-3 text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 transition">
      <ArrowLeft className="h-4 w-4" /> {t("common.back")}
    </button>
  );
}
