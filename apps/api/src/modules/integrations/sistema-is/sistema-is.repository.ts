import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { getSistemaIsConnectionConfig, type Env } from "@rede-is/config";
import type { Appointment, Attendance, Document, HealthUnit, Patient } from "@rede-is/shared-types";
import { ENV } from "../../../common/env/env.module";
import { ReadOnlyPool } from "../../../common/database/read-only-pool";
import {
  classifyAppointmentType,
  classifyAttendanceCategory,
  classifyAttendanceType,
} from "../../../common/utils/attendance-classification";
import { classifyHealthUnitKind, classifyHealthUnitType } from "../../../common/utils/health-unit-classification";
import type {
  HealthSummaryResult,
  IdentityCandidate,
  IdentityProfile,
  PatientSourceRepository,
} from "../../../common/database/patient-source-repository.interface";

/** Converte uma coordenada que pode vir como texto ou número do Postgres — ver `findHealthUnits`. */
function parseCoordinate(raw: string | null): number | null {
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * Situação do paciente: o campo `cdg_paciente.ativo` foi descontinuado no
 * Sistema IS. O controle agora é `fksituacaopaciente`, e paciente ativo é o
 * código 1 (informado pelo time do IS). Os `ativo` que continuam nas
 * consultas são de outras tabelas (contato, atendimento, unidade).
 */
const PATIENT_ACTIVE_SITUATION = 1;

/**
 * Repositório somente-leitura do Sistema IS.
 *
 * `sotech.cdg_paciente` (nome, CPF, CNS, nascimento, mãe, pai, endereço,
 * bairro via `sotech.tbn_bairro`, naturalidade via `sotech.tbn_municipio`),
 * `sotech.cdg_contato` (telefone/e-mail, ligado por `fkpaciente`) e
 * `sotech.ate_atendimento` (histórico de atendimentos, incl. internações)
 * mapeados a partir do DDL real das tabelas e de queries reais de um
 * projeto de BI do mesmo cliente que já usa essa base em produção.
 * `findPatientByCpf`, `findDocumentsByPatient`, `findHealthUnits` etc.
 * continuam placeholders — mapear cada um conforme for confirmado,
 * mantendo sempre `SELECT` puro e parâmetros bindados.
 */
@Injectable()
export class SistemaIsRepository implements PatientSourceRepository, OnModuleDestroy {
  private readonly logger = new Logger(SistemaIsRepository.name);
  private readonly pool: ReadOnlyPool;

  constructor(@Inject(ENV) env: Env) {
    this.pool = new ReadOnlyPool(getSistemaIsConnectionConfig(env));
  }

  async findPatientByCpf(_cpf: string): Promise<Patient | null> {
    // TODO(db-mapping): SELECT ... FROM <tabela_paciente> WHERE cpf = $1
    throw new Error("TODO(db-mapping): mapear tabela de pacientes do Sistema IS");
  }

  async findPatientByContact(_contact: string): Promise<Patient | null> {
    // TODO(db-mapping): buscar por telefone/e-mail cadastrado
    throw new Error("TODO(db-mapping): mapear busca de paciente por contato no Sistema IS");
  }

  /**
   * ATENÇÃO(sem dado de agenda futura): mesma observação do
   * EsusPecRepository — não há, na referência disponível, tabela de
   * agendamento futuro do Sistema IS mapeada. Diferente do e-SUS PEC (que é
   * open-source), o Sistema IS é proprietário e não tem documentação
   * técnica pública pra pesquisar — precisa que o cliente confirme a
   * tabela real (mesmo padrão usado pra `cdg_paciente`/`cdg_contato`: DDL
   * ou um `information_schema.columns` filtrando por "agenda"). Devolve o
   * histórico de atendimentos já realizados com status "completed"
   * enquanto isso não é mapeado.
   */
  async findAppointmentsByPatient(patientId: string): Promise<Appointment[]> {
    const rows = await this.findAttendanceRows(patientId);
    return rows.map((row) => ({
      id: row.pkatendimento,
      patientId,
      professionalName: row.interveniente,
      specialty: row.especialidade,
      scheduledAt: row.dataentrada,
      status: "completed" as const,
      type: classifyAppointmentType(row.tipoatendimento),
      healthUnitId: row.fkunidadesaude,
      healthUnitName: row.unidadesaude,
      healthUnitKind: classifyHealthUnitKind(row.unidadesaude),
      typeLabel: row.tipoatendimento,
      professionals: [{ startedAt: row.dataentrada, name: row.interveniente, cbo: row.especialidade }],
      sourceSystem: "sistema-is" as const,
      sources: ["sistema-is" as const],
      documents: [],
    }));
  }

  /**
   * Confirmado contra uma query real em produção (mesma referência de
   * getIdentityProfile) — `sotech.ate_atendimento` + `cdg_unidadesaude` +
   * `tbn_especialidade` + `cdg_interveniente` + `tbl_tipoatendimento`.
   * Inclui internações (fktipoatendimento = 2) junto com os demais tipos de
   * atendimento — são atendimentos de verdade, fazem parte do histórico.
   * `diagnosis`/`prescription` ficam null: `ate_atendimento` tem
   * `fkcidprincipal`/`fkcidsecundario`, mas a tabela de CID
   * (`sotech.tbn_cid`) não teve sua coluna de descrição confirmada ainda.
   */
  async findAttendancesByPatient(patientId: string): Promise<Attendance[]> {
    const rows = await this.findAttendanceRows(patientId);
    return rows.map((row) => ({
      id: row.pkatendimento,
      patientId,
      professionalName: row.interveniente,
      specialty: row.especialidade,
      occurredAt: row.dataentrada,
      diagnosis: null,
      ciap2: null,
      prescription: null,
      healthUnitId: row.fkunidadesaude,
      // Nome via `cdg_unidadesaude` (pkunidadesaude/unidadesaude, as mesmas
      // colunas de findHealthUnits).
      healthUnitName: row.unidadesaude,
      healthUnitKind: classifyHealthUnitKind(row.unidadesaude),
      typeLabel: row.tipoatendimento,
      category: classifyAttendanceCategory(row.tipoatendimento),
      type: classifyAttendanceType(row.tipoatendimento),
      // O Sistema IS tem um profissional por atendimento e não tem CBO
      // mapeado — vai a especialidade no lugar.
      professionals: [{ startedAt: row.dataentrada, name: row.interveniente, cbo: row.especialidade }],
      sourceSystem: "sistema-is" as const,
      sources: ["sistema-is" as const],
      documents: [],
    }));
  }

  private async findAttendanceRows(patientId: string): Promise<
    {
      pkatendimento: string;
      dataentrada: string;
      fkunidadesaude: string | null;
      unidadesaude: string | null;
      interveniente: string | null;
      especialidade: string | null;
      tipoatendimento: string | null;
    }[]
  > {
    return this.pool.query(
      `SELECT a.pkatendimento::text AS pkatendimento, a.dataentrada, a.fkunidadesaude::text AS fkunidadesaude,
              us.unidadesaude, prof.interveniente, esp.especialidade, ta.tipoatendimento
       FROM sotech.ate_atendimento a
       LEFT JOIN sotech.cdg_unidadesaude us ON us.pkunidadesaude = a.fkunidadesaude
       LEFT JOIN sotech.tbn_especialidade esp ON esp.pkespecialidade = a.fkespecialidade
       LEFT JOIN sotech.cdg_interveniente prof ON prof.pkinterveniente = a.fkprofissionalatendimento
       LEFT JOIN sotech.tbl_tipoatendimento ta ON ta.pktipoatendimento = a.fktipoatendimento
       WHERE a.fkpaciente = $1 AND coalesce(a.ativo, true) = true
       ORDER BY a.dataentrada DESC NULLS LAST
       LIMIT 200`,
      [patientId],
    );
  }

  async findDocumentsByPatient(_patientId: string): Promise<Document[]> {
    // TODO(db-mapping): SELECT ... FROM <tabela_documentos> WHERE paciente_id = $1
    return [];
  }

  /**
   * CONFIRMADO via dados reais de `sotech.cdg_unidadesaude` (o cliente
   * mandou um dump de INSERTs da tabela real). `unidadesaude` é o nome,
   * `endereco`/`numero`/`complemento` montam o endereço, `telefone1`/
   * `telefone2` o telefone. `latitude`/`longitude` vieram nulas em todos os
   * registros de exemplo — não dá pra confirmar o tipo da coluna (texto vs.
   * numérico), por isso o parse é feito em JS (`parseCoordinate`), igual ao
   * padrão já usado pra medições do e-SUS. Sem coluna de tipo de unidade
   * (UBS/hospital/clínica) — classificado por palavra-chave no nome, igual
   * ao e-SUS PEC.
   *
   * Filtro de "só unidades do município" CONFIRMADO pelo cliente: não é por
   * cidade (`fkcidade`) — é por `sotech.cdx_unidadesaude.fkmantenedora`
   * (tabela complementar, uma linha por unidade via `fkunidadesaude`) não
   * ser nulo. `INNER JOIN` já exclui unidade sem linha em `cdx_unidadesaude`
   * nenhuma; o filtro explícito cobre o caso de existir a linha mas com
   * `fkmantenedora` nulo mesmo assim.
   */
  async findHealthUnits(): Promise<HealthUnit[]> {
    const rows = await this.pool.query<{
      pkunidadesaude: string;
      unidadesaude: string;
      endereco: string | null;
      numero: string | null;
      telefone1: string | null;
      telefone2: string | null;
      latitude: string | null;
      longitude: string | null;
      cnes: string | null;
    }>(
      `SELECT u.pkunidadesaude::text AS pkunidadesaude, u.unidadesaude, u.endereco, u.numero,
              u.telefone1, u.telefone2, u.latitude, u.longitude, x.cnes::text AS cnes
       FROM sotech.cdg_unidadesaude u
       INNER JOIN sotech.cdx_unidadesaude x ON x.fkunidadesaude = u.pkunidadesaude
       WHERE u.ativo = true AND x.fkmantenedora IS NOT NULL
       ORDER BY u.unidadesaude`,
    );

    return rows.map((row) => ({
      id: row.pkunidadesaude,
      name: row.unidadesaude,
      type: classifyHealthUnitType(row.unidadesaude),
      address: row.endereco ? [row.endereco, row.numero].filter(Boolean).join(", ") : null,
      phone: row.telefone1 ?? row.telefone2,
      specialties: [],
      openingHours: null,
      latitude: parseCoordinate(row.latitude),
      longitude: parseCoordinate(row.longitude),
      kind: classifyHealthUnitKind(row.unidadesaude),
      cnes: row.cnes ? row.cnes.replace(/\D/g, "") : null,
      sourceSystem: "sistema-is" as const,
      sources: ["sistema-is" as const],
      queue: null,
    }));
  }

  /**
   * `sotech.cdg_paciente` não tem coluna de contato — fica em
   * `sotech.cdg_contato` (confirmado pelo DDL real: `fkpaciente` indexado,
   * FK para `cdg_paciente.pkpaciente`, com `celular1`/`celular2`/`email` e
   * flag `ativo`). A mesma tabela também guarda contato de
   * `cdg_interveniente` (profissionais) via `fkinterveniente` — por isso o
   * filtro `fkpaciente IS NOT NULL`, para nunca casar contato de um
   * profissional com uma busca de paciente.
   *
   * Compara só os últimos 11 dígitos (DDD + número) dos dois lados —
   * `celular1`/`celular2` às vezes vêm com DDI ("+5585999360010") e o
   * paciente normalmente digita sem ("85999360010"); comparar o número
   * inteiro deixava de achar o cadastro sempre que o DDI estava salvo.
   * `RIGHT` com um número maior que o tamanho da string devolve a string
   * inteira, então fixo/sem o 9º dígito (10 dígitos) continua funcionando.
   */
  async findIdentityCandidatesByContact(contact: string): Promise<IdentityCandidate[]> {
    const digits = contact.replace(/\D/g, "");
    const isEmail = contact.includes("@");

    const rows = await this.pool.query<{ pkpaciente: string; paciente: string }>(
      isEmail
        ? `SELECT DISTINCT p.pkpaciente::text AS pkpaciente, p.paciente
           FROM sotech.cdg_contato c
           INNER JOIN sotech.cdg_paciente p ON p.pkpaciente = c.fkpaciente
           WHERE c.ativo = true AND p.fksituacaopaciente = ${PATIENT_ACTIVE_SITUATION} AND c.fkpaciente IS NOT NULL
             AND lower(c.email) = lower($1)`
        : `SELECT DISTINCT p.pkpaciente::text AS pkpaciente, p.paciente
           FROM sotech.cdg_contato c
           INNER JOIN sotech.cdg_paciente p ON p.pkpaciente = c.fkpaciente
           WHERE c.ativo = true AND p.fksituacaopaciente = ${PATIENT_ACTIVE_SITUATION} AND c.fkpaciente IS NOT NULL AND (
             RIGHT(regexp_replace(coalesce(c.celular1, ''), '\\D', '', 'g'), 11) = RIGHT($1, 11)
             OR RIGHT(regexp_replace(coalesce(c.celular2, ''), '\\D', '', 'g'), 11) = RIGHT($1, 11)
           )`,
      [isEmail ? contact : digits],
    );

    return rows.map((r) => ({ sourcePatientId: r.pkpaciente, name: r.paciente }));
  }

  /**
   * Confirmado contra o DDL real de `sotech.cdg_paciente` (create table +
   * comentários de coluna): `mae`/`pai` (nome completo, texto livre),
   * `endereco` (rua/logradouro, texto livre — `numero`/`complemento`/`cep`
   * não são necessários para a pergunta do questionário) e `fknaturalidade`
   * → `sotech.tbn_municipio.pkmunicipio` (confirmado pelo comentário da
   * própria coluna, mesma tabela de `fkcidade`). Telefone/e-mail vêm de
   * `sotech.cdg_contato` (ver findIdentityCandidatesByContact) — agregados
   * via subquery lateral porque um paciente pode ter mais de um registro de
   * contato ativo.
   */
  async getIdentityProfile(sourcePatientId: string): Promise<IdentityProfile | null> {
    const rows = await this.pool.query<{
      pkpaciente: string;
      paciente: string;
      mae: string | null;
      pai: string | null;
      cpf: string | null;
      datanascimento: string | null;
      endereco: string | null;
      bairro: string | null;
      naturalidade: string | null;
      celulares: string[] | null;
      emails: string[] | null;
    }>(
      `SELECT p.pkpaciente::text AS pkpaciente, p.paciente, p.mae, p.pai, p.cpf, p.datanascimento, p.endereco,
              bai.bairro, nat.municipio AS naturalidade,
              cel.celulares, mails.emails
       FROM sotech.cdg_paciente p
       LEFT JOIN sotech.tbn_bairro bai ON bai.pkbairro = p.fkbairro
       LEFT JOIN sotech.tbn_municipio nat ON nat.pkmunicipio = p.fknaturalidade
       LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT v) AS celulares
         FROM sotech.cdg_contato c, LATERAL (VALUES (c.celular1), (c.celular2)) AS t(v)
         WHERE c.fkpaciente = p.pkpaciente AND c.ativo = true AND v IS NOT NULL
       ) cel ON true
       LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT c.email) AS emails
         FROM sotech.cdg_contato c
         WHERE c.fkpaciente = p.pkpaciente AND c.ativo = true AND c.email IS NOT NULL
       ) mails ON true
       WHERE p.pkpaciente = $1`,
      [sourcePatientId],
    );

    const row = rows[0];
    if (!row) return null;

    return {
      sourcePatientId: row.pkpaciente,
      name: row.paciente,
      motherName: row.mae,
      fatherName: row.pai,
      birthDate: row.datanascimento,
      birthCity: row.naturalidade,
      cpf: row.cpf,
      streets: row.endereco ? [row.endereco] : [],
      neighborhoods: row.bairro ? [row.bairro] : [],
      mobilePhones: row.celulares ?? [],
      emails: row.emails ?? [],
    };
  }

  /**
   * ATENÇÃO(coluna não confirmada): não tenho o nome exato da coluna de CNS
   * em `sotech.cdg_paciente` — o comentário no topo deste arquivo registra
   * que o DDL real da tabela tinha uma coluna de CNS (visto em sessão
   * anterior), mas o texto do DDL em si não ficou salvo no repositório.
   * `cns` é o melhor palpite, seguindo o mesmo padrão curto de `cpf` nessa
   * tabela — mas é só palpite. Isolado com try/catch: se o nome estiver
   * errado, só o número do cartão fica ausente na tela de Cartões.
   */
  /**
   * Cadastro do Sistema IS com o CPF informado — usado para juntar ao
   * vínculo do e-SUS PEC os atendimentos que a pessoa tem no Sistema IS
   * (mesma ideia de `EsusPecRepository.findCitizenIdByCpf`, no sentido
   * contrário). `cpf` em `cdg_paciente` é coluna confirmada (getIdentityProfile).
   */
  async findPatientIdByCpf(cpf: string): Promise<string | null> {
    const digits = cpf.replace(/\D/g, "");
    if (!digits) return null;

    const rows = await this.pool.query<{ pkpaciente: string }>(
      `SELECT pkpaciente::text AS pkpaciente
       FROM sotech.cdg_paciente
       WHERE fksituacaopaciente = ${PATIENT_ACTIVE_SITUATION} AND regexp_replace(coalesce(cpf, ''), '\\D', '', 'g') = $1
       LIMIT 1`,
      [digits],
    );
    return rows[0]?.pkpaciente ?? null;
  }

  /** Fallback de `findPatientIdByCpf` por CNS — coluna não confirmada (ver getPatientCns), por isso o try/catch. */
  async findPatientIdByCns(cns: string): Promise<string | null> {
    const digits = cns.replace(/\D/g, "");
    if (!digits) return null;

    try {
      const rows = await this.pool.query<{ pkpaciente: string }>(
        `SELECT pkpaciente::text AS pkpaciente
         FROM sotech.cdg_paciente
         WHERE fksituacaopaciente = ${PATIENT_ACTIVE_SITUATION} AND regexp_replace(coalesce(cns, ''), '\\D', '', 'g') = $1
         LIMIT 1`,
        [digits],
      );
      return rows[0]?.pkpaciente ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao cruzar CNS (coluna não confirmada) com o Sistema IS: ${message}`);
      return null;
    }
  }

  /**
   * CNES de cada unidade (id -> CNES), para reconhecer o mesmo atendimento
   * nas duas bases. O CNES fica em `cdx_unidadesaude.cnes` (conferido no
   * information_schema), ligada por `fkunidadesaude` como em findHealthUnits.
   * Isolada mesmo assim: se falhar, a comparação cai para o nome.
   */
  async getHealthUnitCnesMap(): Promise<Map<string, string>> {
    try {
      const rows = await this.pool.query<{ id: string; cnes: string | null }>(
        `SELECT DISTINCT ON (x.fkunidadesaude) x.fkunidadesaude::text AS id, x.cnes::text AS cnes
         FROM sotech.cdx_unidadesaude x
         WHERE x.cnes IS NOT NULL
         ORDER BY x.fkunidadesaude`,
      );
      return new Map(rows.filter((r) => r.cnes).map((r) => [r.id, r.cnes!.replace(/\D/g, "")]));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar CNES das unidades (cdx_unidadesaude.cnes) no Sistema IS: ${message}`);
      return new Map();
    }
  }

  async getPatientCns(sourcePatientId: string): Promise<string | null> {
    try {
      const rows = await this.pool.query<{ cns: string | null }>(
        `SELECT cns FROM sotech.cdg_paciente WHERE pkpaciente = $1`,
        [sourcePatientId],
      );
      return rows[0]?.cns ?? null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Falha ao buscar CNS (coluna não confirmada) do paciente ${sourcePatientId}: ${message}`);
      return null;
    }
  }

  /**
   * TODO(db-mapping): Sistema IS é proprietário, sem documentação técnica
   * pública — precisa que o cliente confirme se/onde comorbidades,
   * medicamento de uso contínuo e resultado de exame são registrados
   * (mesmo padrão usado pra `cdg_paciente`/`cdg_contato`: DDL ou
   * information_schema.columns).
   */
  async getHealthSummary(_sourcePatientId: string): Promise<HealthSummaryResult> {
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

  async onModuleDestroy() {
    await this.pool.close();
  }
}
