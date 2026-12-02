"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

/**
 * Título da página interna, logo abaixo do menu (a moldura com topo, banner
 * e menu é do DashboardShell). Mostra o caminho "Início › página" para
 * voltar ao início e, opcionalmente, ações à direita.
 */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }): ReactElement {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <nav className="flex items-center gap-1 text-xs text-text-secondary" aria-label="Caminho">
          <Link href="/" className="hover:text-primary">
            Início
          </Link>
          <ChevronRight className="h-3 w-3" />
          <span className="text-text-primary">{title}</span>
        </nav>
        <h1 className="mt-1 text-2xl font-semibold text-text-primary">{title}</h1>
      </div>
      {actions}
    </header>
  );
}
