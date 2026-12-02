"use client";

import type { Alert } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCard } from "@/components/cards";

export default function AlertsPage() {
  const { data, isLoading, error } = useMeQuery<Alert[]>("alerts");

  return (
    <div>
      <PageHeader title="Alertas" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start [&>p]:col-span-full">
        {isLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        {error && <p className="text-sm text-danger">{error}</p>}
        {!isLoading && data?.length === 0 && <p className="text-sm text-text-secondary">Nenhum alerta no momento.</p>}
        {data?.map((alert) => (
          <AlertCard key={alert.id} alert={alert} />
        ))}
      </div>
    </div>
  );
}
