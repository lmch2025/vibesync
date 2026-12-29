"use client";
// Auth flow: phone (PhoneField — indicatif pays intégré + numéro local) →
// check-phone → (new user) PIN create+confirm / (existing user) PIN login.
// Même flux que la modale d'auth du landing (auth-modal.tsx) — l'ancien flux
// OTP appelait /api/vibe/auth/request-otp qui n'existait pas (404 systématique).
import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck, KeyRound } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { VibeLogo } from "@/components/vibe/vibe-logo";
import { PhoneField } from "@/components/vibe/phone-field";
import { useVibe } from "@/lib/vibe/store";
import { useI18n } from "@/lib/vibe/i18n";
import { LangSwitcher } from "@/components/vibe/lang-switcher";
import { GEO_COUNTRIES, getCountry, type GeoCountry } from "@/lib/vibe/geo/countries";
import { toast } from "sonner";
import { celebrate, haptic, sfx, useShake } from "./interactive-animations";

type Step = "phone" | "pin-create" | "pin-confirm" | "pin-login";

export function AuthScreen({ onSuccess }: { onSuccess: () => void }) {
  const setMe = useVibe((s) => s.setMe);
  const { t, apiErr } = useI18n();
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

  // Feedback immersif : shake de la carte sur erreur, célébration unique au succès.
  const { controls: shakeControls, trigger: triggerShake } = useShake();
  const celebratedRef = useRef(false);

  // Le numéro complet (indicatif + numéro local sans espaces) envoyé aux API.
  const fullPhone = useMemo(
    () => `${country.dial}${phone.replace(/\s/g, "")}`,
    [country, phone]
  );

  function fireAuthCelebrate() {
    if (celebratedRef.current) return; // garde anti double-fire (StrictMode)
    celebratedRef.current = true;
    celebrate({ sound: "chime", confettiCount: 90, hapticPattern: [10, 20, 10] });
  }

  function authError(message: string) {
    sfx.play("error");
    triggerShake();
    toast.error(message);
  }

  // Chaque chiffre saisi → pop discret + micro-haptique.
  function digitTap() {
    sfx.play("pop");
    haptic(6);
  }

  // Étape 1 → le numéro existe-t-il déjà ? (PIN login) sinon création de compte.
  async function checkPhone() {
    if (phone.replace(/\s/g, "").length < 6) {
      authError(t("auth.phoneInvalid"));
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
      authError(apiErr(e.message) || t("auth.error"));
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
      // Use the user + rates returned directly by the auth response — no second
      // /me fetch. This is critical in cross-site iframe contexts where the
      // session cookie may not be sent on the immediate next request.
      if (data.user) {
        setMe(data.user);
        useVibe.getState().setRates(data.rates ?? {});
      }
      toast.success(t("auth.welcomeToast"));
      fireAuthCelebrate();
      onSuccess();
    } catch (e: any) {
      authError(apiErr(e.message) || t("auth.error"));
      setStep("pin-create");
      setPin("");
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
      // Use the user + rates returned directly by the auth response — no second
      // /me fetch (robust against cross-site iframe cookie restrictions).
      if (data.user) {
        setMe(data.user);
        useVibe.getState().setRates(data.rates ?? {});
      }
      toast.success(t("auth.welcomeBackToast"));
      fireAuthCelebrate();
      onSuccess();
    } catch (e: any) {
      authError(apiErr(e.message) || t("auth.error"));
      setPin("");
    } finally {
      setLoading(false);
    }
  }

  const otpSlotClass =
    "h-12 w-11 sm:h-14 sm:w-12 text-lg sm:text-xl font-semibold rounded-xl border border-input bg-muted/40 dark:bg-white/[0.04] text-foreground";

  return (
    <motion.div
      animate={shakeControls}
      className="relative flex w-full max-w-[420px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-border v-surface-solid v-fg shadow-xl"
    >
      {/* En-tête épuré — logo et sélecteur de langue sans chevauchement */}
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-border px-5 py-4 sm:px-6 sm:py-5">
        <VibeLogo className="[&_svg]:h-8 [&_svg]:w-8" />
        <LangSwitcher tone="default" />
      </div>

      {/* Corps scrollable sur petits écrans ou clavier ouvert */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6 flex flex-col">
        <AnimatePresence mode="wait">
          {step === "phone" && (
            <motion.div key="phone" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col">
              <h2 className="font-display text-lg sm:text-xl font-bold text-center text-foreground mb-1.5">{t("auth.title")}</h2>
              <p className="text-sm text-muted-foreground text-center mb-6">
                {t("auth.subtitle")}
              </p>
              <label className="text-xs font-semibold text-muted-foreground mb-2">{t("auth.phone")}</label>
              <PhoneField
                value={{ country, local: phone }}
                onChange={(v) => {
                  setCountry(v.country);
                  setPhone(v.local);
                }}
                onEnter={checkPhone}
                placeholder={t("auth.phonePlaceholder")}
                ariaLabel={t("auth.phone")}
              />
              <button
                onClick={checkPhone}
                disabled={loading}
                className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
              >
                {loading ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> {t("auth.checking")}</>
                ) : (
                  <>{t("auth.continue")} <ArrowRight className="h-4 w-4" /></>
                )}
              </button>
              <p className="text-[11px] text-muted-foreground text-center mt-4 leading-relaxed">
                {t("auth.legal")}
              </p>
            </motion.div>
          )}

          {step === "pin-create" && (
            <motion.div key="pin-create" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
              <button
                type="button"
                onClick={() => setStep("phone")}
                className="self-start mb-3 text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 transition"
              >
                <ArrowLeft className="h-4 w-4" /> {t("auth.back")}
              </button>
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-center text-foreground mb-1.5">{t("auth.pinCreateTitle")}</h2>
              <p className="text-sm text-muted-foreground text-center mb-6">
                {t("auth.pinCreateHint")}
              </p>
              <div className="flex justify-center">
                <InputOTP maxLength={4} value={pin} onChange={(v) => { if (v.length > pin.length) digitTap(); setPin(v); }}>
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <AnimatePresence>
                {pin.length === 4 && (
                  <motion.button
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    onClick={() => setStep("pin-confirm")}
                    className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition"
                  >
                    {t("auth.continue")} <ArrowRight className="h-4 w-4" />
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {step === "pin-confirm" && (
            <motion.div key="pin-confirm" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
              <button
                type="button"
                onClick={() => {
                  setConfirmPin("");
                  setStep("pin-create");
                }}
                className="self-start mb-3 text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 transition"
              >
                <ArrowLeft className="h-4 w-4" /> {t("auth.back")}
              </button>
              <h2 className="font-display text-lg sm:text-xl font-bold text-center text-foreground mb-1.5">{t("auth.pinConfirmTitle")}</h2>
              <p className="text-sm text-muted-foreground text-center mb-6">{t("auth.pinConfirmHint")}</p>
              <div className="flex justify-center">
                <InputOTP
                  maxLength={4}
                  value={confirmPin}
                  disabled={loading}
                  onChange={(v) => {
                    if (v.length > confirmPin.length) digitTap();
                    setConfirmPin(v);
                    if (v.length === 4 && v === pin) register();
                    else if (v.length === 4 && v !== pin) authError(t("auth.pinMismatch"));
                  }}
                >
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
              {loading && (
                <p className="text-center text-sm text-muted-foreground mt-5 flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> {t("auth.creatingAccount")}
                </p>
              )}
            </motion.div>
          )}

          {step === "pin-login" && (
            <motion.div key="pin-login" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex-1 flex flex-col items-center">
              <button
                type="button"
                onClick={() => setStep("phone")}
                className="self-start mb-3 text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 transition"
              >
                <ArrowLeft className="h-4 w-4" /> {t("auth.back")}
              </button>
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
                <KeyRound className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-center text-foreground mb-1.5">{t("auth.pinLoginTitle")}</h2>
              <p className="text-sm text-muted-foreground text-center mb-6">{t("auth.pinLoginHint")}</p>
              <div className="flex justify-center">
                <InputOTP maxLength={4} value={pin} disabled={loading} onChange={(v) => { if (v.length > pin.length) digitTap(); setPin(v); }}>
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className={otpSlotClass} />
                    <InputOTPSlot index={1} className={otpSlotClass} />
                    <InputOTPSlot index={2} className={otpSlotClass} />
                    <InputOTPSlot index={3} className={otpSlotClass} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
              <AnimatePresence>
                {pin.length === 4 && (
                  <motion.button
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    disabled={loading}
                    onClick={login}
                    className="mt-5 h-11 sm:h-12 w-full rounded-2xl bg-foreground text-background font-semibold shadow-sm hover:bg-foreground/90 flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                  >
                    {loading ? (
                      <><Loader2 className="h-4 w-4 animate-spin" /> {t("auth.signingIn")}</>
                    ) : (
                      t("auth.signIn")
                    )}
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
