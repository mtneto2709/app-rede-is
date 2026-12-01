import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { getEsusPecConnectionConfig, type Env } from "@rede-is/config";
import type {
  AllergyEntry,
  Appointment,
  Attendance,
  ContinuousMedication,
  Document,
  ExamRequisitionItem,
  HealthCondition,
  HealthUnit,
  Patient,
  PrescriptionMedicationItem,
  VitalMeasurements,
} from "@rede-is/shared-types";
import { ENV } from "../../../common/env/env.module";
import { ReadOnlyPool } from "../../../common/database/read-only-pool";
import {
  classifyAppointmentStatus,
  classifyAppointmentType,
  classifyAttendanceCategory,
  classifyAttendanceType,
} from "../../../common/utils/attendance-classification";
import { classifyHealthUnitKind, classifyHealthUnitType } from "../../../common/utils/health-unit-classification";
import { classifyDiagnosedCondition } from "../../../common/utils/diagnosed-condition-classification";
import { htmlToText } from "../../../common/utils/html-to-text";
import type {
  HealthSummaryResult,
  IdentityCandidate,
  IdentityProfile,
  PatientSourceRepository,
} from "../../../common/database/patient-source-repository.interface";

/**
 * Uma entrada do calendário vacinal do e-SUS (`tb_calendario_vacinal` +
 * `tb_regra_vacinal_estrategia` + `tb_faixa_etaria_vacinacao`) — usado só
 * por VaccinationService, não faz parte do contrato compartilhado
 * (vacinação hoje é e-SUS PEC apenas).
 */
export interface VaccinationCalendarSlot {
  immunobiologicId: string;
  immunobiologicName: string;
  doseId: string;
  doseLabel: string;
  /** Dias desde o nascimento em que a dose é recomendada — null quando não há regra de faixa etária associada. */
  ageStartDays: number | null;
}

/** Uma dose de vacina administrada, já casada com o imunobiológico/dose do catálogo quando possível. */
export interface AdministeredVaccine {
  immunobiologicId: string | null;
  immunobiologicName: string;
  doseId: string | null;
  doseLabel: string | null;
  administeredAt: string;
  healthUnitName: string | null;
  professionalName: string | null;
}

/**
 * Repositório somente-leitura do e-SUS PEC.
 *
 * `public.tb_atend`/`tb_atend_prof`/`tb_prontuario` (histórico de
 * atendimentos) e `public.tb_unidade_saude` (nome das unidades) mapeados a
 * partir de uma query real em produção (projeto de BI de estoque/
 * atendimento do mesmo cliente — ver SistemaIsRepository/questionário).
 * `findVaccinationCalendar`/`findAdministeredVaccines` confirmados contra o
 * catálogo real de colunas do schema de vacinação (information_schema —
 * tb_calendario_vacinal, tb_regra_vacinal_estrategia,
 * tb_faixa_etaria_vacinacao, tb_imunobiologico, tb_dose_imunobiologico,
 * tb_vacinacao, tb_registro_vacinacao). `findAppointmentsByPatient`
 * confirmado com uma query real do cliente contra `tb_agendado` (agenda
 * passada e futura, com status via `tb_situacao_agendado`).
 * `findDocumentsByPatient` já implementado (atestado/receita/
 * encaminhamento — ver métodos privados abaixo); `findPatientByCpf`
 * continua placeholder.
 */
@Injectable()
export class EsusPecRepository implements PatientSourceRepository, OnModuleDestroy {
  private readonly logger = new Logger(EsusPecRepository.name);
  private readonly pool: ReadOnlyPool;

  constructor(@Inject(ENV) env: Env) {
    this.pool = new ReadOnlyPool(getEsusPecConnectionConfig(env));
  }

  async findPatientByCpf(_cpf: string): Promise<Patient | null> {
    // TODO(db-mapping): SELECT ... FROM tb_cidadao WHERE ds_cpf = $1
    throw new Error("TODO(db-mapping): mapear tabela de cidadãos do e-SUS PEC");
  }

  async findPatientByContact(_contact: string): Promise<Patient | null> {
    // TODO(db-mapping): buscar por telefone/e-mail cadastrado
    throw new Error("TODO(db-mapping): mapear busca de cidadão por contato no e-SUS PEC");
  }

  /**
   * Confirmado: schema repassado pelo cliente com uma query real que já
   * roda em produção — `public.tb_agendado` (a agenda em si, passada e
   * futura) + `tb_situacao_agendado` (status do slot, via `a.st_agendado`)
   * + `tb_prontuario`/`tb_lotacao`/`tb_prof`/`tb_cbo` pro profissional,
   * mesmo caminho já confirmado em `findAttendanceRows`. `id` é uma chave
   * sintética (`co_prontuario` + `hr_inicial_agendado` + `co_lotacao_agendada`)
   * em vez de uma PK real de `tb_agendado` — a query do cliente nunca
   * seleciona a PK dessa tabela, e como esse dado é só leitura (nunca serve
   * de referência pra escrita), não vale o risco de chutar o nome dela.
   * `type` não tem coluna própria aqui (o `no_cbo` do profissional é o
   * sinal mais próximo disponível) — classificado por palavra-chave com
   * fallback pra "consultation", igual o resto da base.
   */
  async findAppointmentsByPatient(patientId: string): Promise<Appointment[]> {
    const rows = await this.pool.query<{
      appointment_id: string;
      scheduled_at: string;
      status_label: string | null;
      professional_name: string | null;
      cbo: string | null;
      unidade_id: string | null;
      unidade_nome: string | null;
    }>(
      `SELECT
         a.co_prontuario::text || ':' || extract(epoch FROM a.hr_inicial_agendado)::text || ':' || coalesce(a.co_lotacao_agendada::text, '') AS appointment_id,
         a.hr_inicial_agendado AS scheduled_at,
         sa.no_situacao_agendado AS status_label,
         p.no_civil_profissional AS professional_name,
         cbo.no_cbo AS cbo,
         l.co_unidade_saude::text AS unidade_id,
         us.no_unidade_saude AS unidade_nome
       FROM public.tb_agendado a
       INNER JOIN public.tb_prontuario pront ON pront.co_seq_prontuario = a.co_prontuario
       LEFT JOIN public.tb_situacao_agendado sa ON sa.co_situacao_agendado = a.st_agendado
       LEFT JOIN public.tb_lotacao l ON l.co_ator_papel = a.co_lotacao_agendada
       LEFT JOIN public.tb_prof p ON p.co_seq_prof = l.co_prof
       LEFT JOIN public.tb_cbo cbo ON cbo.co_cbo = l.co_cbo
       LEFT JOIN public.tb_unidade_saude us ON us.co_seq_unidade_saude = l.co_unidade_saude
       WHERE pront.co_cidadao = $1
       ORDER BY a.hr_inicial_agendado DESC
       LIMIT 500`,
      [patientId],
    );

    return rows.map((row) => ({
      id: row.appointment_id,
      patientId,
      professionalName: row.professional_name,
      specialty: row.cbo,
      scheduledAt: row.scheduled_at,
      status: classifyAppointmentStatus(row.status_label),
      type: classifyAppointmentType(row.cbo),
      healthUnitId: row.unidade_id,
      healthUnitName: row.unidade_nome,
      healthUnitKind: classifyHealthUnitKind(row.unidade_nome),
      typeLabel: null,
      professionals: [{ startedAt: row.scheduled_at, name: row.professional_name, cbo: row.cbo }],
      sourceSystem: "esus-pec" as const,
      sources: ["esus-pec" as const],
      documents: [],
    }));
  }

  /**
   * Confirmado contra uma query real em produção (mesma referência de
   * `getIdentityProfile`) — `tb_atend` (encontro) + `tb_atend_prof` (um
   * profissional dentro do encontro; a granularidade usada aqui, igual à
   * query original) + `tb_prontuario` (liga ao `co_cidadao`) + CID via
   * `rl_evolucao_avaliacao_ciap_cid`/`tb_cid10` + `tb_unidade_saude` (nome
   * da unidade, mesma tabela já confirmada em `findHealthUnits`). Tipo de
   * atendimento profissional (`tp_atend_prof` → `tb_tipo_atend_prof`,
   * relação confirmada pelo cliente) e CIAP2 vêm de `findAttendanceRows`
   * (isolados — ver comentário lá). `prescription` fica null — não há, na
   * referência disponível, uma tabela de prescrição mapeada.
   */
  async findAttendancesByPatient(patientId: string): Promise<Attendance[]> {
    const rows = await this.findAttendanceRows(patientId);

    // Uma linha por profissional (tb_atend_prof); o card é por atendimento
    // (tb_atend), com os profissionais listados por horário.
    const byEncounter = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byEncounter.get(row.co_seq_atend) ?? [];
      list.push(row);
      byEncounter.set(row.co_seq_atend, list);
    }

    return [...byEncounter.entries()].map(([encounterId, items]) => {
      const sorted = [...items].sort((a, b) => new Date(a.dt_inicio).getTime() - new Date(b.dt_inicio).getTime());
      const first = sorted[0]!;
      const cid10s = [...new Set(sorted.flatMap((item) => item.cid10s ?? []))];
      const ciap2s = [...new Set(sorted.flatMap((item) => item.ciap2s ?? []))];
      const typeLabel = sorted.find((item) => item.no_tipo_atend_prof)?.no_tipo_atend_prof ?? null;
      return {
        id: encounterId,
        patientId,
        professionalName: first.no_civil_profissional,
        specialty: first.no_cbo,
        occurredAt: first.dt_inicio,
        diagnosis: cid10s.length > 0 ? cid10s.join(", ") : null,
        ciap2: ciap2s.length > 0 ? ciap2s.join(", ") : null,
        prescription: null,
        healthUnitId: first.co_unidade_saude,
        healthUnitName: first.no_unidade_saude,
        healthUnitKind: classifyHealthUnitKind(first.no_unidade_saude),
        typeLabel,
        category: classifyAttendanceCategory(typeLabel),
        type: classifyAttendanceType(typeLabel),
        professionals: sorted.map((item) => ({
          startedAt: item.dt_inicio,
          name: item.no_civil_profissional,
          cbo: item.no_cbo,
        })),
        sourceSystem: "esus-pec" as const,
        sources: ["esus-pec" as const],
        documents: [],
      };
    });
  }

  /**
   * CNES de cada unidade (id -> CNES), para reconhecer o mesmo atendimento
   * nas duas bases. `nu_cnes` é a coluna padrão do e-SUS PEC, mas não foi
   * conferida contra o DDL deste cliente — por isso isolada: se falhar, a
   * comparação cai para o nome da unidade.
   */
  async getHealthUnitCnesMap(): Promise<Map<string, string>> {
    try {
      const rows = await this.pool.query<{ id: string; cnes: string | null }>(
        `SELECT co_seq_unidade_saude::text AS id, nu_cnes::text AS cnes FROM public.tb_unidade_saude`,
      );
      return new Map(rows.filter((r) => r.cnes).map((r) => [r.id, r.cnes!.replace(/\D/g, "")]));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar CNES das unidades (nu_cnes) no e-SUS PEC: ${message}`);
      return new Map();
    }
  }

  /**
   * Três tentativas em cascata, da mais completa pra mais segura — cada
   * uma isolada por try/catch, nunca deixando a tela de Atendimentos
   * quebrar por causa de uma coluna não confirmada:
   *  1. tipo de atendimento profissional (`tb_tipo_atend_prof`) + CIAP2 (`tb_ciap`)
   *  2. só tipo de atendimento profissional (sem CIAP2)
   *  3. nem um nem outro (o que já era confirmado antes desta mudança)
   * `tb_atend_prof.tp_atend_prof` → `tb_tipo_atend_prof` é a relação que o
   * cliente confirmou; `co_tipo_atend_prof`/`no_tipo_atend_prof` seguem o
   * padrão de nome já confirmado repetidas vezes nesta base
   * (`co_seq_<tabela>`/`no_<tabela>`), mas nunca vi o nome exato dessas
   * colunas específicas. `tb_ciap`/`co_ciap` continuam sendo o palpite de
   * menor confiança (só a tabela de relação é confirmada, não a coluna).
   */
  private async findAttendanceRows(patientId: string): Promise<
    {
      co_seq_atend_prof: string;
        co_seq_atend: string;
      dt_inicio: string;
      co_unidade_saude: string | null;
      no_unidade_saude: string | null;
      no_civil_profissional: string | null;
      no_cbo: string | null;
      no_tipo_atend_prof: string | null;
      cid10s: string[] | null;
      ciap2s: string[] | null;
    }[]
  > {
    const baseSelect = `SELECT ap.co_seq_atend_prof::text AS co_seq_atend_prof, a.co_seq_atend::text AS co_seq_atend, ap.dt_inicio,
              a.co_unidade_saude::text AS co_unidade_saude, us.no_unidade_saude,
              prof.no_civil_profissional, cbo.no_cbo,
              cid_a.cid10s`;
    const baseFrom = `FROM public.tb_atend a
       INNER JOIN public.tb_prontuario pront ON pront.co_seq_prontuario = a.co_prontuario
       INNER JOIN public.tb_atend_prof ap ON ap.co_atend = a.co_seq_atend
       LEFT JOIN public.tb_lotacao l ON l.co_ator_papel = ap.co_lotacao
       LEFT JOIN public.tb_prof prof ON prof.co_seq_prof = l.co_prof
       LEFT JOIN public.tb_cbo cbo ON cbo.co_cbo = l.co_cbo
       LEFT JOIN public.tb_unidade_saude us ON us.co_seq_unidade_saude = a.co_unidade_saude
       LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT cid.no_cid10::text) AS cid10s
         FROM public.rl_evolucao_avaliacao_ciap_cid r
         INNER JOIN public.tb_cid10 cid ON cid.co_cid10 = r.co_cid10
         WHERE r.co_atend_prof = ap.co_seq_atend_prof
       ) cid_a ON true`;
    const tail = `WHERE pront.co_cidadao = $1
       ORDER BY ap.dt_inicio DESC NULLS LAST
       LIMIT 200`;
    const tipoJoin = `LEFT JOIN public.tb_tipo_atend_prof ta ON ta.co_tipo_atend_prof = ap.tp_atend_prof`;
    const ciapJoin = `LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT ciap.no_ciap::text) AS ciap2s
         FROM public.rl_evolucao_avaliacao_ciap_cid r
         INNER JOIN public.tb_ciap ciap ON ciap.co_ciap = r.co_ciap
         WHERE r.co_atend_prof = ap.co_seq_atend_prof
       ) ciap_a ON true`;

    try {
      return await this.pool.query(
        `${baseSelect}, ta.no_tipo_atend_prof, ciap_a.ciap2s ${baseFrom} ${tipoJoin} ${ciapJoin} ${tail}`,
        [patientId],
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar tipo+CIAP2 juntos — tentando só o tipo de atendimento: ${message}`);
    }

    try {
      const rows = await this.pool.query<{
        co_seq_atend_prof: string;
        co_seq_atend: string;
        dt_inicio: string;
        co_unidade_saude: string | null;
        no_unidade_saude: string | null;
        no_civil_profissional: string | null;
        no_cbo: string | null;
        no_tipo_atend_prof: string | null;
        cid10s: string[] | null;
      }>(`${baseSelect}, ta.no_tipo_atend_prof ${baseFrom} ${tipoJoin} ${tail}`, [patientId]);
      return rows.map((row) => ({ ...row, ciap2s: null }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Falha ao buscar tipo de atendimento profissional (tb_tipo_atend_prof, coluna não confirmada) — seguindo sem tipo nem CIAP2: ${message}`,
      );
    }

    const rows = await this.pool.query<{
      co_seq_atend_prof: string;
        co_seq_atend: string;
      dt_inicio: string;
      co_unidade_saude: string | null;
      no_unidade_saude: string | null;
      no_civil_profissional: string | null;
      no_cbo: string | null;
      cid10s: string[] | null;
    }>(`${baseSelect} ${baseFrom} ${tail}`, [patientId]);
    return rows.map((row) => ({ ...row, no_tipo_atend_prof: null, ciap2s: null }));
  }

  /**
   * O e-SUS PEC não guarda um PDF pronto por documento — a tela
   * "Visualizar atestado" do sistema monta o texto na hora a partir de
   * dados estruturados (unidade, profissional, CID10, dias de
   * afastamento). Por isso `Document.content` carrega esses campos, não
   * `fileUrl` — o app monta a própria visualização equivalente.
   *
   * Três fontes independentes, cada uma isolada com try/catch, mescladas e
   * ordenadas por data (mais recente primeiro):
   *  - Atestados: CONFIRMADO via DDL — `tb_atestado`.
   *  - Receitas: CONFIRMADO via DDL — `tb_receita_medicamento` (não mais
   *    o palpite antigo `tb_prescricao_medicamento`, que não existe),
   *    agrupada por atendimento — um "documento" por atendimento que
   *    gerou pelo menos uma prescrição.
   *  - Encaminhamentos: `tb_encaminhamento_externo` — ainda sem DDL
   *    confirmado (nenhum client forneceu essa tabela até agora); nome de
   *    tabela com alguma base conceitual (`EncaminhamentoExternoThrift`
   *    existe no formato oficial CDS/RAS), mas o nome Postgres em si
   *    continua sendo chute.
   */
  async findDocumentsByPatient(patientId: string): Promise<Document[]> {
    const [certificates, prescriptions, referrals, exams] = await Promise.all([
      this.findCertificateDocuments(patientId),
      this.findPrescriptionDocuments(patientId),
      this.findReferralDocuments(patientId),
      this.findExamDocuments(patientId),
    ]);

    return [...certificates, ...prescriptions, ...referrals, ...exams].sort(
      (a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime(),
    );
  }

  private readonly atendProfContextJoin = `
       INNER JOIN public.tb_atend_prof ap ON ap.co_seq_atend_prof = {{FK}}
       INNER JOIN public.tb_atend a ON a.co_seq_atend = ap.co_atend
       INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = a.co_prontuario
       LEFT JOIN public.tb_lotacao l ON l.co_ator_papel = ap.co_lotacao
       LEFT JOIN public.tb_prof prof ON prof.co_seq_prof = l.co_prof
       LEFT JOIN public.tb_cbo cbo ON cbo.co_cbo = l.co_cbo
       LEFT JOIN public.tb_unidade_saude us ON us.co_seq_unidade_saude = a.co_unidade_saude`;

  /**
   * CONFIRMADO via DDL: `tb_atestado`. `co_atend_prof` e `co_prontuario`
   * são ambos opcionais na tabela (nenhum `not null`) — usamos
   * `co_prontuario` (link direto e mais confiável) pra achar o cidadão, e
   * LEFT JOIN em `tb_atend_prof` só pra enriquecer com profissional/unidade
   * quando existir. Coluna de dias é `nu_dias` (não `nu_dias_afastamento`
   * como eu tinha chutado antes), e a data de início do afastamento é
   * `dt_afastamento`, direto na tabela — usada como `issuedAt` quando não
   * há atendimento vinculado.
   */
  private async findCertificateDocuments(patientId: string): Promise<Document[]> {
    try {
      const rows = await this.pool.query<{
        co_seq_atestado: string;
        nu_dias: number | null;
        ds_atestado: string | null;
        dt_afastamento: string | null;
        no_cid10: string | null;
        atend_at: string | null;
        atend_id: string | null;
        no_civil_profissional: string | null;
        no_cbo: string | null;
        no_unidade_saude: string | null;
      }>(
        `SELECT at.co_seq_atestado::text AS co_seq_atestado, at.nu_dias, at.ds_atestado, at.dt_afastamento, cid.no_cid10,
                ap.dt_inicio AS atend_at, prof.no_civil_profissional, cbo.no_cbo, us.no_unidade_saude,
                a.co_seq_atend::text AS atend_id
         FROM public.tb_atestado at
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = at.co_prontuario
         LEFT JOIN public.tb_atend_prof ap ON ap.co_seq_atend_prof = at.co_atend_prof
         LEFT JOIN public.tb_atend a ON a.co_seq_atend = ap.co_atend
         LEFT JOIN public.tb_lotacao l ON l.co_ator_papel = ap.co_lotacao
         LEFT JOIN public.tb_prof prof ON prof.co_seq_prof = l.co_prof
         LEFT JOIN public.tb_cbo cbo ON cbo.co_cbo = l.co_cbo
         LEFT JOIN public.tb_unidade_saude us ON us.co_seq_unidade_saude = a.co_unidade_saude
         LEFT JOIN public.tb_cid10 cid ON cid.co_cid10 = at.co_cid10
         WHERE p.co_cidadao = $1`,
        [patientId],
      );

      return rows
        .filter((row) => row.atend_at || row.dt_afastamento)
        .map((row) => ({
          id: `certificate:${row.co_seq_atestado}`,
          patientId,
          title: "Atestado Médico",
          type: "certificate" as const,
          issuedAt: (row.atend_at ?? row.dt_afastamento) as string,
          attendanceId: row.atend_id,
          professionalName: row.no_civil_profissional,
          description: row.nu_dias ? `${row.nu_dias} dia(s) de afastamento` : row.no_cid10,
          fileUrl: null,
          content: {
            healthUnitName: row.no_unidade_saude,
            professionalName: row.no_civil_profissional,
            professionalRole: row.no_cbo,
            resultProfessionalName: null,
            resultAt: null,
            cid10: row.no_cid10,
            daysOff: row.nu_dias,
            // ds_atestado vem com HTML cru (editor rich-text do sistema
            // original) — convertido pra texto plano, senão as tags
            // apareciam literalmente na tela.
            text: htmlToText(row.ds_atestado),
            medications: null,
            exams: null,
          },
          sourceSystem: "esus-pec" as const,
        }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar atestados (tb_atestado) de ${patientId}: ${message}`);
      return [];
    }
  }

  /**
   * CONFIRMADO via DDL real e completo que o cliente passou pra
   * `tb_receita_medicamento` — a cadeia até o paciente
   * (co_atend_prof -> tb_atend_prof -> tb_atend -> tb_prontuario ->
   * co_cidadao, via `atendProfContextJoin`) já estava certa antes; o que
   * mudou aqui foi aproveitar os campos nativos da própria tabela que
   * ainda não eram usados (dose/frequência, quantidade, duração/uso
   * contínuo, interrupção, motivo via CID-10 ou CIAP — mutuamente
   * exclusivos pela própria constraint `ck_receitamedicamento_cid_ciap`)
   * pra montar `content.medications` — um item estruturado por
   * medicamento (card próprio na tela, não texto corrido). Segue
   * agrupada por atendimento — um "documento" por atendimento que gerou
   * pelo menos uma prescrição.
   *
   * `tb_ciap` já usa o join correto (`co_seq_ciap`, não `co_ciap`, que é
   * o código — mesmo bug encontrado e corrigido antes em
   * `getDiagnosedConditions`). Nome do medicamento via catálogo
   * `tb_medicamento` — CONFIRMADO via DDL real: BUG REAL já visto em
   * produção, os dois nomes chutados antes (`co_medicamento` como PK,
   * `no_medicamento` como rótulo) estavam errados e quebravam a query
   * inteira ("column med.co_medicamento does not exist"), derrubando a
   * busca de receitas inteira silenciosamente. O PK real é
   * `co_seq_medicamento`; não existe coluna de nome única — o rótulo é
   * composto de `no_principio_ativo` (obrigatória) + `ds_concentracao` +
   * `ds_unidade_fornecimento` (ver `buildPrescriptionMedicationItem`).
   * Fora de escopo por ora (exigiriam adivinhar nome de coluna em
   * catálogos sem DDL confirmado): `tp_receita`, `co_aplicacao_medicamento`,
   * `qt_dose`/`co_unidade_medida_dose`, `co_forma_farmaceutica`, e
   * agrupamento por `co_receita_uso_continuo_grupo` (ciclos de uso
   * contínuo).
   */
  private async findPrescriptionDocuments(patientId: string): Promise<Document[]> {
    try {
      const rows = await this.pool.query<{
        co_seq_receita_medicamento: string;
        co_seq_atend_prof: string;
        atend_id: string;
        dt_inicio: string;
        no_principio_ativo: string | null;
        ds_concentracao: string | null;
        ds_unidade_fornecimento: string | null;
        no_posologia: string | null;
        qt_receitada: number | null;
        st_uso_continuo: number;
        dt_inicio_tratamento: string | null;
        dt_fim_tratamento: string | null;
        qt_duracao_tratamento: number | null;
        ds_dose: string | null;
        ds_frequencia_dose: string | null;
        st_interrompido: number;
        ds_observacao_interrupcao: string | null;
        dt_interrupcao: string | null;
        qt_dose_manha: string | null;
        qt_dose_tarde: string | null;
        qt_dose_noite: string | null;
        no_cid10: string | null;
        ds_ciap: string | null;
        no_civil_profissional: string | null;
        no_cbo: string | null;
        no_unidade_saude: string | null;
      }>(
        `SELECT r.co_seq_receita_medicamento::text AS co_seq_receita_medicamento,
                ap.co_seq_atend_prof::text AS co_seq_atend_prof, a.co_seq_atend::text AS atend_id, ap.dt_inicio,
                med.no_principio_ativo, med.ds_concentracao, med.ds_unidade_fornecimento,
                r.no_posologia, r.qt_receitada, r.st_uso_continuo, r.dt_inicio_tratamento, r.dt_fim_tratamento,
                r.qt_duracao_tratamento, r.ds_dose, r.ds_frequencia_dose, r.st_interrompido,
                r.ds_observacao_interrupcao, r.dt_interrupcao, r.qt_dose_manha, r.qt_dose_tarde, r.qt_dose_noite,
                cid.no_cid10, ciap.ds_ciap, prof.no_civil_profissional, cbo.no_cbo, us.no_unidade_saude
         FROM public.tb_receita_medicamento r
         ${this.atendProfContextJoin.replace("{{FK}}", "r.co_atend_prof")}
         LEFT JOIN public.tb_medicamento med ON med.co_seq_medicamento = r.co_medicamento
         LEFT JOIN public.tb_cid10 cid ON cid.co_cid10 = r.co_cid10
         LEFT JOIN public.tb_ciap ciap ON ciap.co_seq_ciap = r.co_ciap
         WHERE p.co_cidadao = $1
         ORDER BY ap.co_seq_atend_prof, r.co_seq_receita_medicamento`,
        [patientId],
      );

      const byAttendance = new Map<string, typeof rows>();
      for (const row of rows) {
        const list = byAttendance.get(row.co_seq_atend_prof) ?? [];
        list.push(row);
        byAttendance.set(row.co_seq_atend_prof, list);
      }

      return [...byAttendance.entries()].map(([atendProfId, items]) => {
        const first = items[0]!;
        return {
          id: `prescription:${atendProfId}`,
          patientId,
          title: "Receita Médica",
          type: "prescription" as const,
          issuedAt: first.dt_inicio,
          attendanceId: first.atend_id,
          professionalName: first.no_civil_profissional,
          description: `${items.length} medicamento(s)`,
          fileUrl: null,
          content: {
            healthUnitName: first.no_unidade_saude,
            professionalName: first.no_civil_profissional,
            professionalRole: first.no_cbo,
            resultProfessionalName: null,
            resultAt: null,
            cid10: null,
            daysOff: null,
            // Receita usa `medications` (um card por medicamento), não texto corrido.
            text: null,
            medications: items.map((item) => this.buildPrescriptionMedicationItem(item)),
            exams: null,
          },
          sourceSystem: "esus-pec" as const,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar receitas (tb_receita_medicamento) de ${patientId}: ${message}`);
      return [];
    }
  }

  /** Monta um item estruturado de medicamento prescrito a partir dos detalhes nativos confirmados em tb_receita_medicamento/tb_medicamento. */
  private buildPrescriptionMedicationItem(row: {
    co_seq_receita_medicamento: string;
    no_principio_ativo: string | null;
    ds_concentracao: string | null;
    ds_unidade_fornecimento: string | null;
    no_posologia: string | null;
    qt_receitada: number | null;
    st_uso_continuo: number;
    dt_inicio_tratamento: string | null;
    dt_fim_tratamento: string | null;
    qt_duracao_tratamento: number | null;
    ds_dose: string | null;
    ds_frequencia_dose: string | null;
    st_interrompido: number;
    ds_observacao_interrupcao: string | null;
    dt_interrupcao: string | null;
    qt_dose_manha: string | null;
    qt_dose_tarde: string | null;
    qt_dose_noite: string | null;
    no_cid10: string | null;
    ds_ciap: string | null;
  }): PrescriptionMedicationItem {
    // BUG REAL já visto em produção: a prioridade estava errada — os
    // campos discretos de período (qt_dose_manha/tarde/noite) vinham antes
    // de no_posologia, mas no_posologia é quem tem o texto completo e
    // correto digitado/gerado no e-SUS (ex. "5 comprimidos a cada 1 dia,
    // sendo: 2 comprimidos pela manhã, 1 comprimido pela tarde e 2
    // comprimidos pela noite" — confirmado pelo cliente direto na base,
    // tb_receita_medicamento.no_posologia). Virou a linha errada
    // "manhã: 2, tarde: 1, noite: 2" (perdendo "comprimidos", "a cada 1
    // dia" etc.). Corrigido: no_posologia tem prioridade; os demais campos
    // (ds_dose/ds_frequencia_dose, períodos discretos) só entram como
    // fallback se a base não tiver no_posologia preenchido.
    const periods = [
      row.qt_dose_manha ? `manhã: ${row.qt_dose_manha}` : null,
      row.qt_dose_tarde ? `tarde: ${row.qt_dose_tarde}` : null,
      row.qt_dose_noite ? `noite: ${row.qt_dose_noite}` : null,
    ].filter((p): p is string => !!p);

    const dose =
      row.no_posologia ||
      (row.ds_dose || row.ds_frequencia_dose
        ? [row.ds_dose, row.ds_frequencia_dose].filter(Boolean).join(" — ")
        : periods.length > 0
          ? periods.join(", ")
          : null);

    const continuousUse = row.st_uso_continuo === 1;
    let duration: string | null = null;
    if (!continuousUse) {
      if (row.dt_inicio_tratamento && row.dt_fim_tratamento) {
        duration = `Tratamento: ${this.formatBrDate(row.dt_inicio_tratamento)} a ${this.formatBrDate(row.dt_fim_tratamento)}`;
      } else if (row.qt_duracao_tratamento) {
        duration = `Duração: ${row.qt_duracao_tratamento} dia(s)`;
      }
    }

    let interrupted: string | null = null;
    if (row.st_interrompido === 1) {
      const when = row.dt_interrupcao ? ` em ${this.formatBrDate(row.dt_interrupcao)}` : "";
      // ds_observacao_interrupcao é texto livre digitado pelo profissional
      // — mesma cautela de ds_atestado, pode vir com HTML.
      const why = htmlToText(row.ds_observacao_interrupcao);
      interrupted = `Interrompido${when}${why ? `: ${why}` : ""}`;
    }

    const reason = row.no_cid10 ?? row.ds_ciap;

    // Sem coluna de nome única em tb_medicamento: princípio ativo é o
    // nome (obrigatória); concentração + unidade de fornecimento vão em
    // `strength`, separado, pra UI estilizar com menos ênfase — ex. nome
    // "Losartana Potássica", strength "50mg (comprimido)".
    const name = row.no_principio_ativo ?? "Medicamento não identificado";
    const strength =
      [row.ds_concentracao, row.ds_unidade_fornecimento ? `(${row.ds_unidade_fornecimento})` : null]
        .filter((part): part is string => !!part)
        .join(" ") || null;

    return {
      id: `prescription-item:${row.co_seq_receita_medicamento}`,
      name,
      strength,
      dose: dose ?? null,
      quantity: row.qt_receitada != null ? `Quantidade: ${row.qt_receitada}` : null,
      continuousUse,
      duration,
      interrupted,
      reason: reason ? `Motivo: ${reason}` : null,
    };
  }

  private async findReferralDocuments(patientId: string): Promise<Document[]> {
    try {
      const rows = await this.pool.query<{
        co_seq_encaminhamento: string;
        ds_especialidade: string | null;
        no_cid10: string | null;
        dt_inicio: string;
        atend_id: string;
        no_civil_profissional: string | null;
        no_cbo: string | null;
        no_unidade_saude: string | null;
      }>(
        `SELECT enc.co_seq_encaminhamento::text AS co_seq_encaminhamento, enc.ds_especialidade, cid.no_cid10,
                ap.dt_inicio, prof.no_civil_profissional, cbo.no_cbo, us.no_unidade_saude,
                a.co_seq_atend::text AS atend_id
         FROM public.tb_encaminhamento_externo enc
         ${this.atendProfContextJoin.replace("{{FK}}", "enc.co_atend_prof")}
         LEFT JOIN public.tb_cid10 cid ON cid.co_cid10 = enc.co_cid10
         WHERE p.co_cidadao = $1`,
        [patientId],
      );

      return rows.map((row) => ({
        id: `referral:${row.co_seq_encaminhamento}`,
        patientId,
        title: row.ds_especialidade ? `Encaminhamento — ${row.ds_especialidade}` : "Encaminhamento",
        type: "referral" as const,
        issuedAt: row.dt_inicio,
        attendanceId: row.atend_id,
        professionalName: row.no_civil_profissional,
        description: row.no_cid10,
        fileUrl: null,
        content: {
          healthUnitName: row.no_unidade_saude,
          professionalName: row.no_civil_profissional,
          professionalRole: row.no_cbo,
          resultProfessionalName: null,
          resultAt: null,
          cid10: row.no_cid10,
          daysOff: null,
          text: row.ds_especialidade,
          medications: null,
          exams: null,
        },
        sourceSystem: "esus-pec" as const,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar encaminhamentos (tb_encaminhamento_externo, tabela não confirmada) de ${patientId}: ${message}`);
      return [];
    }
  }

  /**
   * CONFIRMADO via DDL real que o cliente passou pra `tb_exame_requisitado`
   * — cada linha é UM exame dentro de uma requisição (`co_requisicao_exame`),
   * e pode ter até DOIS profissionais envolvidos em atendimentos
   * diferentes: quem solicitou (`co_atend_prof_solicitacao`) e quem avaliou
   * o resultado (`co_atend_prof_resultado`, nulo até o exame ser avaliado)
   * — por isso dois joins separados em `tb_atend_prof`/`tb_lotacao`/
   * `tb_prof`/`tb_cbo` (`_sol`/`_res`), em vez do `atendProfContextJoin`
   * único usado pelos outros documentos (que só têm um profissional).
   *
   * O paciente é achado direto por `tb_exame_requisitado.co_prontuario`
   * (FK própria da tabela, confirmada no DDL) — mais direto que passar
   * por atendimento, e funciona mesmo num exame sem nenhum dos dois
   * atend_prof preenchido ainda.
   *
   * Agrupado por `co_requisicao_exame` — um "documento" por requisição,
   * com um item por exame em `content.exams` (card próprio ao abrir).
   * Exame sem requisição (`co_requisicao_exame` nulo) vira grupo de um
   * item só, pelo próprio `co_seq_exame_requisitado`, pra não misturar
   * exames avulsos de pedidos diferentes sob a mesma chave nula. O card
   * da requisição mostra o profissional/data do primeiro exame pra
   * solicitação, e do primeiro exame COM resultado avaliado (se algum já
   * tiver) pra avaliação — como cada exame tem seu próprio
   * `co_atend_prof_resultado`, profissional/data podem, em teoria,
   * diferir entre exames da mesma requisição; o card da requisição é só
   * um resumo, o detalhe por exame fica nos itens.
   *
   * Nome do procedimento via catálogo `tb_proced`. TERCEIRO BUG REAL no
   * mesmo join, agora confirmado pelo cliente como causa raiz dos dois
   * anteriores: `tb_exame_requisitado.co_proced` é FK de
   * `tb_proced.co_seq_proced` (o PK real da tabela), e NÃO de
   * `tb_proced.co_proced` — essa segunda coluna só guarda o código do
   * procedimento no e-SUS/SIGTAP (um dado de negócio, não a chave de
   * ligação). Os dois "fixes" anteriores (cast de tipo, depois cast
   * numérico pra ignorar zero à esquerda) eram tentativas de fazer o
   * valor de `co_proced` baterem em ambas as tabelas, mas a premissa
   * estava errada desde o início — a ligação nunca foi por `co_proced`
   * dos dois lados. Corrigido o join pra `tb_proced.co_seq_proced`.
   * `no_proced` como coluna de rótulo continua confirmado em teste real.
   *
   * Resultado estruturado: além do texto livre `ds_resultado`, o e-SUS
   * grava o valor de alguns tipos de exame em tabelas próprias de
   * relacionamento 1:1 com `tb_exame_requisitado` via `co_exame_requisitado`
   * — mesma estrutura em todas (confirmado pelo cliente, com DDL completo
   * de `tb_exame_clearance_creatina` como exemplo): FK
   * `co_exame_requisitado` + uma coluna de valor `vl_<nome da tabela sem
   * o prefixo tb_exame_>. Mapeadas aqui as 7 tabelas dessa família que o
   * cliente confirmou seguirem essa lógica (`tb_exame_detalhe`,
   * `tb_exame_detalhe_resultado`, `tb_exame_prenatal` e
   * `tb_exame_puericultura` ficam de fora — estrutura diferente, não
   * confirmada). Nome da coluna de valor confirmado via DDL só pra
   * `tb_exame_clearance_creatina` (`vl_clearance_creatina`); as outras 6
   * seguem a mesma convenção descrita pelo cliente, mas sem DDL individual
   * — se alguma tiver nome diferente, a query inteira quebra (capturada
   * pelo catch) e aparece nos logs da API. `COALESCE` pega a que bater (no
   * máximo uma, já que cada exame é de um tipo só); quando nenhuma bate
   * (exame sem tabela própria, ou ainda sem resultado), cai pro texto
   * livre `ds_resultado`.
   *
   * `ds_resultado`/`ds_observacao` passam por `htmlToText` por precaução
   * (mesmo tipo de campo livre que já veio com HTML cru em
   * `tb_atestado.ds_atestado`).
   * Fora de escopo por ora (exigiriam adivinhar coluna em catálogo sem
   * DDL confirmado, ou são anexo de arquivo, não dado estruturado):
   * `co_proced_exame_especifico`, `co_arquivo_atendprof`.
   */
  private async findExamDocuments(patientId: string): Promise<Document[]> {
    try {
      const rows = await this.pool.query<{
        co_seq_exame_requisitado: string;
        co_requisicao_exame: string | null;
        atend_id: string | null;
        st_conferido: number | null;
        dt_solicitacao: string | null;
        dt_realizacao: string | null;
        dt_resultado: string | null;
        ds_resultado: string | null;
        ds_observacao: string | null;
        no_proced: string | null;
        no_civil_profissional_sol: string | null;
        no_cbo_sol: string | null;
        no_civil_profissional_res: string | null;
        no_cbo_res: string | null;
        vl_resultado_estruturado: number | null;
      }>(
        `SELECT er.co_seq_exame_requisitado::text AS co_seq_exame_requisitado,
                er.co_requisicao_exame::text AS co_requisicao_exame,
                ap_sol.co_atend::text AS atend_id,
                er.st_conferido, er.dt_solicitacao, er.dt_realizacao, er.dt_resultado,
                er.ds_resultado, er.ds_observacao, proc.no_proced,
                prof_sol.no_civil_profissional AS no_civil_profissional_sol, cbo_sol.no_cbo AS no_cbo_sol,
                prof_res.no_civil_profissional AS no_civil_profissional_res, cbo_res.no_cbo AS no_cbo_res,
                COALESCE(
                  ex_cc.vl_clearance_creatina, ex_chdl.vl_colesterol_hdl, ex_cldl.vl_colesterol_ldl,
                  ex_ctot.vl_colesterol_total, ex_cs.vl_creatina_serica, ex_hg.vl_hemoglobina_glicada,
                  ex_tg.vl_triglicerideos
                ) AS vl_resultado_estruturado
         FROM public.tb_exame_requisitado er
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = er.co_prontuario
         LEFT JOIN public.tb_proced proc ON proc.co_seq_proced = er.co_proced
         LEFT JOIN public.tb_atend_prof ap_sol ON ap_sol.co_seq_atend_prof = er.co_atend_prof_solicitacao
         LEFT JOIN public.tb_lotacao l_sol ON l_sol.co_ator_papel = ap_sol.co_lotacao
         LEFT JOIN public.tb_prof prof_sol ON prof_sol.co_seq_prof = l_sol.co_prof
         LEFT JOIN public.tb_cbo cbo_sol ON cbo_sol.co_cbo = l_sol.co_cbo
         LEFT JOIN public.tb_atend_prof ap_res ON ap_res.co_seq_atend_prof = er.co_atend_prof_resultado
         LEFT JOIN public.tb_lotacao l_res ON l_res.co_ator_papel = ap_res.co_lotacao
         LEFT JOIN public.tb_prof prof_res ON prof_res.co_seq_prof = l_res.co_prof
         LEFT JOIN public.tb_cbo cbo_res ON cbo_res.co_cbo = l_res.co_cbo
         LEFT JOIN public.tb_exame_clearance_creatina ex_cc ON ex_cc.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_colesterol_hdl ex_chdl ON ex_chdl.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_colesterol_ldl ex_cldl ON ex_cldl.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_colesterol_total ex_ctot ON ex_ctot.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_creatina_serica ex_cs ON ex_cs.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_hemoglobina_glicada ex_hg ON ex_hg.co_exame_requisitado = er.co_seq_exame_requisitado
         LEFT JOIN public.tb_exame_triglicerideos ex_tg ON ex_tg.co_exame_requisitado = er.co_seq_exame_requisitado
         WHERE p.co_cidadao = $1
         ORDER BY er.co_requisicao_exame, er.co_seq_exame_requisitado`,
        [patientId],
      );

      const byRequisition = new Map<string, typeof rows>();
      for (const row of rows) {
        const key = row.co_requisicao_exame ?? `single:${row.co_seq_exame_requisitado}`;
        const list = byRequisition.get(key) ?? [];
        list.push(row);
        byRequisition.set(key, list);
      }

      return [...byRequisition.entries()].map(([groupKey, items]) => {
        const first = items[0]!;
        const withResult = items.find((item) => item.no_civil_profissional_res) ?? first;
        return {
          id: `exam-requisition:${groupKey}`,
          patientId,
          title: "Requisição de Exames",
          type: "exam" as const,
          attendanceId: first.atend_id,
          issuedAt: first.dt_solicitacao ?? first.dt_realizacao ?? first.dt_resultado ?? new Date().toISOString(),
          professionalName: first.no_civil_profissional_sol,
          description: `${items.length} exame(s)`,
          fileUrl: null,
          content: {
            healthUnitName: null,
            professionalName: first.no_civil_profissional_sol,
            professionalRole: first.no_cbo_sol,
            resultProfessionalName: withResult.no_civil_profissional_res,
            resultAt: withResult.dt_resultado,
            cid10: null,
            daysOff: null,
            text: null,
            medications: null,
            exams: items.map((item) => this.buildExamRequisitionItem(item)),
          },
          sourceSystem: "esus-pec" as const,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar exames (tb_exame_requisitado) de ${patientId}: ${message}`);
      return [];
    }
  }

  /** Monta um item estruturado de exame a partir dos detalhes nativos confirmados em tb_exame_requisitado. */
  private buildExamRequisitionItem(row: {
    co_seq_exame_requisitado: string;
    st_conferido: number | null;
    dt_solicitacao: string | null;
    dt_realizacao: string | null;
    dt_resultado: string | null;
    ds_resultado: string | null;
    ds_observacao: string | null;
    no_proced: string | null;
    vl_resultado_estruturado: number | null;
  }): ExamRequisitionItem {
    return {
      id: `exam-item:${row.co_seq_exame_requisitado}`,
      name: row.no_proced ?? "Exame não identificado",
      conferred: row.st_conferido == null ? null : row.st_conferido === 1,
      requestedAt: row.dt_solicitacao,
      performedAt: row.dt_realizacao,
      resultAt: row.dt_resultado,
      result: row.vl_resultado_estruturado != null ? formatExamValue(row.vl_resultado_estruturado) : htmlToText(row.ds_resultado),
      observation: htmlToText(row.ds_observacao),
    };
  }

  /**
   * `public.tb_unidade_saude` já é usada (confirmada) nas queries de
   * atendimento — `co_seq_unidade_saude`/`no_unidade_saude` são reais.
   * Endereço, telefone e especialidades NÃO confirmados: a documentação
   * técnica oficial do e-SUS (integracao.esusaps.bridge.ufsc.tech,
   * sisaps.saude.gov.br) está bloqueada pela rede deste ambiente — não
   * consegui verificar essas colunas. `type` é inferido do nome da unidade
   * (heurística por palavra-chave — ver classifyHealthUnitType), já que não
   * há coluna de tipo confirmada.
   */
  async findHealthUnits(): Promise<HealthUnit[]> {
    const rows = await this.pool.query<{ co_seq_unidade_saude: string; no_unidade_saude: string; nu_cnes: string | null }>(
      `SELECT co_seq_unidade_saude::text AS co_seq_unidade_saude, no_unidade_saude, nu_cnes::text AS nu_cnes
       FROM public.tb_unidade_saude
       WHERE st_ativo = 1
       ORDER BY no_unidade_saude`,
    );

    return rows.map((row) => ({
      id: row.co_seq_unidade_saude,
      name: row.no_unidade_saude,
      type: classifyHealthUnitType(row.no_unidade_saude),
      kind: classifyHealthUnitKind(row.no_unidade_saude),
      cnes: row.nu_cnes ? row.nu_cnes.replace(/\D/g, "") : null,
      address: null,
      phone: null,
      specialties: [],
      openingHours: null,
      latitude: null,
      longitude: null,
      sourceSystem: "esus-pec" as const,
      sources: ["esus-pec" as const],
      queue: null,
    }));
  }

  /**
   * Fila de hoje por unidade, a partir da lista de atendimento (`tb_atend`).
   * Conferido nas tabelas de domínio deste e-SUS:
   *  - `st_atend` -> `tb_status_atend`: 1 = AGUARDANDO_ATENDIMENTO;
   *  - `co_classificacao_risco` -> `tb_classificacao_risco`: 0 = NAO_CLASSIFICADO
   *    (ainda não passou pela escuta inicial / acolhimento); os demais são a
   *    classificação feita no acolhimento.
   * "Aguardando acolhimento" = aguardando e não classificado; "aguardando
   * consulta" = aguardando e já classificado. Só conta o que entrou hoje.
   */
  async findTodayQueueByUnit(): Promise<Map<string, { awaitingTriage: number; awaitingConsultation: number }>> {
    const rows = await this.pool.query<{ unidade: string; triagem: number; consulta: number }>(
      `SELECT co_unidade_saude::text AS unidade,
              count(*) FILTER (WHERE coalesce(co_classificacao_risco::text, '0') = '0')::int AS triagem,
              count(*) FILTER (WHERE coalesce(co_classificacao_risco::text, '0') <> '0')::int AS consulta
       FROM public.tb_atend
       WHERE st_atend::text = '1' AND dt_inicio >= current_date AND dt_inicio < current_date + 1
       GROUP BY co_unidade_saude`,
    );
    return new Map(rows.map((r) => [r.unidade, { awaitingTriage: r.triagem, awaitingConsultation: r.consulta }]));
  }


  /**
   * Confirmado: `public.tb_calendario_vacinal` liga imunobiológico + dose
   * (`tb_imunobiologico`/`tb_dose_imunobiologico`) com ordem de exibição
   * (`nu_ordem_imunobiologico`/`nu_ordem_dose`), e `tb_regra_vacinal_estrategia`
   * liga essa mesma dupla a uma faixa etária (`tb_faixa_etaria_vacinacao`,
   * que já vem em dias desde o nascimento — `nu_dias_inicio`). Uma dupla
   * imunobiológico+dose pode ter mais de uma regra (estratégias diferentes,
   * ex. rotina vs. campanha) — o DISTINCT ON pega a de menor
   * `nu_dias_inicio` como referência.
   */
  async findVaccinationCalendar(): Promise<VaccinationCalendarSlot[]> {
    const rows = await this.pool.query<{
      immunobiologic_id: string;
      immunobiologic_name: string;
      dose_id: string;
      dose_label: string;
      age_start_days: number | null;
    }>(
      `SELECT immunobiologic_id, immunobiologic_name, dose_id, dose_label, age_start_days
       FROM (
         SELECT DISTINCT ON (cal.co_imunobiologico, cal.co_dose_imunobiologico)
           cal.co_imunobiologico::text AS immunobiologic_id,
           imuno.no_imunobiologico AS immunobiologic_name,
           cal.co_dose_imunobiologico::text AS dose_id,
           dose.no_dose_imunobiologico AS dose_label,
           cal.nu_ordem_imunobiologico,
           cal.nu_ordem_dose,
           fx.nu_dias_inicio AS age_start_days
         FROM public.tb_calendario_vacinal cal
         INNER JOIN public.tb_imunobiologico imuno ON imuno.co_imunobiologico = cal.co_imunobiologico
         INNER JOIN public.tb_dose_imunobiologico dose ON dose.co_dose_imunobiologico = cal.co_dose_imunobiologico
         LEFT JOIN public.tb_regra_vacinal_estrategia regra
           ON regra.co_imunobiologico = cal.co_imunobiologico AND regra.co_dose_imunobiologico = cal.co_dose_imunobiologico
         LEFT JOIN public.tb_faixa_etaria_vacinacao fx ON fx.co_faixa_etaria_vacinacao = regra.co_faixa_etaria_vacinacao
         WHERE imuno.st_ativo = 1
         ORDER BY cal.co_imunobiologico, cal.co_dose_imunobiologico, fx.nu_dias_inicio ASC NULLS LAST
       ) ranked
       ORDER BY nu_ordem_imunobiologico, nu_ordem_dose`,
    );

    return rows.map((row) => ({
      immunobiologicId: row.immunobiologic_id,
      immunobiologicName: row.immunobiologic_name,
      doseId: row.dose_id,
      doseLabel: row.dose_label,
      ageStartDays: row.age_start_days,
    }));
  }

  /**
   * Confirmado: `public.tb_registro_vacinacao` (uma linha por dose
   * aplicada, com `co_imunobiologico`/`co_dose_imunobiologico` — os mesmos
   * códigos do calendário) liga a `tb_vacinacao` (a visita de vacinação,
   * com `co_prontuario` e `co_atend_prof` diretos). Unidade/profissional
   * seguem o mesmo caminho já confirmado em findAttendanceRows
   * (`tb_atend_prof` → `tb_atend`/`tb_lotacao`/`tb_prof`).
   */
  async findAdministeredVaccines(patientId: string): Promise<AdministeredVaccine[]> {
    const rows = await this.pool.query<{
      immunobiologic_id: string | null;
      immunobiologic_name: string | null;
      dose_id: string | null;
      dose_label: string | null;
      administered_at: string;
      health_unit_name: string | null;
      professional_name: string | null;
    }>(
      `SELECT reg.co_imunobiologico::text AS immunobiologic_id, imuno.no_imunobiologico AS immunobiologic_name,
              reg.co_dose_imunobiologico::text AS dose_id, dose.no_dose_imunobiologico AS dose_label,
              reg.dt_aplicacao AS administered_at,
              us.no_unidade_saude AS health_unit_name, prof.no_civil_profissional AS professional_name
       FROM public.tb_registro_vacinacao reg
       INNER JOIN public.tb_vacinacao v ON v.co_seq_vacinacao = reg.co_vacinacao
       INNER JOIN public.tb_prontuario pront ON pront.co_seq_prontuario = v.co_prontuario
       LEFT JOIN public.tb_imunobiologico imuno ON imuno.co_imunobiologico = reg.co_imunobiologico
       LEFT JOIN public.tb_dose_imunobiologico dose ON dose.co_dose_imunobiologico = reg.co_dose_imunobiologico
       LEFT JOIN public.tb_atend_prof ap ON ap.co_seq_atend_prof = v.co_atend_prof
       LEFT JOIN public.tb_atend a ON a.co_seq_atend = ap.co_atend
       LEFT JOIN public.tb_unidade_saude us ON us.co_seq_unidade_saude = a.co_unidade_saude
       LEFT JOIN public.tb_lotacao l ON l.co_ator_papel = ap.co_lotacao
       LEFT JOIN public.tb_prof prof ON prof.co_seq_prof = l.co_prof
       WHERE pront.co_cidadao = $1 AND reg.dt_aplicacao IS NOT NULL
       ORDER BY reg.dt_aplicacao ASC
       LIMIT 500`,
      [patientId],
    );

    return rows.map((row) => ({
      immunobiologicId: row.immunobiologic_id,
      immunobiologicName: row.immunobiologic_name ?? "Imunobiológico não identificado",
      doseId: row.dose_id,
      doseLabel: row.dose_label,
      administeredAt: row.administered_at,
      healthUnitName: row.health_unit_name,
      professionalName: row.professional_name,
    }));
  }

  /**
   * ATENÇÃO(verificar colunas): escrito com base no schema público padrão
   * do e-SUS PEC (`public.tb_cidadao`), mas cada instalação pode ter
   * customizações. Confirme os nomes de coluna antes de considerar isso
   * definitivo — em especial `nu_telefone_celular`/`nu_telefone_contato`
   * (o nome pode variar) e se `ds_email` de fato existe nesta instalação.
   *
   * Compara só os últimos 11 dígitos dos dois lados — mesmo motivo do
   * Sistema IS (ver `SistemaIsRepository.findIdentityCandidatesByContact`):
   * telefone às vezes salvo com DDI, paciente digita sem.
   */
  async findIdentityCandidatesByContact(contact: string): Promise<IdentityCandidate[]> {
    const digits = contact.replace(/\D/g, "");
    const isEmail = contact.includes("@");

    const rows = await this.pool.query<{ co_seq_cidadao: string; no_cidadao: string }>(
      isEmail
        ? `SELECT co_seq_cidadao::text AS co_seq_cidadao, no_cidadao FROM public.tb_cidadao WHERE lower(ds_email) = lower($1) AND st_ativo = 1`
        : `SELECT co_seq_cidadao::text AS co_seq_cidadao, no_cidadao FROM public.tb_cidadao
           WHERE st_ativo = 1 AND (
             RIGHT(regexp_replace(coalesce(nu_telefone_celular, ''), '\\D', '', 'g'), 11) = RIGHT($1, 11)
             OR RIGHT(regexp_replace(coalesce(nu_telefone_contato, ''), '\\D', '', 'g'), 11) = RIGHT($1, 11)
           )`,
      [isEmail ? contact : digits],
    );

    return rows.map((r) => ({ sourcePatientId: r.co_seq_cidadao, name: r.no_cidadao }));
  }

  /** ATENÇÃO(verificar colunas): ver observação em findIdentityCandidatesByContact. */
  async getIdentityProfile(sourcePatientId: string): Promise<IdentityProfile | null> {
    const rows = await this.pool.query<{
      co_seq_cidadao: string;
      no_cidadao: string;
      no_mae: string | null;
      no_pai: string | null;
      dt_nascimento: string | null;
      nu_cpf: string | null;
      nu_telefone_celular: string | null;
      nu_telefone_contato: string | null;
      ds_email: string | null;
    }>(
      `SELECT co_seq_cidadao::text AS co_seq_cidadao, no_cidadao, no_mae, no_pai, dt_nascimento, nu_cpf,
              nu_telefone_celular, nu_telefone_contato, ds_email
       FROM public.tb_cidadao WHERE co_seq_cidadao = $1`,
      [sourcePatientId],
    );

    const row = rows[0];
    if (!row) return null;

    return {
      sourcePatientId: row.co_seq_cidadao,
      name: row.no_cidadao,
      motherName: row.no_mae,
      fatherName: row.no_pai,
      birthDate: row.dt_nascimento,
      // TODO(db-mapping): cidade de nascimento normalmente fica em
      // co_municipio_nascimento (FK para tabela de municípios do IBGE) —
      // precisa de um JOIN para trazer o nome. Confirmar tabela/coluna.
      birthCity: null,
      cpf: row.nu_cpf,
      // TODO(db-mapping): rua/bairro geralmente ficam em uma tabela de
      // domicílio ligada por família (tb_domicilio/tb_familia), não direto
      // em tb_cidadao — confirmar o relacionamento antes de implementar.
      streets: [],
      neighborhoods: [],
      mobilePhones: [row.nu_telefone_celular, row.nu_telefone_contato].filter((v): v is string => !!v),
      emails: row.ds_email ? [row.ds_email] : [],
    };
  }

  /**
   * Cruza um CPF (vindo de qualquer uma das duas bases) com o cadastro do
   * cidadão no e-SUS PEC. Usado quando o paciente logado está vinculado ao
   * Sistema IS, mas um dado só existe no e-SUS (hoje, só vacinação) — o
   * cadastro no e-SUS é o mesmo cidadão, só que por outro caminho de busca
   * (não pelo contato usado no primeiro acesso). Compara só dígitos dos
   * dois lados — `nu_cpf` pode estar salvo com ou sem máscara (mesmo
   * motivo do fix de telefone com/sem DDI).
   */
  async findCitizenIdByCpf(cpf: string): Promise<string | null> {
    const digits = cpf.replace(/\D/g, "");
    if (!digits) return null;

    const rows = await this.pool.query<{ co_seq_cidadao: string }>(
      `SELECT co_seq_cidadao::text AS co_seq_cidadao
       FROM public.tb_cidadao
       WHERE st_ativo = 1 AND regexp_replace(coalesce(nu_cpf, ''), '\\D', '', 'g') = $1
       LIMIT 1`,
      [digits],
    );

    return rows[0]?.co_seq_cidadao ?? null;
  }

  /**
   * ATENÇÃO(coluna não confirmada): `nu_cns` segue o mesmo padrão de
   * `nu_telefone_celular`/`nu_cpf` (já confirmados em `tb_cidadao`), mas não
   * consegui confirmar esse nome específico — rede bloqueada pra doc
   * técnica, sem acesso ao código-fonte do PEC. Por isso fica isolado deste
   * método (fora de `getIdentityProfile`, usado no login/questionário) e com
   * try/catch: se o nome da coluna estiver errado, só o número do cartão
   * some da tela de Cartões, o resto do app continua de pé.
   */
  async getPatientCns(sourcePatientId: string): Promise<string | null> {
    try {
      const rows = await this.pool.query<{ nu_cns: string | null }>(
        `SELECT nu_cns FROM public.tb_cidadao WHERE co_seq_cidadao = $1`,
        [sourcePatientId],
      );
      return rows[0]?.nu_cns ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar CNS (coluna não confirmada) do cidadão ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * Mesmo propósito de `findCitizenIdByCpf` (cruzar o cidadão de um vínculo
   * Sistema IS com o cadastro equivalente no e-SUS), usado quando o
   * paciente não tem CPF cadastrado — só CNS (ver `nu_cns`, coluna não
   * confirmada, mesma ressalva de `getPatientCns`; por isso o try/catch
   * aqui também, diferente de `findCitizenIdByCpf` que usa coluna
   * confirmada). Compara só dígitos dos dois lados.
   */
  async findCitizenIdByCns(cns: string): Promise<string | null> {
    const digits = cns.replace(/\D/g, "");
    if (!digits) return null;

    try {
      const rows = await this.pool.query<{ co_seq_cidadao: string }>(
        `SELECT co_seq_cidadao::text AS co_seq_cidadao
         FROM public.tb_cidadao
         WHERE st_ativo = 1 AND regexp_replace(coalesce(nu_cns, ''), '\\D', '', 'g') = $1
         LIMIT 1`,
        [digits],
      );
      return rows[0]?.co_seq_cidadao ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao cruzar CNS (coluna não confirmada) com o e-SUS PEC: ${message}`);
      return null;
    }
  }

  /**
   * Confiança por fonte, depois do DDL real que o cliente passou pras
   * tabelas de medição/alergia/atestado/uso contínuo/problema:
   *  - conditions (auto-relatadas): ainda `tb_cds_cad_individual`, schema
   *    repassado pelo cliente antes desta rodada — inalterado.
   *  - conditions (diagnosticadas): CONFIRMADO via DDL — `tb_problema` +
   *    `tb_problema_evolucao` (não mais o palpite antigo
   *    `tb_antecedente`/`tb_problema_condicao`, que não existe). Ver
   *    `getDiagnosedConditions`.
   *  - measurements: CONFIRMADO via DDL — `tb_medicao`, mas os valores são
   *    `varchar`, não numérico, e pressão arterial vem num campo único
   *    (`nu_medicao_pressao_arterial`, ex. "120x80") em vez de dois campos
   *    separados. Parseado em `parseMeasurementNumber`/`parseBloodPressure`.
   *  - medications (uso contínuo): CONFIRMADO via DDL — `tb_medicamento_uso_continuo`
   *    (a tabela dedicada de "em uso", não mais um filtro por flag numa
   *    tabela de prescrição avulsa). Nome do medicamento via catálogo
   *    `tb_medicamento` (nome da coluna, `no_medicamento`, é chute por
   *    convenção — a tabela e o relacionamento são reais).
   *  - allergies: CONFIRMADO via DDL — `tb_alergia` (ligada por
   *    `co_prontuario`, não por `co_cidadao` direto). Nome da substância:
   *    tenta enriquecer com o catálogo `tb_substancia_espec_alergia` (nome
   *    de tabela real, nome de coluna chutado por convenção), com fallback
   *    pro campo legado `no_substancia_especifica` (esse sim, 100%
   *    confirmado na própria `tb_alergia`) se o catálogo não bater.
   */
  async getHealthSummary(sourcePatientId: string): Promise<HealthSummaryResult> {
    const [selfReported, diagnosed, autoReportedConditions, measurements, medications, allergies] = await Promise.all([
      this.getSelfReportedConditions(sourcePatientId),
      this.getDiagnosedConditions(sourcePatientId),
      this.getAutoReportedHealthConditions(sourcePatientId),
      this.getVitalMeasurements(sourcePatientId),
      this.getMedicationsInUse(sourcePatientId),
      this.getAllergies(sourcePatientId),
    ]);

    if (
      selfReported === null &&
      diagnosed === null &&
      autoReportedConditions === null &&
      measurements === null &&
      medications === null &&
      allergies === null
    ) {
      return {
        available: false,
        conditions: [],
        selfReportedConditions: [],
        medications: [],
        exams: [],
        allergies: [],
        measurements: null,
      };
    }

    const seen = new Set<string>();
    const conditions = [...(selfReported ?? []), ...(diagnosed ?? [])].filter((c) => {
      const key = c.label.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return {
      available: true,
      conditions,
      selfReportedConditions: autoReportedConditions ?? [],
      medications: medications ?? [],
      exams: [],
      allergies: allergies ?? [],
      measurements: measurements ?? null,
    };
  }

  /**
   * Condições auto-relatadas no Cadastro Individual (flags booleanas) —
   * schema repassado pelo cliente, ver ATENÇÃO em `getHealthSummary`.
   * Pega o cadastro mais recente do cidadão (pode haver mais de um ao
   * longo do tempo, ex. recadastramento após mudança de endereço).
   */
  private async getSelfReportedConditions(sourcePatientId: string): Promise<HealthCondition[] | null> {
    try {
      const rows = await this.pool.query<{
        st_hipertensao_arterial: boolean | null;
        st_diabetes: boolean | null;
        st_doenca_cardiaca: boolean | null;
        st_problema_rins: boolean | null;
        st_fumante: boolean | null;
        st_uso_alcool: boolean | null;
      }>(
        `SELECT st_hipertensao_arterial, st_diabetes, st_doenca_cardiaca, st_problema_rins, st_fumante, st_uso_alcool
         FROM public.tb_cds_cad_individual
         WHERE co_cidadao = $1
         ORDER BY dt_cadastro DESC NULLS LAST
         LIMIT 1`,
        [sourcePatientId],
      );

      const row = rows[0];
      if (!row) return [];

      const flags: [boolean | null, string][] = [
        [row.st_hipertensao_arterial, "Hipertensão arterial"],
        [row.st_diabetes, "Diabetes"],
        [row.st_doenca_cardiaca, "Doença cardíaca"],
        [row.st_problema_rins, "Problema nos rins"],
        [row.st_fumante, "Fumante"],
        [row.st_uso_alcool, "Uso de álcool"],
      ];
      return flags
        .filter(([value]) => value === true)
        .map(([, label]) => ({ id: `self-reported:${label}`, label, startedAt: null }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar condições auto-relatadas (tb_cds_cad_individual) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * Condições de saúde autorreferidas — CONFIRMADO via DDL do cliente:
   * `tb_condicoes_saude_auto`, um registro por cidadão (`uk_condicoesauto_cidadao`
   * é UNIQUE em `co_cidadao`, não precisa de ORDER BY/LIMIT como
   * `tb_cds_cad_individual`). Mapeia só as flags de doença/condição
   * (`st_*`) + os três campos de texto livre (`condicao_saude1/2/3`) —
   * deixa de fora, por ora, flags de hábito/situação que não são
   * "condição de saúde" propriamente (fumante, uso de álcool/drogas,
   * gestante, acamado, atendimento domiciliar, internação recente,
   * plantas medicinais): dá pra mapear depois se fizer sentido numa seção
   * própria. Resultado mantido separado de `conditions` (ver
   * `getHealthSummary`) — cada item aqui ganha o badge "Auto referido" no
   * app.
   */
  private async getAutoReportedHealthConditions(sourcePatientId: string): Promise<HealthCondition[] | null> {
    try {
      const rows = await this.pool.query<{
        st_hipertensao_arterial: number | null;
        st_diabetes: number | null;
        st_cancer: number | null;
        st_derrame: number | null;
        st_infarto: number | null;
        st_hanseniase: number | null;
        st_tuberculose: number | null;
        st_doenca_cardiaca: number | null;
        st_problema_rins: number | null;
        st_doenca_respiratoria: number | null;
        st_problema_saude_mental: number | null;
        condicao_saude1: string | null;
        condicao_saude2: string | null;
        condicao_saude3: string | null;
      }>(
        `SELECT st_hipertensao_arterial, st_diabetes, st_cancer, st_derrame, st_infarto, st_hanseniase,
                st_tuberculose, st_doenca_cardiaca, st_problema_rins, st_doenca_respiratoria,
                st_problema_saude_mental, condicao_saude1, condicao_saude2, condicao_saude3
         FROM public.tb_condicoes_saude_auto
         WHERE co_cidadao = $1
         LIMIT 1`,
        [sourcePatientId],
      );

      const row = rows[0];
      if (!row) return [];

      const flags: [number | null, string][] = [
        [row.st_hipertensao_arterial, "Hipertensão arterial"],
        [row.st_diabetes, "Diabetes"],
        [row.st_cancer, "Câncer"],
        [row.st_derrame, "Derrame"],
        [row.st_infarto, "Infarto"],
        [row.st_hanseniase, "Hanseníase"],
        [row.st_tuberculose, "Tuberculose"],
        [row.st_doenca_cardiaca, "Doença cardíaca"],
        [row.st_problema_rins, "Problema nos rins"],
        [row.st_doenca_respiratoria, "Doença respiratória"],
        [row.st_problema_saude_mental, "Problema de saúde mental"],
      ];
      const conditions = flags
        .filter(([value]) => value === 1)
        .map(([, label]) => ({ id: `auto-reported:${label}`, label, startedAt: null }));

      [row.condicao_saude1, row.condicao_saude2, row.condicao_saude3].forEach((text, index) => {
        if (text?.trim()) {
          conditions.push({ id: `auto-reported:livre-${index + 1}`, label: text.trim(), startedAt: null });
        }
      });

      return conditions;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar condições autorreferidas (tb_condicoes_saude_auto) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * Problemas/condições diagnosticados em atendimento (CIAP2) — CONFIRMADO
   * via SELECT real do cliente, que corrigiu o join de `tb_ciap` que a
   * gente estava chutando errado: o PK de `tb_ciap` é `co_seq_ciap`, e
   * `co_ciap` é o CÓDIGO (ex. "K86"), não o PK — `tb_problema.co_ciap`
   * referencia `tb_ciap.co_seq_ciap`. O join antigo (`tb_ciap.co_ciap =
   * tb_problema.co_ciap`) nunca batia, então todo problema codificado só
   * em CIAP (sem CID-10) ficava de fora da seção silenciosamente.
   *
   * Classifica pelo código CIAP numa lista fechada de 15 códigos
   * confirmada pelo cliente (ver `classifyDiagnosedCondition`) — rótulo
   * padronizado (ex. "Hipertensão"), não mais o texto cru do catálogo
   * CID-10/CIAP. Diagnóstico fora dessa lista (outro CIAP, só CID-10, ou
   * só `ds_outro`) não entra nesta seção por ora — o pedido do cliente foi
   * especificamente mapear esses 15 códigos.
   *
   * `tb_problema_evolucao` (via `co_ultimo_problema_evolucao`) continua
   * dando a data real de início (`dt_inicio_problema`, já confirmada
   * antes) — não fazia parte do SELECT do cliente (focado em
   * classificação/contagem), mas mantida aqui por já funcionar.
   */
  private async getDiagnosedConditions(sourcePatientId: string): Promise<HealthCondition[] | null> {
    try {
      const rows = await this.pool.query<{
        co_seq_problema: string;
        co_ciap: string | null;
        dt_inicio_problema: string | null;
      }>(
        `SELECT pr.co_seq_problema::text AS co_seq_problema, ci.co_ciap, ev.dt_inicio_problema
         FROM public.tb_problema pr
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = pr.co_prontuario
         LEFT JOIN public.tb_ciap ci ON ci.co_seq_ciap = pr.co_ciap
         LEFT JOIN public.tb_problema_evolucao ev ON ev.co_seq_problema_evolucao = pr.co_ultimo_problema_evolucao
         WHERE p.co_cidadao = $1
           AND UPPER(TRIM(ci.co_ciap)) IN ('K86','K87','T90','K77','K74','K84','K90','K75','R96','R95','R99','U99','A79','A70','A78')`,
        [sourcePatientId],
      );

      return rows
        .map((row) => ({ ...row, label: classifyDiagnosedCondition(row.co_ciap) }))
        .filter((row): row is typeof row & { label: string } => !!row.label)
        .map((row) => ({ id: `diagnosed:${row.co_seq_problema}`, label: row.label, startedAt: row.dt_inicio_problema }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar condições diagnosticadas (tb_problema/tb_ciap) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * Formata uma data (date/timestamp do Postgres) como dd/mm/aaaa — usado
   * só pra montar texto livre (ex. `DocumentContent.text` da receita),
   * onde o valor já sai pronto pra exibir; campos estruturados continuam
   * em ISO pro frontend formatar.
   */
  private formatBrDate(raw: string | null): string | null {
    if (!raw) return null;
    return new Date(raw).toLocaleDateString("pt-BR");
  }

  /**
   * Converte um valor de medição do e-SUS pra número — os campos de
   * `tb_medicao` são todos `varchar` (não numérico), e a instalação
   * brasileira normalmente usa vírgula como separador decimal.
   */
  private parseMeasurementNumber(raw: string | null | undefined): number | null {
    if (!raw) return null;
    const value = Number(raw.trim().replace(",", "."));
    return Number.isFinite(value) ? value : null;
  }

  /**
   * `tb_medicao.nu_medicao_pressao_arterial` guarda sistólica e diastólica
   * juntas num único campo de texto (ex. "120x80" ou "120/80") em vez de
   * duas colunas — separa nos dois números que `VitalMeasurements` espera.
   */
  private parseBloodPressure(raw: string | null): { systolic: number | null; diastolic: number | null } {
    const match = raw?.trim().match(/(\d+[.,]?\d*)\s*[xX/]\s*(\d+[.,]?\d*)/);
    if (!match) return { systolic: null, diastolic: null };
    return {
      systolic: this.parseMeasurementNumber(match[1]),
      diastolic: this.parseMeasurementNumber(match[2]),
    };
  }

  /**
   * CONFIRMADO via DDL: `tb_medicao`, ligada por `co_atend_prof` (mesmo
   * caminho até `tb_prontuario` usado no resto da base). Data real da
   * medição é `dt_medicao` (direto na própria tabela, mais preciso que a
   * data do atendimento). Pega a medição mais recente do cidadão.
   */
  private async getVitalMeasurements(sourcePatientId: string): Promise<VitalMeasurements | null> {
    try {
      const rows = await this.pool.query<{
        dt_medicao: string;
        nu_medicao_peso: string | null;
        nu_medicao_altura: string | null;
        nu_medicao_pressao_arterial: string | null;
        nu_medicao_frequencia_cardiaca: string | null;
        nu_medicao_temperatura: string | null;
        nu_medicao_saturacao_o2: string | null;
        nu_medicao_glicemia: string | null;
      }>(
        `SELECT m.dt_medicao, m.nu_medicao_peso, m.nu_medicao_altura, m.nu_medicao_pressao_arterial,
                m.nu_medicao_frequencia_cardiaca, m.nu_medicao_temperatura, m.nu_medicao_saturacao_o2, m.nu_medicao_glicemia
         FROM public.tb_medicao m
         INNER JOIN public.tb_atend_prof ap ON ap.co_seq_atend_prof = m.co_atend_prof
         INNER JOIN public.tb_atend a ON a.co_seq_atend = ap.co_atend
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = a.co_prontuario
         WHERE p.co_cidadao = $1
         ORDER BY m.dt_medicao DESC NULLS LAST
         LIMIT 1`,
        [sourcePatientId],
      );

      const row = rows[0];
      if (!row) return null;
      const bloodPressure = this.parseBloodPressure(row.nu_medicao_pressao_arterial);
      return {
        measuredAt: row.dt_medicao,
        weightKg: this.parseMeasurementNumber(row.nu_medicao_peso),
        heightCm: this.parseMeasurementNumber(row.nu_medicao_altura),
        bloodPressureSystolic: bloodPressure.systolic,
        bloodPressureDiastolic: bloodPressure.diastolic,
        heartRate: this.parseMeasurementNumber(row.nu_medicao_frequencia_cardiaca),
        temperature: this.parseMeasurementNumber(row.nu_medicao_temperatura),
        oxygenSaturation: this.parseMeasurementNumber(row.nu_medicao_saturacao_o2),
        capillaryGlucose: this.parseMeasurementNumber(row.nu_medicao_glicemia),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar medições (tb_medicao) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * CONFIRMADO via DDL real (cliente passou a definição completa de
   * `tb_medicamento_uso_continuo`, incluindo as 3 FKs e a constraint
   * `uk_medcmntusocntn_medcmntprntr` — UNIQUE em (co_medicamento,
   * co_prontuario), ou seja, no máximo uma linha por medicamento por
   * prontuário, sem risco de duplicata na lista): uma linha por
   * medicamento em uso do cidadão, ligada direto a `tb_prontuario` via
   * `co_prontuario` (não precisa passar por atendimento), com
   * `co_ultima_receita_medicamento` apontando pra prescrição mais recente
   * desse ciclo (de onde vem a posologia). O join em si (co_prontuario,
   * co_medicamento, co_ultima_receita_medicamento) está 100% confirmado.
   * `tb_medicamento` — CONFIRMADO via DDL real: BUG REAL já visto em
   * produção (mesmo bug de `findPrescriptionDocuments`), os nomes
   * chutados antes (`co_medicamento` como PK, `no_medicamento` como
   * rótulo) estavam errados e quebravam a query inteira. PK real é
   * `co_seq_medicamento`; sem coluna de nome única, o rótulo é composto
   * de `no_principio_ativo` + `ds_concentracao` + `ds_unidade_fornecimento`
   * (mesma lógica de `buildPrescriptionMedicationItem`).
   * `tb_receita_medicamento.no_posologia`/`ds_dose`/`co_seq_receita_medicamento`
   * continuam confirmados (mesmo DDL já usado em `findPrescriptionDocuments`).
   */
  private async getMedicationsInUse(sourcePatientId: string): Promise<ContinuousMedication[] | null> {
    try {
      const rows = await this.pool.query<{
        co_seq_medicament_uso_continuo: string;
        no_principio_ativo: string | null;
        ds_concentracao: string | null;
        ds_unidade_fornecimento: string | null;
        no_posologia: string | null;
        ds_dose: string | null;
      }>(
        `SELECT tuc.co_seq_medicament_uso_continuo::text AS co_seq_medicament_uso_continuo,
                med.no_principio_ativo, med.ds_concentracao, med.ds_unidade_fornecimento,
                r.no_posologia, r.ds_dose
         FROM public.tb_medicamento_uso_continuo tuc
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = tuc.co_prontuario
         LEFT JOIN public.tb_medicamento med ON med.co_seq_medicamento = tuc.co_medicamento
         LEFT JOIN public.tb_receita_medicamento r ON r.co_seq_receita_medicamento = tuc.co_ultima_receita_medicamento
         WHERE p.co_cidadao = $1`,
        [sourcePatientId],
      );

      return rows
        .filter((row) => row.no_principio_ativo)
        .map((row) => {
          let name = row.no_principio_ativo as string;
          if (row.ds_concentracao) name += ` ${row.ds_concentracao}`;
          if (row.ds_unidade_fornecimento) name += ` (${row.ds_unidade_fornecimento})`;
          return {
            id: `medication:${row.co_seq_medicament_uso_continuo}`,
            name,
            dosage: row.no_posologia ?? row.ds_dose,
          };
        });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar medicamentos de uso contínuo (tb_medicamento_uso_continuo) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * CONFIRMADO via DDL: `tb_alergia` ligada por `co_prontuario` (não por
   * `co_cidadao` direto). O nome da substância pode vir de dois lugares —
   * `no_substancia_especifica` é um campo legado direto na própria tabela
   * (mantido só pra registros antigos, mas 100% real), ou, pra registros
   * novos, `co_substancia_especifica` aponta pro catálogo estruturado
   * `tb_substancia_espec_alergia` (tabela real, nome da coluna de rótulo
   * chutado por convenção). O tipo de reação vem da evolução mais recente
   * (`co_ultima_alergia_evolucao` → `tb_alergia_evolucao` →
   * `tb_tipo_reacao_alergia`, mesmo padrão de chute).
   *
   * Duas tentativas em cascata: 1) com os catálogos (mais rico, nomes de
   * coluna chutados); 2) só o campo legado direto em `tb_alergia` (garantido
   * — se isso também vier vazio pra registros novos, é porque a
   * instalação não populou mais o campo legado, não um erro de query).
   */
  private async getAllergies(sourcePatientId: string): Promise<AllergyEntry[] | null> {
    try {
      const rows = await this.pool.query<{
        co_seq_alergia: string;
        substancia: string | null;
        reacao: string | null;
      }>(
        `SELECT al.co_seq_alergia::text AS co_seq_alergia,
                COALESCE(sub.no_substancia_espec_alergia, al.no_substancia_especifica) AS substancia,
                tr.no_tipo_reacao_alergia AS reacao
         FROM public.tb_alergia al
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = al.co_prontuario
         LEFT JOIN public.tb_substancia_espec_alergia sub ON sub.co_substancia_espec_alergia = al.co_substancia_especifica
         LEFT JOIN public.tb_alergia_evolucao ev ON ev.co_seq_alergia_evolucao = al.co_ultima_alergia_evolucao
         LEFT JOIN public.tb_tipo_reacao_alergia tr ON tr.co_tipo_reacao_alergia = ev.co_tipo_reacao_alergia
         WHERE p.co_cidadao = $1`,
        [sourcePatientId],
      );
      return rows
        .filter((row) => row.substancia)
        .map((row) => ({
          id: `allergy:${row.co_seq_alergia}`,
          label: row.reacao ? `${row.substancia} — ${row.reacao}` : (row.substancia as string),
        }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar alergias com catálogo (tb_substancia_espec_alergia/tb_tipo_reacao_alergia, coluna não confirmada) — tentando só o campo legado: ${message}`);
    }

    try {
      const rows = await this.pool.query<{ co_seq_alergia: string; no_substancia_especifica: string | null }>(
        `SELECT al.co_seq_alergia::text AS co_seq_alergia, al.no_substancia_especifica
         FROM public.tb_alergia al
         INNER JOIN public.tb_prontuario p ON p.co_seq_prontuario = al.co_prontuario
         WHERE p.co_cidadao = $1`,
        [sourcePatientId],
      );
      return rows
        .filter((row) => row.no_substancia_especifica)
        .map((row) => ({ id: `allergy:${row.co_seq_alergia}`, label: row.no_substancia_especifica as string }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar alergias (tb_alergia) de ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  async onModuleDestroy() {
    await this.pool.close();
  }
}

/** Formata um valor numérico de resultado de exame (ex. `vl_colesterol_hdl`) no padrão pt-BR, sem casas decimais supérfluas. */
function formatExamValue(value: number): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}
