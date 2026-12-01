"use client";

import { useState } from "react";
import { Stethoscope } from "lucide-react";
import type { Attendance, AttendanceCategory, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentViewer } from "@/components/document-viewer";
import { CareCardHeader, DocumentButtons, ProfessionalsList } from "@/components/care-card-parts";
import { TONE_BORDER, type Tone } from "@/lib/tone";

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
          const professionals = attendance.professionals ?? [];
          const documents = attendance.documents ?? [];
          const sources = attendance.sources?.length ? attendance.sources : [attendance.sourceSystem];

          return (
            <Card key={attendance.id} className={`p-4 space-y-3 border-l-4 ${TONE_BORDER[tone]}`}>
              <CareCardHeader
                tone={tone}
                unitKind={attendance.healthUnitKind}
                unitName={attendance.healthUnitName}
                typeLabel={attendance.typeLabel ?? "Atendimento"}
                date={attendance.occurredAt}
                sources={sources}
              />
              <ProfessionalsList professionals={professionals} tone={tone} />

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

              <DocumentButtons documents={documents} onOpen={setOpenDoc} />
            </Card>
          );
        })}
      </div>
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
