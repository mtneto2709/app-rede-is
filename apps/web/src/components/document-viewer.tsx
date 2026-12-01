"use client";

import { Pill, FlaskConical, Award, Send, Printer, Share2, X, type LucideIcon } from "lucide-react";
import type { Document } from "@rede-is/shared-types";
import { Card } from "@/components/ui/card";
import { type Tone } from "@/lib/tone";
import { printDocument, shareDocument } from "@/lib/document-text";

/** Visualizador de documento (receita, atestado, encaminhamento, exames), usado em Documentos e nos cards de Atendimentos. */
export const TYPE_LABEL: Record<Document["type"], string> = {
  prescription: "Receita",
  exam: "Exame",
  certificate: "Atestado",
  referral: "Encaminhamento",
  report: "Relatório",
};

export const TYPE_ICON: Record<Document["type"], LucideIcon> = {
  prescription: Pill,
  exam: FlaskConical,
  certificate: Award,
  referral: Send,
  report: FlaskConical,
};

export const TYPE_TONE: Record<Document["type"], Tone> = {
  prescription: "success",
  exam: "secondary",
  certificate: "warning",
  referral: "primary",
  report: "primary",
};

export function DocumentViewer({ doc, onClose }: { doc: Document; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        className="bg-surface rounded-t-3xl sm:rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <h2 className="text-base font-bold pr-4">{doc.title}</h2>
          <button onClick={onClose} className="text-text-secondary shrink-0">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="text-xs text-text-secondary space-y-1">
          <p>Data: {new Date(doc.issuedAt).toLocaleDateString("pt-BR")}</p>
          {doc.content?.healthUnitName && <p>Unidade: {doc.content.healthUnitName}</p>}
          {doc.professionalName && (
            <p>
              Profissional: {doc.professionalName}
              {doc.content?.professionalRole ? ` — ${doc.content.professionalRole}` : ""}
            </p>
          )}
          {doc.content?.cid10 && <p>CID10: {doc.content.cid10}</p>}
          {doc.content?.daysOff != null && <p>Dias de afastamento: {doc.content.daysOff}</p>}
          {doc.content?.resultProfessionalName && (
            <p>
              Avaliação: {doc.content.resultProfessionalName}
              {doc.content.resultAt ? ` — ${new Date(doc.content.resultAt).toLocaleDateString("pt-BR")}` : ""}
            </p>
          )}
        </div>

        {doc.content?.medications && doc.content.medications.length > 0 ? (
          <div className="space-y-2">
            {doc.content.medications.map((med) => (
              <Card key={med.id} className="p-3 space-y-1 border-l-4 border-l-success">
                <p className="text-sm font-semibold">
                  {med.name}
                  {med.strength && <span style={{ color: "#333333" }}> {med.strength}</span>}
                </p>
                {med.dose && <p className="text-xs text-text-secondary italic">{med.dose}</p>}
                {(med.quantity || med.continuousUse) && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-text-secondary">{med.quantity}</p>
                    {med.continuousUse && (
                      <span className="shrink-0 rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-bold text-success">
                        Uso Contínuo
                      </span>
                    )}
                  </div>
                )}
                {med.duration && <p className="text-xs text-text-secondary">{med.duration}</p>}
                {med.interrupted && <p className="text-xs text-danger">{med.interrupted}</p>}
                {med.reason && <p className="text-xs text-text-secondary">{med.reason}</p>}
              </Card>
            ))}
          </div>
        ) : doc.content?.exams && doc.content.exams.length > 0 ? (
          <div className="space-y-2">
            {doc.content.exams.map((exam) => (
              <Card key={exam.id} className="p-3 space-y-1 border-l-4 border-l-secondary">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">{exam.name}</p>
                  {exam.conferred != null && (
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                        exam.conferred ? "bg-success/10 text-success" : "bg-warning/10 text-warning"
                      }`}
                    >
                      {exam.conferred ? "Avaliado" : "Solicitado"}
                    </span>
                  )}
                </div>
                {exam.requestedAt && (
                  <p className="text-xs text-text-secondary">
                    Solicitado em {new Date(exam.requestedAt).toLocaleDateString("pt-BR")}
                  </p>
                )}
                {exam.performedAt && (
                  <p className="text-xs text-text-secondary">
                    Realizado em {new Date(exam.performedAt).toLocaleDateString("pt-BR")}
                  </p>
                )}
                {exam.resultAt && (
                  <p className="text-xs text-text-secondary">
                    Resultado em {new Date(exam.resultAt).toLocaleDateString("pt-BR")}
                  </p>
                )}
                {exam.result && <p className="text-sm whitespace-pre-wrap bg-app rounded-xl p-2 mt-1">{exam.result}</p>}
                {exam.observation && <p className="text-xs text-text-secondary">{exam.observation}</p>}
              </Card>
            ))}
          </div>
        ) : (
          doc.content?.text && <p className="text-sm whitespace-pre-wrap bg-app rounded-xl p-3">{doc.content.text}</p>
        )}

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            onClick={() => printDocument(doc)}
            className="flex items-center justify-center gap-2 rounded-full border border-black/10 py-2.5 text-sm font-semibold"
          >
            <Printer className="h-4 w-4" /> Imprimir
          </button>
          <button
            onClick={() => shareDocument(doc)}
            className="flex items-center justify-center gap-2 rounded-full border border-black/10 py-2.5 text-sm font-semibold"
          >
            <Share2 className="h-4 w-4" /> Compartilhar
          </button>
        </div>
      </div>
    </div>
  );
}
