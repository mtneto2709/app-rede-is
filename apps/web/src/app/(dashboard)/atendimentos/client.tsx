"use client";

import { useState } from "react";
import type { Attendance, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentViewer } from "@/components/document-viewer";
import { AttendanceCard } from "@/components/cards";

export function AttendancesPageClient() {
  const { data, isLoading, error } = useMeQuery<Attendance[]>("attendances");
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

  return (
    <div>
      <PageHeader title="Atendimentos" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
        {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        {error && <p className="text-sm text-danger">{error}</p>}
        {!isLoading && data?.length === 0 && <p className="text-sm text-text-secondary">Nenhum atendimento encontrado.</p>}
        {data?.map((attendance) => (
          <AttendanceCard key={attendance.id} attendance={attendance} onOpenDoc={setOpenDoc} />
        ))}
      </div>
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
