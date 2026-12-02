"use client";

import { useState } from "react";
import { AlertCircle } from "lucide-react";
import type { Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { type Tone } from "@/lib/tone";
import { DocumentViewer, TYPE_LABEL, TYPE_TONE } from "@/components/document-viewer";
import { DocumentCard } from "@/components/cards";

const ALL_TYPES = Object.keys(TYPE_LABEL) as Document["type"][];

const TYPE_FILTER_ACTIVE: Record<Tone, string> = {
  primary: "bg-primary text-white border-primary",
  secondary: "bg-secondary text-white border-secondary",
  success: "bg-success text-white border-success",
  warning: "bg-warning text-white border-warning",
  danger: "bg-danger text-white border-danger",
};

const TYPE_FILTER_INACTIVE: Record<Tone, string> = {
  primary: "bg-white text-primary border-primary",
  secondary: "bg-white text-secondary border-secondary",
  success: "bg-white text-success border-success",
  warning: "bg-white text-warning border-warning",
  danger: "bg-white text-danger border-danger",
};

export default function DocumentsPage() {
  const { data, isLoading, error } = useMeQuery<Document[]>("documents");
  const [selected, setSelected] = useState<Document | null>(null);
  const [activeTypes, setActiveTypes] = useState<Set<Document["type"]>>(new Set(ALL_TYPES));

  function toggleType(type: Document["type"]) {
    setActiveTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }

  const visibleDocs = data?.filter((doc) => activeTypes.has(doc.type)) ?? [];

  return (
    <div>
      <PageHeader title="Documentos" />
      <div className="space-y-4">
        <Card className="p-4 border-l-4 border-l-warning flex gap-3">
          <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold">Atenção</p>
            <p className="text-xs text-text-secondary">
              As informações abaixo trazem os registros de documentos emitidos pelo sistema, com todas as
              informações registradas. Estes não substituem os documentos originais que foram entregues assinados
              pelo profissional que emitiu.
            </p>
          </div>
        </Card>

        {data && data.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {ALL_TYPES.map((type) => {
              const active = activeTypes.has(type);
              const tone = TYPE_TONE[type];
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active ? TYPE_FILTER_ACTIVE[tone] : TYPE_FILTER_INACTIVE[tone]
                  }`}
                >
                  {TYPE_LABEL[type]}
                </button>
              );
            })}
          </div>
        )}

        {isLoading && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
            {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
          </div>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        {!isLoading && data?.length === 0 && <p className="text-sm text-text-secondary">Nenhum documento encontrado.</p>}
        {!isLoading && data && data.length > 0 && visibleDocs.length === 0 && (
          <p className="text-sm text-text-secondary">Nenhum documento para os filtros selecionados.</p>
        )}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
          {visibleDocs.map((doc) => (
            <DocumentCard key={doc.id} doc={doc} onOpen={setSelected} />
          ))}
        </div>
      </div>
      {selected && <DocumentViewer doc={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
