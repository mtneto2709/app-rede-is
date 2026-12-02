import type { ReactNode } from "react";
import { getCurrentTenantTheme } from "@/lib/theme";
import { DashboardShell } from "@/components/dashboard-shell";

/**
 * Moldura de todas as páginas logadas: lê o tema do cliente no servidor e
 * monta barra de topo, banner e menu (DashboardShell), com a página atual
 * abaixo do menu.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const theme = await getCurrentTenantTheme();
  return (
    <DashboardShell
      appName={theme.branding.appName}
      displayName={theme.displayName}
      logoUrl={theme.branding.logoLightUrl}
      banners={theme.banners}
      bannerIntervalSeconds={theme.bannerIntervalSeconds}
      features={theme.features}
    >
      {children}
    </DashboardShell>
  );
}
