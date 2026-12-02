"use client";

import { Stethoscope, Pill, Calendar, Syringe, FileText, Bell, Eye, Printer, Share2, type LucideIcon } from "lucide-react";
import type { Alert, Appointment, Attendance, AttendanceCategory, Document } from "@rede-is/shared-types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CareCardHeader, DocumentButtons, ProfessionalsList } from "@/components/care-card-parts";
import { TYPE_ICON as DOC_TYPE_ICON, TYPE_LABEL as DOC_TYPE_LABEL, TYPE_TONE as DOC_TYPE_TONE } from "@/components/document-viewer";
import { printDocument, shareDocument } from "@/lib/document-text";
import { TONE_BG, TONE_BORDER, TONE_TEXT, type Tone } from "@/lib/tone";

/**
 * Cards de Atendimentos, Agendamentos, Alertas e Documentos — usados nas
 * páginas e nas prévias da página inicial (mesmo visual nos dois lugares).
 */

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

export function AttendanceCard({ attendance, onOpenDoc }: { attendance: Attendance; onOpenDoc: (doc: Document) => void }) {
  const tone = CATEGORY_TONE[attendance.category];
  const sources = attendance.sources?.length ? attendance.sources : [attendance.sourceSystem];
  return (
    <Card className={`p-4 space-y-3 border-l-4 ${TONE_BORDER[tone]}`}>
      <CareCardHeader
        tone={tone}
        unitKind={attendance.healthUnitKind}
        unitName={attendance.healthUnitName}
        typeLabel={attendance.typeLabel ?? "Atendimento"}
        date={attendance.occurredAt}
        sources={sources}
      />
      <ProfessionalsList professionals={attendance.professionals ?? []} tone={tone} />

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

      <DocumentButtons documents={attendance.documents ?? []} onOpen={onOpenDoc} />
    </Card>
  );
}

export const APPOINTMENT_STATUS_LABEL: Record<Appointment["status"], string> = {
  scheduled: "Agendado",
  completed: "Compareceu",
  cancelled: "Cancelado",
  missed: "Faltou",
};

/** Borda e selo da situação: verde = compareceu, vermelho = faltou. */
const APPOINTMENT_STATUS_TONE: Record<Appointment["status"], Tone> = {
  scheduled: "primary",
  completed: "success",
  cancelled: "warning",
  missed: "danger",
};

export function AppointmentCard({ appointment, onOpenDoc }: { appointment: Appointment; onOpenDoc: (doc: Document) => void }) {
  const tone = APPOINTMENT_STATUS_TONE[appointment.status];
  return (
    <Card className={`p-4 space-y-3 border-l-4 ${TONE_BORDER[tone]}`}>
      <CareCardHeader
        tone={tone}
        unitKind={appointment.healthUnitKind}
        unitName={appointment.healthUnitName}
        typeLabel={appointment.typeLabel}
        date={appointment.scheduledAt}
        sources={appointment.sources?.length ? appointment.sources : [appointment.sourceSystem]}
        extra={
          <span className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE_BG[tone]} ${TONE_TEXT[tone]}`}>
            {APPOINTMENT_STATUS_LABEL[appointment.status]}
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
      <DocumentButtons documents={appointment.documents ?? []} onOpen={onOpenDoc} />
    </Card>
  );
}

const ALERT_PRIORITY_TONE: Record<Alert["priority"], "success" | "warning" | "danger"> = {
  low: "success",
  medium: "warning",
  high: "danger",
};

const ALERT_PRIORITY_LABEL: Record<Alert["priority"], string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
};

const ALERT_TYPE_ICON: Record<Alert["type"], LucideIcon> = {
  medication: Pill,
  appointment: Calendar,
  vaccine: Syringe,
  exam: FileText,
  other: Bell,
};

export function AlertCard({ alert }: { alert: Alert }) {
  const tone = ALERT_PRIORITY_TONE[alert.priority];
  const Icon = ALERT_TYPE_ICON[alert.type];
  return (
    <Card className={`p-4 border-l-4 ${TONE_BORDER[tone]} flex gap-3`}>
      <div className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${TONE_BG[tone]}`}>
        <Icon className={`h-4 w-4 ${TONE_TEXT[tone]}`} />
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex justify-between items-start gap-2">
          <p className="font-medium text-sm">{alert.title}</p>
          <Badge tone={tone}>{ALERT_PRIORITY_LABEL[alert.priority]}</Badge>
        </div>
        <p className="text-xs text-text-secondary whitespace-pre-line">{alert.message}</p>
      </div>
    </Card>
  );
}

export function DocumentCard({ doc, onOpen }: { doc: Document; onOpen: (doc: Document) => void }) {
  const tone = DOC_TYPE_TONE[doc.type];
  const Icon = DOC_TYPE_ICON[doc.type];
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${TONE_BG[tone]}`}>
          <Icon className={`h-4 w-4 ${TONE_TEXT[tone]}`} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm">{doc.title}</p>
          <p className="text-xs text-text-secondary">
            {DOC_TYPE_LABEL[doc.type]} · {new Date(doc.issuedAt).toLocaleDateString("pt-BR")}
          </p>
          {doc.professionalName && <p className="text-xs text-text-secondary mt-0.5">{doc.professionalName}</p>}
          {doc.content?.healthUnitName && <p className="text-xs text-text-secondary">{doc.content.healthUnitName}</p>}
          {doc.type === "exam" && (
            <p className="text-xs text-text-secondary mt-0.5">
              {doc.content?.resultProfessionalName
                ? `Avaliação: ${doc.content.resultProfessionalName} · ${
                    doc.content.resultAt ? new Date(doc.content.resultAt).toLocaleDateString("pt-BR") : ""
                  }`
                : "Aguardando avaliação"}
            </p>
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={() => onOpen(doc)}
          className="flex items-center justify-center gap-1 rounded-full border border-primary/30 text-primary text-xs font-semibold py-2"
        >
          <Eye className="h-3.5 w-3.5" /> Abrir
        </button>
        <button
          onClick={() => printDocument(doc)}
          className="flex items-center justify-center gap-1 rounded-full border border-black/10 text-text-secondary text-xs font-semibold py-2"
        >
          <Printer className="h-3.5 w-3.5" /> Imprimir
        </button>
        <button
          onClick={() => shareDocument(doc)}
          className="flex items-center justify-center gap-1 rounded-full border border-black/10 text-text-secondary text-xs font-semibold py-2"
        >
          <Share2 className="h-3.5 w-3.5" /> Compartilhar
        </button>
      </div>
    </Card>
  );
}
