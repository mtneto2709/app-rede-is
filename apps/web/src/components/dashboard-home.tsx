"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { UserCheck, Calendar, Bell, FileText, ArrowRight, type LucideIcon } from "lucide-react";
import type { Alert, Appointment, Attendance, DashboardStats, Document, PatientProfileSummary } from "@rede-is/shared-types";
import type { TenantTheme } from "@rede-is/theme-tokens";
import { useMeQuery } from "@/lib/use-me-query";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentViewer } from "@/components/document-viewer";
import { AlertCard, AppointmentCard, AttendanceCard, DocumentCard } from "@/components/cards";
import { TONE_BG, TONE_TEXT, type Tone } from "@/lib/tone";

/** Quantos itens cada indicador mostra na prévia da página inicial. */
const PREVIEW_SIZE = 5;

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

/** Próximos agendamentos primeiro (do mais próximo ao mais distante), depois os passados (do mais recente). */
function sortAppointmentsForPreview(items: Appointment[]): Appointment[] {
  const now = Date.now();
  const time = (a: Appointment) => new Date(a.scheduledAt).getTime();
  const upcoming = items.filter((a) => time(a) > now).sort((a, b) => time(a) - time(b));
  const past = items.filter((a) => time(a) <= now).sort((a, b) => time(b) - time(a));
  return [...upcoming, ...past];
}

/**
 * Indicador da página inicial: título, total e a prévia dos primeiros itens
 * da página correspondente (os mesmos cards da página), com "Ver tudo".
 */
function KpiPanel<T>({
  label,
  icon: Icon,
  tone,
  href,
  count,
  countLoading,
  items,
  itemsLoading,
  emptyLabel,
  renderItem,
}: {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  href: string;
  count: number | undefined;
  countLoading: boolean;
  items: T[] | null;
  itemsLoading: boolean;
  emptyLabel: string;
  renderItem: (item: T) => ReactNode;
}) {
  const preview = (items ?? []).slice(0, PREVIEW_SIZE);
  return (
    <section className="flex flex-col rounded-3xl bg-surface shadow-sm">
      <Link href={href} className="flex items-center justify-between gap-3 px-5 pt-5 pb-4 border-b border-black/5">
        <div className="flex items-center gap-3">
          <span className={`h-10 w-10 rounded-full flex items-center justify-center ${TONE_BG[tone]}`}>
            <Icon className={`h-5 w-5 ${TONE_TEXT[tone]}`} />
          </span>
          <h2 className="text-base font-semibold text-text-primary">{label}</h2>
        </div>
        {countLoading ? (
          <Skeleton className="h-9 w-12" />
        ) : (
          <span className={`text-3xl font-black leading-none ${TONE_TEXT[tone]}`}>{count ?? 0}</span>
        )}
      </Link>

      <div className="flex-1 space-y-3 bg-app/60 p-4">
        {itemsLoading && [...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        {!itemsLoading && preview.length === 0 && <p className="py-6 text-center text-sm text-text-secondary">{emptyLabel}</p>}
        {preview.map(renderItem)}
      </div>

      <div className="px-5 py-4 border-t border-black/5">
        <Link
          href={href}
          className={`flex w-full items-center justify-center gap-2 rounded-full border py-2.5 text-sm font-semibold transition-colors border-current ${TONE_TEXT[tone]} hover:bg-black/5`}
        >
          Ver tudo
          {items && items.length > PREVIEW_SIZE && <span className="font-normal">({items.length})</span>}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}

export function DashboardHome({ features }: { features: TenantTheme["features"] }) {
  const { data: stats, isLoading: statsLoading } = useMeQuery<DashboardStats>("dashboard");
  const { data: profile } = useMeQuery<PatientProfileSummary>("profile");
  const attendances = useMeQuery<Attendance[]>("attendances");
  const appointments = useMeQuery<Appointment[]>("appointments");
  const alerts = useMeQuery<Alert[]>("alerts");
  const documents = useMeQuery<Document[]>("documents");
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

  return (
    <div>
      <div className="mb-6">
        <p className="text-sm text-text-secondary">Olá{profile?.name ? `, ${firstName(profile.name)}` : ""}!</p>
        <h1 className="text-2xl font-semibold text-text-primary">Seu resumo de saúde</h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 items-start">
        {features.atendimentos && (
          <KpiPanel
            label="Atendimentos"
            icon={UserCheck}
            tone="primary"
            href="/atendimentos"
            count={stats?.attendancesCount}
            countLoading={statsLoading}
            items={attendances.data}
            itemsLoading={attendances.isLoading}
            emptyLabel="Nenhum atendimento encontrado."
            renderItem={(a) => <AttendanceCard key={a.id} attendance={a} onOpenDoc={setOpenDoc} />}
          />
        )}
        {features.agendamentos && (
          <KpiPanel
            label="Agendamentos"
            icon={Calendar}
            tone="secondary"
            href="/agendamentos"
            count={stats?.appointmentsCount}
            countLoading={statsLoading}
            items={appointments.data ? sortAppointmentsForPreview(appointments.data) : null}
            itemsLoading={appointments.isLoading}
            emptyLabel="Nenhum agendamento encontrado."
            renderItem={(a) => <AppointmentCard key={a.id} appointment={a} onOpenDoc={setOpenDoc} />}
          />
        )}
        <KpiPanel
          label="Alertas"
          icon={Bell}
          tone="warning"
          href="/alertas"
          count={stats?.alertsCount}
          countLoading={statsLoading}
          items={alerts.data}
          itemsLoading={alerts.isLoading}
          emptyLabel="Nenhum alerta no momento."
          renderItem={(a) => <AlertCard key={a.id} alert={a} />}
        />
        <KpiPanel
          label="Documentos"
          icon={FileText}
          tone="success"
          href="/documentos"
          count={stats?.documentsCount}
          countLoading={statsLoading}
          items={documents.data}
          itemsLoading={documents.isLoading}
          emptyLabel="Nenhum documento encontrado."
          renderItem={(d) => <DocumentCard key={d.id} doc={d} onOpen={setOpenDoc} />}
        />
      </div>

      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
