"use client";

import { useState } from "react";
import type { Appointment, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentViewer } from "@/components/document-viewer";
import { AppointmentCard } from "@/components/cards";

type Tab = "futuros" | "passados";

export function AppointmentsPageClient() {
  const { data, isLoading, error } = useMeQuery<Appointment[]>("appointments");
  const [tab, setTab] = useState<Tab>("futuros");
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

  const now = Date.now();
  const futuros = data?.filter((a) => new Date(a.scheduledAt).getTime() > now) ?? [];
  const passados = data?.filter((a) => new Date(a.scheduledAt).getTime() <= now) ?? [];
  const items = tab === "futuros" ? futuros : passados;

  return (
    <div>
      <PageHeader title="Agendamentos" />
      <div>
        <div className="flex max-w-md rounded-full bg-black/5 p-1 mb-6">
          <button
            type="button"
            onClick={() => setTab("futuros")}
            className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
              tab === "futuros" ? "bg-surface shadow-sm text-primary" : "text-text-secondary"
            }`}
          >
            Futuros
          </button>
          <button
            type="button"
            onClick={() => setTab("passados")}
            className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
              tab === "passados" ? "bg-surface shadow-sm text-primary" : "text-text-secondary"
            }`}
          >
            Passados
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
          {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
          {error && <p className="text-sm text-danger">{error}</p>}
          {!isLoading && items.length === 0 && (
            <p className="text-sm text-text-secondary">
              {tab === "futuros" ? "Nenhum agendamento futuro no momento." : "Nenhum agendamento passado encontrado."}
            </p>
          )}
          {items.map((appointment) => (
            <AppointmentCard key={appointment.id} appointment={appointment} onOpenDoc={setOpenDoc} />
          ))}
        </div>
      </div>
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
