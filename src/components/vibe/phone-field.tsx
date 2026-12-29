"use client";
// PhoneField — champ téléphone unique où l'indicatif pays fait partie
// INTÉGRANTE du champ : chip « 🇨🇲 +237 ▾ » à gauche (ouvre le sélecteur),
// séparateur vertical subtil, puis input du numéro LOCAL à droite.
// Partagé entre la modale d'auth du landing (auth-modal.tsx) et l'écran
// d'auth in-app (app/auth-screen.tsx) — style immersif sombre h-12 rounded-2xl.
//
// AUCUNE logique métier ici : l'appelant construit le numéro complet
// (`country.dial + local`). Le composant gère en revanche toute l'UX du choix
// du pays :
//  • résolution initiale : dernier choix du visiteur (localStorage) >
//    GET /api/vibe/detect (x-vercel-ip-country) > valeur fournie par l'appelant ;
//  • persistance du choix à chaque sélection explicite ;
//  • sélecteur mondial (250 pays de GEO_COUNTRIES) avec recherche insensible
//    au nom FR, au nom EN, à l'ISO et à l'indicatif.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useI18n } from "@/lib/vibe/i18n";
import {
  GEO_COUNTRIES,
  countryNameLocalized,
  flagEmoji,
  getCountry,
  type GeoCountry,
} from "@/lib/vibe/geo/countries";
import { cn } from "@/lib/utils";
import { haptic, sfx } from "@/components/vibe/app/interactive-animations";

/// Valeur contrôlée : pays sélectionné + numéro LOCAL (sans indicatif).
export type PhoneFieldValue = { country: GeoCountry; local: string };

/// localStorage — dernier pays explicitement choisi par ce visiteur
/// (prime sur toute détection géo à la visite suivante).
const STORAGE_KEY = "tiluu_phone_country";

/// Détection géo mémoïsée au niveau module : UN SEUL appel à
/// /api/vibe/detect par chargement de page, même si le champ est
/// démonté/remonté (retour arrière entre les étapes d'auth par exemple).
let detectPromise: Promise<{ country?: string }> | null = null;
function detectCountry(): Promise<{ country?: string }> {
  detectPromise ??= fetch("/api/vibe/detect")
    .then((r) => r.json())
    .catch(() => ({}) as { country?: string });
  return detectPromise;
}

/// Normalisation insensible aux accents et à la casse (ex. "cote" → Côte d'Ivoire).
function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function PhoneField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  onEnter,
}: {
  value: PhoneFieldValue;
  onChange: (v: PhoneFieldValue) => void;
  /// Placeholder du numéro local (ex « 6 12 34 56 78 »).
  placeholder?: string;
  /// Accessibilité du champ numéro (défaut : le placeholder).
  ariaLabel?: string;
  /// Appelé quand l'utilisateur presse Entrée dans le champ numéro —
  /// laisse l'appelant soumettre son flux (check-phone…) au clavier.
  onEnter?: () => void;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /// true dès que le pays a été choisi à la main dans CETTE session :
  /// la détection asynchrone initiale ne doit jamais écraser un choix humain.
  const touchedRef = useRef(false);

  /// Dernières props vues — l'effet de résolution initiale (montage seul)
  /// doit agir sur l'état à jour (numéro déjà tapé ?) sans se ré-exécuter
  /// et sans lire/écrire de ref pendant le rendu.
  const latestRef = useRef({ value, onChange });
  useEffect(() => {
    latestRef.current = { value, onChange };
  });

  /// Résolution du pays initial — UNE fois par montage :
  /// localStorage (visite précédente) > détection géo > rien (l'appelant
  /// garde sa valeur par défaut). Ne touche jamais au numéro local.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* mode privé — équivalent absent */
    }
    const remembered = stored ? getCountry(stored) : null;
    if (remembered) {
      // Le choix d'une visite précédent prime sur toute détection.
      if (remembered.iso !== latestRef.current.value.country.iso) {
        latestRef.current.onChange({
          country: remembered,
          local: latestRef.current.value.local,
        });
      }
      return;
    }
    let cancelled = false;
    detectCountry().then((d) => {
      if (cancelled || touchedRef.current) return;
      const detected = getCountry(d?.country);
      const cur = latestRef.current.value;
      if (detected && detected.iso !== cur.country.iso) {
        latestRef.current.onChange({ country: detected, local: cur.local });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /// Lignes du sélecteur — recalculées uniquement quand la langue change.
  /// La recherche porte sur le nom FR + le nom EN + l'ISO + l'indicatif.
  const rows = useMemo(
    () =>
      GEO_COUNTRIES.map((c) => {
        const name = countryNameLocalized(c.iso, lang);
        const fr = countryNameLocalized(c.iso, "fr");
        const en = countryNameLocalized(c.iso, "en");
        const dialDigits = c.dial.replace("+", "");
        return {
          c,
          name,
          normName: normalizeSearch(name),
          normIso: c.iso.toLowerCase(),
          dialDigits,
          searchNorm: normalizeSearch(`${name} ${fr} ${en} ${c.iso} ${c.dial} ${dialDigits}`),
        };
      }),
    [lang],
  );

  /// Filtrage et pertinence sans réordonner le DOM à la volée hors recherche :
  /// quand query est vide, l'ordre prioritaire francophone/africain est préservé.
  const filteredRows = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return rows;
    const qDigits = q.startsWith("+") ? q.slice(1) : q;
    const exact: typeof rows = [];
    const startsWith: typeof rows = [];
    const contains: typeof rows = [];

    for (const r of rows) {
      if (r.normIso === q || r.c.dial === q || (qDigits && r.dialDigits === qDigits)) {
        exact.push(r);
      } else if (
        r.normName.startsWith(q) ||
        (qDigits && r.dialDigits.startsWith(qDigits))
      ) {
        startsWith.push(r);
      } else if (
        r.searchNorm.includes(q) ||
        (qDigits && r.dialDigits.includes(qDigits))
      ) {
        contains.push(r);
      }
    }
    return [...exact, ...startsWith, ...contains];
  }, [rows, query]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next) {
        setQuery("");
        setHighlightedIdx(-1);
      } else {
        const selectedIdx = rows.findIndex((r) => r.c.iso === value.country.iso);
        setHighlightedIdx(selectedIdx);
        requestAnimationFrame(() => {
          const list = listRef.current;
          if (!list) return;
          if (selectedIdx >= 0) {
            const target = list.children[selectedIdx] as HTMLElement | undefined;
            if (target) {
              const offset = target.offsetTop - list.clientHeight / 2 + target.clientHeight / 2;
              list.scrollTop = Math.max(0, offset);
            }
          } else {
            list.scrollTop = 0;
          }
        });
      }
    },
    [rows, value.country.iso],
  );

  function selectCountry(c: GeoCountry) {
    setOpen(false);
    setQuery("");
    setHighlightedIdx(-1);
    if (c.iso === value.country.iso) return;
    touchedRef.current = true;
    try {
      localStorage.setItem(STORAGE_KEY, c.iso);
    } catch {
      /* mode privé — le choix ne survivra pas à la session */
    }
    onChange({ country: c, local: value.local });
    sfx.play("pop");
    haptic(6);
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (filteredRows.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = highlightedIdx < filteredRows.length - 1 ? highlightedIdx + 1 : 0;
      setHighlightedIdx(next);
      const child = listRef.current?.children[next] as HTMLElement | undefined;
      child?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = highlightedIdx > 0 ? highlightedIdx - 1 : filteredRows.length - 1;
      setHighlightedIdx(prev);
      const child = listRef.current?.children[prev] as HTMLElement | undefined;
      child?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target =
        highlightedIdx >= 0 && highlightedIdx < filteredRows.length
          ? filteredRows[highlightedIdx]
          : filteredRows[0];
      if (target) selectCountry(target.c);
    }
  }

  return (
    <div className="flex h-12 w-full items-stretch rounded-2xl border border-input bg-background/80 dark:bg-white/[0.04] text-foreground transition-[border-color,box-shadow] focus-within:border-foreground/40 focus-within:ring-2 focus-within:ring-foreground/10">
      {/* modal={true} permet au Popover d'ouvrir son propre RemoveScroll / FocusScope
          même à l'intérieur d'un Radix Dialog (AuthModal), rendant la liste
          toujours scrollable à la molette comme au tactile. */}
      <Popover open={open} onOpenChange={handleOpenChange} modal>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t("auth.chooseCountry")}
            aria-expanded={open}
            aria-haspopup="listbox"
            className="m-1 flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-foreground transition hover:bg-muted active:scale-95"
          >
            <span className="text-lg sm:text-xl leading-none">{flagEmoji(value.country.iso)}</span>
            <span className="tabular-nums">{value.country.dial}</span>
            <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            searchInputRef.current?.focus({ preventScroll: true });
          }}
          className="z-[60] flex w-[min(320px,calc(100vw-2rem))] max-h-[min(320px,calc(var(--radix-popover-content-available-height,320px)-8px))] flex-col overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl"
        >
          {/* Barre de recherche fixe en haut — ne scrolle jamais hors champ */}
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightedIdx(0);
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={t("auth.searchCountry")}
              aria-label={t("auth.searchCountry")}
              className="h-full min-w-0 flex-1 bg-transparent text-base sm:text-sm text-popover-foreground placeholder:text-muted-foreground outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setHighlightedIdx(0);
                  searchInputRef.current?.focus({ preventScroll: true });
                }}
                aria-label={t("common.close")}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Liste scrollable native — flex-1 + min-h-0 garantissent le scroll même sur petits écrans */}
          <div
            ref={listRef}
            role="listbox"
            aria-label={t("auth.chooseCountry")}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-1.5 scrollbar-vibe"
          >
            {filteredRows.length === 0 ? (
              <div className="py-6 px-3 text-center text-sm text-muted-foreground">
                {t("auth.noCountry")}
              </div>
            ) : (
              filteredRows.map(({ c, name }, idx) => {
                const selected = c.iso === value.country.iso;
                const active = idx === highlightedIdx;
                return (
                  <button
                    key={c.iso}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectCountry(c)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors outline-none",
                      selected
                        ? "bg-muted font-medium text-foreground"
                        : active
                          ? "bg-muted/70 text-foreground"
                          : "text-popover-foreground hover:bg-muted/60",
                    )}
                  >
                    <span className="text-lg leading-none shrink-0">{flagEmoji(c.iso)}</span>
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="shrink-0 text-xs sm:text-sm tabular-nums text-muted-foreground">
                      {c.dial}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-foreground" aria-hidden />}
                  </button>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
      {/* Séparateur vertical subtil entre le chip pays et le numéro. */}
      <div aria-hidden="true" className="my-2.5 shrink-0 border-l border-border" />
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        value={value.local}
        onChange={(e) => onChange({ country: value.country, local: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) onEnter();
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-base text-foreground outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}
