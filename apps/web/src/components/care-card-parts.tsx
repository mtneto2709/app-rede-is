"use client";

import { Stethoscope, Calendar, HousePlus, Hospital, Ambulance, Brain, Smile, FlaskConical, Pill, MapPin, type LucideIcon } from "lucide-react";
import type { AttendanceProfessional, Document, HealthUnitKind, SourceSystem } from "@rede-is/shared-types";
import { SourceBadge } from "@/components/source-badge";
import { TYPE_ICON, TYPE_LABEL } from "@/components/document-viewer";
import { TONE_BG, TONE_TEXT, type Tone } from "@/lib/tone";

/**
 * Partes comuns dos cards de Atendimentos e Agendamentos: cabeçalho com a
 * unidade (ícone pelo tipo), tipo de atendimento, data e logos das bases;
 * lista de profissionais por horário; e botões dos documentos.
 */

/** Ícone por tipo de unidade (ver HealthUnitKind). */
export const UNIT_ICON: Record<HealthUnitKind, LucideIcon> = {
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

/** Nome por tipo de unidade (ver HealthUnitKind). */
export const UNIT_KIND_LABEL: Record<HealthUnitKind, string> = {
  primaryCare: "Atenção primária",
  hospital: "Hospital",
  emergency: "Urgência e emergência",
  caps: "CAPS",
  specialty: "Especialidades",
  dental: "Odontologia",
  laboratory: "Laboratório",
  pharmacy: "Farmácia",
  other: "Unidade de saúde",
};

const formatTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--";

export function CareCardHeader({
  tone,
  unitKind,
  unitName,
  typeLabel,
  date,
  sources,
  extra,
}: {
  tone: Tone;
  unitKind: HealthUnitKind | undefined;
  unitName: string | null;
  typeLabel: string | null;
  date: string;
  sources: SourceSystem[];
  /** Linha opcional abaixo da data (ex.: situação do agendamento). */
  extra?: React.ReactNode;
}) {
  const UnitIcon = UNIT_ICON[unitKind ?? "other"];
  return (
    <div className="flex items-start gap-3">
      <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${TONE_BG[tone]}`}>
        <UnitIcon className={`h-5 w-5 ${TONE_TEXT[tone]}`} />
      </div>
      <div className="flex-1 min-w-0 space-y-0.5">
        <p className="font-semibold text-sm">{unitName ?? "Unidade não informada"}</p>
        {typeLabel && <p className="text-xs text-text-secondary">{typeLabel}</p>}
        <p className="text-xs text-text-secondary flex items-center gap-1">
          <Calendar className="h-3 w-3 shrink-0" /> {new Date(date).toLocaleDateString("pt-BR")}
        </p>
        {extra}
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        {sources.map((source) => (
          <SourceBadge key={source} source={source} />
        ))}
      </div>
    </div>
  );
}

export function ProfessionalsList({ professionals, tone }: { professionals: AttendanceProfessional[]; tone: Tone }) {
  if (professionals.length === 0) return null;
  return (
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
  );
}

export function DocumentButtons({ documents, onOpen }: { documents: Document[]; onOpen: (doc: Document) => void }) {
  if (documents.length === 0) return null;
  return (
    <div className="border-t border-black/5 pt-2 flex flex-wrap gap-2">
      {documents.map((doc) => {
        const DocIcon = TYPE_ICON[doc.type];
        return (
          <button
            key={doc.id}
            type="button"
            onClick={() => onOpen(doc)}
            className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary"
          >
            <DocIcon className="h-3.5 w-3.5" /> {TYPE_LABEL[doc.type]}
          </button>
        );
      })}
    </div>
  );
}
