"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Calendar,
  Video,
  UserCheck,
  BriefcaseMedical,
  CreditCard,
  MapPin,
  Heart,
  MoreHorizontal,
  Phone,
  Share2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { PatientProfileSummary } from "@rede-is/shared-types";
import type { TenantTheme } from "@rede-is/theme-tokens";
import { useAuth } from "@/lib/auth-context";
import { useMeQuery } from "@/lib/use-me-query";
import { TONE_BG, TONE_TEXT, toneAt } from "@/lib/tone";

/**
 * Moldura do portal no navegador: barra de topo (cliente + paciente), banner
 * na largura da página (só no início), menu com os serviços e, abaixo, a
 * página atual.
 * A largura acompanha a tela até o limite padrão de página (max-w-7xl).
 */

type Banner = TenantTheme["banners"][number];
type Feature = keyof TenantTheme["features"];

/** Largura padrão das páginas — usada na barra de topo, no banner, no menu e no conteúdo. */
export const PAGE_CONTAINER = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";

export const MENU = [
  { name: "Agendamentos", icon: Calendar, href: "/agendamentos", feature: "agendamentos" },
  { name: "Teleconsulta", icon: Video, href: "/teleconsulta", feature: "teleconsulta" },
  { name: "Atendimentos", icon: UserCheck, href: "/atendimentos", feature: "atendimentos" },
  { name: "Vacinação", icon: BriefcaseMedical, href: "/vacinacao", feature: "vacinacao" },
  { name: "Meus Cartões", icon: CreditCard, href: "/cartoes", feature: "cartoes" },
  { name: "Unidades", icon: MapPin, href: "/unidades", feature: "unidades" },
  { name: "Minha Saúde", icon: Heart, href: "/minha-saude", feature: "minhaSaude" },
  { name: "Mais Serviços", icon: MoreHorizontal, href: "/mais-servicos", feature: "maisServicos" },
] as const satisfies { name: string; icon: typeof Calendar; href: string; feature: Feature }[];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

/** Nome curto para a barra: primeiro e último nome. */
function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

function TopBar({ appName, displayName, logoUrl }: { appName: string; displayName: string; logoUrl: string }) {
  const { data: profile } = useMeQuery<PatientProfileSummary>("profile");
  const iconButton =
    "flex items-center gap-2 rounded-full px-3 py-2 text-sm text-text-secondary hover:bg-black/5 hover:text-text-primary transition-colors";
  return (
    <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-black/5">
      <div className={`${PAGE_CONTAINER} h-16 flex items-center justify-between gap-4`}>
        <Link href="/" className="flex items-center gap-3 min-w-0" aria-label={`${appName} — início`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoUrl} alt={appName} className="h-8 w-auto max-w-[160px] object-contain" />
          <span className="hidden sm:block h-6 w-px bg-black/10" />
          <span className="hidden sm:block text-sm font-semibold text-text-primary truncate">{displayName}</span>
        </Link>

        <nav className="flex items-center gap-1">
          <Link href="/contato" className={iconButton} title="Contato">
            <Phone className="h-4 w-4" />
            <span className="hidden lg:inline">Contato</span>
          </Link>
          <Link href="/social" className={iconButton} title="Redes sociais">
            <Share2 className="h-4 w-4" />
            <span className="hidden lg:inline">Redes sociais</span>
          </Link>
          <Link
            href="/perfil"
            className="ml-2 flex items-center gap-3 rounded-full pl-1 pr-3 py-1 hover:bg-black/5 transition-colors"
            title="Meu perfil"
          >
            <span className="h-9 w-9 rounded-full bg-primary/10 text-primary text-sm font-bold flex items-center justify-center">
              {profile?.name ? initials(profile.name) : "?"}
            </span>
            <span className="hidden md:flex flex-col leading-tight text-left">
              <span className="text-sm font-semibold text-text-primary">{profile?.name ? shortName(profile.name) : "Meu perfil"}</span>
              <span className="text-xs text-text-secondary">Meu perfil</span>
            </span>
          </Link>
        </nav>
      </div>
    </header>
  );
}

/**
 * Carrossel de banners do cliente (`theme.banners`), ordenado por `order`,
 * com troca automática (`theme.bannerIntervalSeconds`), setas e indicadores.
 * Ocupa a largura da página, mantendo a proporção da arte (25:12).
 */
function BannerCarousel({ banners, intervalSeconds }: { banners: Banner[]; intervalSeconds: number }) {
  const sorted = useMemo(() => [...banners].sort((a, b) => a.order - b.order), [banners]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const goTo = (i: number) => {
    const el = scrollerRef.current;
    if (!el || sorted.length === 0) return;
    const next = (i + sorted.length) % sorted.length;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  };

  useEffect(() => {
    if (sorted.length <= 1) return;
    const id = setInterval(() => {
      const el = scrollerRef.current;
      if (!el) return;
      goTo(Math.round(el.scrollLeft / el.clientWidth) + 1);
    }, intervalSeconds * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted.length, intervalSeconds]);

  if (sorted.length === 0) return null;

  return (
    <section className={`${PAGE_CONTAINER} pt-6`}>
      <div className="relative group">
        <div
          ref={scrollerRef}
          onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
          className="no-scrollbar flex overflow-x-auto snap-x snap-mandatory rounded-3xl shadow-sm"
        >
          {sorted.map((banner, i) => (
            <div key={i} className="snap-center shrink-0 w-full bg-surface">
              {banner.imageUrl ? (
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={banner.imageUrl} alt={banner.title} className="w-full aspect-[25/12] object-cover" />
                  {(banner.title || banner.description) && (
                    <div className="absolute inset-x-0 bottom-0 p-6">
                      <p className="font-semibold text-lg text-white">{banner.title}</p>
                      <p className="text-sm text-white/85 mt-1">{banner.description}</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8">
                  <p className="font-semibold text-lg">{banner.title}</p>
                  <p className="text-sm text-text-secondary mt-1">{banner.description}</p>
                </div>
              )}
            </div>
          ))}
        </div>

        {sorted.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => goTo(index - 1)}
              aria-label="Banner anterior"
              className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 h-10 w-10 items-center justify-center rounded-full bg-white/80 text-text-primary shadow opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => goTo(index + 1)}
              aria-label="Próximo banner"
              className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 h-10 w-10 items-center justify-center rounded-full bg-white/80 text-text-primary shadow opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <div className="absolute bottom-3 inset-x-0 flex justify-center gap-2">
              {sorted.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => goTo(i)}
                  aria-label={`Ir para o banner ${i + 1}`}
                  className={`h-2 rounded-full transition-all ${i === index ? "w-6 bg-white" : "w-2 bg-white/60"}`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** Menu com os serviços do cliente, numa linha só (rola na horizontal em telas estreitas). */
function ServiceMenu({ features }: { features: TenantTheme["features"] }) {
  const pathname = usePathname();
  const items = MENU.filter((item) => features[item.feature]);
  return (
    <nav className={`${PAGE_CONTAINER} pt-6`} aria-label="Serviços">
      <div className="no-scrollbar flex gap-3 overflow-x-auto rounded-2xl bg-surface p-3 shadow-sm">
        {items.map((item, i) => {
          const tone = toneAt(i);
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-[96px] flex-1 flex-col items-center gap-2 rounded-xl px-2 py-3 transition-colors ${
                active ? "bg-primary/10 ring-1 ring-primary/30" : "hover:bg-black/5"
              }`}
            >
              <span className={`h-11 w-11 rounded-2xl flex items-center justify-center ${TONE_BG[tone]}`}>
                <item.icon className={`h-5 w-5 ${TONE_TEXT[tone]}`} />
              </span>
              <span className={`text-xs text-center leading-tight ${active ? "font-semibold text-primary" : "text-text-secondary"}`}>
                {item.name}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function DashboardShell({
  appName,
  displayName,
  logoUrl,
  banners,
  bannerIntervalSeconds,
  features,
  children,
}: {
  appName: string;
  displayName: string;
  logoUrl: string;
  banners: Banner[];
  bannerIntervalSeconds: number;
  features: TenantTheme["features"];
  children: ReactNode;
}) {
  const { accessToken, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // Banner só na página inicial: proporcional na largura da página ele é
  // alto e, nas páginas internas, empurraria o conteúdo para baixo da dobra.
  const showBanner = pathname === "/";

  useEffect(() => {
    if (!isLoading && !accessToken) router.replace("/login");
  }, [isLoading, accessToken, router]);

  if (isLoading || !accessToken) {
    return <main className="min-h-screen flex items-center justify-center text-text-secondary">Carregando...</main>;
  }

  return (
    <div className="min-h-screen bg-app">
      <TopBar appName={appName} displayName={displayName} logoUrl={logoUrl} />
      {showBanner && <BannerCarousel banners={banners} intervalSeconds={bannerIntervalSeconds} />}
      <ServiceMenu features={features} />
      <main className={`${PAGE_CONTAINER} py-8`}>{children}</main>
    </div>
  );
}
