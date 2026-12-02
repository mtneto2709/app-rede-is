"use client";

import { MapPin, Phone, ClipboardList, Stethoscope, type LucideIcon } from "lucide-react";
import type { HealthUnit } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SourceBadge } from "@/components/source-badge";
import { UNIT_ICON, UNIT_KIND_LABEL } from "@/components/care-card-parts";

/** A fila do dia é recarregada sozinha neste intervalo enquanto a página está aberta. */
const QUEUE_REFRESH_MS = 60_000;

/** Link universal do Google Maps — abre o app instalado no celular ou o site no navegador. */
function mapsUrl(unit: HealthUnit): string {
  const query =
    unit.latitude != null && unit.longitude != null
      ? `${unit.latitude},${unit.longitude}`
      : [unit.name, unit.address].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function HealthUnitsPageClient() {
  const { data, isLoading, error } = useMeQuery<HealthUnit[]>("health-units", { refreshMs: QUEUE_REFRESH_MS });

  return (
    <div>
      <PageHeader title="Unidades de Saúde" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
        {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        {error && <p className="text-sm text-danger">{error}</p>}
        {!isLoading && data?.length === 0 && <p className="text-sm text-text-secondary">Nenhuma unidade encontrada.</p>}
        {data?.map((unit) => {
          const kind = unit.kind ?? "other";
          const UnitIcon = UNIT_ICON[kind];
          const sources = unit.sources?.length ? unit.sources : [unit.sourceSystem];
          return (
            <Card key={unit.id} className="p-4 space-y-3 border-l-4 border-l-primary">
              {/* Ícone pelo tipo, nome, tipo e endereço; logos das bases no canto. */}
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-full flex items-center justify-center shrink-0 bg-primary/10">
                  <UnitIcon className="h-5 w-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0 space-y-0.5">
                  <p className="font-semibold text-sm">{unit.name}</p>
                  <p className="text-xs text-text-secondary">{UNIT_KIND_LABEL[kind]}</p>
                  {unit.address && (
                    <p className="text-xs text-text-secondary flex items-center gap-1">
                      <MapPin className="h-3 w-3 shrink-0" /> {unit.address}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {sources.map((source) => (
                    <SourceBadge key={source} source={source} />
                  ))}
                </div>
              </div>

              {/* Fila de hoje (e-SUS PEC): acolhimento e consulta. */}
              {unit.queue && (
                <div className="border-t border-black/5 pt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <QueueTile
                      icon={ClipboardList}
                      value={unit.queue.awaitingTriage}
                      label="Aguardando acolhimento"
                      hint="ainda não classificados"
                      className="bg-warning/5 text-warning"
                    />
                    <QueueTile
                      icon={Stethoscope}
                      value={unit.queue.awaitingConsultation}
                      label="Aguardando consulta"
                      hint="médico ou enfermeiro"
                      className="bg-primary/5 text-primary"
                    />
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    Fila de hoje · atualizado às{" "}
                    {new Date(unit.queue.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              )}

              <div className="border-t border-black/5 pt-2 flex flex-wrap gap-4">
                <a
                  href={mapsUrl(unit)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                >
                  <MapPin className="h-3 w-3" /> Abrir no mapa
                </a>
                {unit.phone && (
                  <a
                    href={`tel:${unit.phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                  >
                    <Phone className="h-3 w-3" /> {unit.phone}
                  </a>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function QueueTile({
  icon: Icon,
  value,
  label,
  hint,
  className,
}: {
  icon: LucideIcon;
  value: number;
  label: string;
  hint: string;
  className: string;
}) {
  return (
    <div aria-label={`${label}: ${value}`} className={`rounded-xl p-2.5 space-y-0.5 ${className}`}>
      <div className="flex items-center justify-between">
        <Icon className="h-4 w-4" />
        <span className="text-2xl font-extrabold">{value}</span>
      </div>
      <p className="text-[11px] font-bold text-text-primary">{label}</p>
      <p className="text-[10px] text-text-secondary">{hint}</p>
    </div>
  );
}
