"use client";

import { useState } from "react";
import type { Appointment, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentViewer } from "@/components/document-viewer";
import { CareCardHeader, DocumentButtons, ProfessionalsList } from "@/components/care-card-parts";
import { TONE_BG, TONE_BORDER, TONE_TEXT, type Tone } from "@/lib/tone";

const STATUS_LABEL: Record<Appointment["status"], string> = {
  scheduled: "Agendado",
  completed: "Compareceu",
  cancelled: "Cancelado",
  missed: "Faltou",
};

/** Borda e selo da situação: verde = compareceu, vermelho = faltou. */
const STATUS_TONE: Record<Appointment["status"], Tone> = {
  scheduled: "primary",
  completed: "success",
  cancelled: "warning",
  missed: "danger",
};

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
      <div className="px-6">
        <div className="flex rounded-full bg-black/5 p-1 mb-4">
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

        <div className="space-y-3">
          {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
          {error && <p className="text-sm text-danger">{error}</p>}
          {!isLoading && items.length === 0 && (
            <p className="text-sm text-text-secondary">
              {tab === "futuros" ? "Nenhum agendamento futuro no momento." : "Nenhum agendamento passado encontrado."}
            </p>
          )}
          {items.map((appointment) => {
            const tone = STATUS_TONE[appointment.status];
            return (
              <Card key={appointment.id} className={`p-4 space-y-3 border-l-4 ${TONE_BORDER[tone]}`}>
                <CareCardHeader
                  tone={tone}
                  unitKind={appointment.healthUnitKind}
                  unitName={appointment.healthUnitName}
                  typeLabel={appointment.typeLabel}
                  date={appointment.scheduledAt}
                  sources={appointment.sources?.length ? appointment.sources : [appointment.sourceSystem]}
                  extra={
                    <span className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE_BG[tone]} ${TONE_TEXT[tone]}`}>
                      {STATUS_LABEL[appointment.status]}
                    </span>
                  }
                />
                <ProfessionalsList
                  professionals={
                    appointment.professionals?.length
                      ? appointment.professionals
                      : [{ startedAt: appointment.scheduledAt, name: appointment.professionalName, cbo: appointment.specialty }]
                  }
                  tone={tone}
                />
                <DocumentButtons documents={appointment.documents ?? []} onOpen={setOpenDoc} />
              </Card>
            );
          })}
        </div>
      </div>
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
