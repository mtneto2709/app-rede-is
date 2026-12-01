"use client";

import { useState } from "react";
import {
  Stethoscope,
  Calendar,
  HousePlus,
  Hospital,
  Ambulance,
  Brain,
  Smile,
  FlaskConical,
  Pill,
  MapPin,
  type LucideIcon,
} from "lucide-react";
import type { Attendance, AttendanceCategory, Document, HealthUnitKind } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SourceBadge } from "@/components/source-badge";
import { DocumentViewer, TYPE_ICON, TYPE_LABEL } from "@/components/document-viewer";
import { TONE_BG, TONE_TEXT, TONE_BORDER, type Tone } from "@/lib/tone";

/** Cor da borda por categoria de atendimento — mesma classificação usada no backend (ver AttendanceCategory). */
const CATEGORY_TONE: Record<AttendanceCategory, Tone> = {
  consultation: "primary",
  procedure: "warning",
  homeVisit: "success",
  prenatal: "secondary",
  vaccination: "success",
  dental: "secondary",
  childCare: "secondary",
  exam: "secondary",
  dressing: "danger",
  group: "warning",
  other: "primary",
};

/** Ícone por tipo de unidade (ver HealthUnitKind). */
const UNIT_ICON: Record<HealthUnitKind, LucideIcon> = {
  primaryCare: HousePlus,
  hospital: Hospital,
  emergency: Ambulance,
  caps: Brain,
  specialty: Stethoscope,
  dental: Smile,
  laboratory: FlaskConical,
  pharmacy: Pill,
  other: MapPin,
};

const formatTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--";

export function AttendancesPageClient() {
  const { data, isLoading, error } = useMeQuery<Attendance[]>("attendances");
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

  return (
    <div>
      <PageHeader title="Atendimentos" />
      <div className="px-6 space-y-3">
        {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        {error && <p className="text-sm text-danger">{error}</p>}
        {!isLoading && data?.length === 0 && (
          <p className="text-sm text-text-secondary">Nenhum atendimento encontrado.</p>
        )}
        {data?.map((attendance) => {
          const tone = CATEGORY_TONE[attendance.category];
          const UnitIcon = UNIT_ICON[attendance.healthUnitKind ?? "other"];
          const professionals = attendance.professionals ?? [];
          const documents = attendance.documents ?? [];
          const sources = attendance.sources?.length ? attendance.sources : [attendance.sourceSystem];

          return (
            <Card key={attendance.id} className={`p-4 space-y-3 border-l-4 ${TONE_BORDER[tone]}`}>
              {/* Unidade (ícone pelo tipo), tipo de atendimento e data; logos das bases no canto. */}
              <div className="flex items-start gap-3">
                <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${TONE_BG[tone]}`}>
                  <UnitIcon className={`h-5 w-5 ${TONE_TEXT[tone]}`} />
                </div>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <p className="font-semibold text-sm">{attendance.healthUnitName ?? "Unidade não informada"}</p>
                  <p className="text-xs text-text-secondary">{attendance.typeLabel ?? "Atendimento"}</p>
                  <p className="text-xs text-text-secondary flex items-center gap-1">
                    <Calendar className="h-3 w-3 shrink-0" /> {new Date(attendance.occurredAt).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {sources.map((source) => (
                    <SourceBadge key={source} source={source} />
                  ))}
                </div>
              </div>

              {/* Profissionais por horário: hora, nome e CBO. */}
              {professionals.length > 0 && (
                <ul className="border-t border-black/5 pt-2 space-y-1.5">
                  {professionals.map((professional, index) => (
                    <li key={`${professional.name}-${professional.startedAt}-${index}`} className="flex gap-2 text-xs">
                      <span className={`w-10 shrink-0 font-semibold ${TONE_TEXT[tone]}`}>{formatTime(professional.startedAt)}</span>
                      <span className="min-w-0">
                        <span className="font-medium block">{professional.name ?? "Profissional não identificado"}</span>
                        {professional.cbo && <span className="text-text-secondary block">{professional.cbo}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {(attendance.ciap2 || attendance.diagnosis) && (
                <div className="bg-secondary/5 rounded-xl p-3 flex gap-2">
                  <Stethoscope className="h-4 w-4 text-secondary shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    {attendance.ciap2 && (
                      <p>
                        <span className="font-semibold">CIAP2: </span>
                        {attendance.ciap2}
                      </p>
                    )}
                    {attendance.diagnosis && (
                      <p>
                        <span className="font-semibold">CID10: </span>
                        {attendance.diagnosis}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Documentos emitidos no atendimento. */}
              {documents.length > 0 && (
                <div className="border-t border-black/5 pt-2 flex flex-wrap gap-2">
                  {documents.map((doc) => {
                    const DocIcon = TYPE_ICON[doc.type];
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => setOpenDoc(doc)}
                        className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary"
                      >
                        <DocIcon className="h-3.5 w-3.5" /> {TYPE_LABEL[doc.type]}
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
