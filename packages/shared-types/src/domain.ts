import { z } from "zod";

/**
 * Tipos de domínio compartilhados entre apps/api, apps/web e apps/mobile.
 *
 * Os dados clínicos/cadastrais (Paciente, Atendimento, Agendamento, Unidade
 * de Saúde, Documento) são *sempre* originados do Sistema IS ou do e-SUS PEC
 * — nunca gravados no banco de controle. Os tipos aqui descrevem o formato
 * já normalizado que a API entrega para os apps, independentemente de qual
 * das duas bases forneceu o dado (ver `sourceSystem`).
 */

export const SourceSystem = z.enum(["sistema-is", "esus-pec"]);
export type SourceSystem = z.infer<typeof SourceSystem>;

export const Patient = z.object({
  id: z.string(),
  name: z.string(),
  cpf: z.string(),
  cns: z.string().nullable(), // Cartão Nacional de Saúde
  birthDate: z.string().nullable(),
  motherName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z
    .object({
      street: z.string().nullable(),
      number: z.string().nullable(),
      neighborhood: z.string().nullable(),
      city: z.string().nullable(),
      state: z.string().nullable(),
      zipCode: z.string().nullable(),
    })
    .nullable(),
  referenceHealthUnitId: z.string().nullable(),
  sourceSystem: SourceSystem,
});
export type Patient = z.infer<typeof Patient>;

export const HealthCard = z.object({
  type: z.enum(["sus", "health-plan"]),
  number: z.string(),
  issuer: z.string().nullable(),
  holderName: z.string(),
  validUntil: z.string().nullable(),
});
export type HealthCard = z.infer<typeof HealthCard>;

export const Appointment = z.object({
  id: z.string(),
  patientId: z.string(),
  professionalName: z.string().nullable(),
  specialty: z.string().nullable(),
  scheduledAt: z.string(), // ISO 8601
  status: z.enum(["scheduled", "completed", "cancelled", "missed"]),
  type: z.enum(["consultation", "exam", "procedure", "vaccination"]),
  healthUnitId: z.string().nullable(),
  /** Nome da unidade, já resolvido (ver Attendance.healthUnitName). */
  healthUnitName: z.string().nullable(),
  /** Tipo da unidade (ícone do card). */
  healthUnitKind: z.lazy(() => HealthUnitKind),
  /** Tipo de atendimento na base de origem, quando houver (o Sistema IS tem; o agendamento do e-SUS não). */
  typeLabel: z.string().nullable(),
  /** Profissional do agendamento, no mesmo formato dos atendimentos (hora, nome e CBO). */
  professionals: z.array(z.lazy(() => AttendanceProfessional)),
  /** Base de origem principal (e-SUS PEC quando o agendamento existe nas duas). */
  sourceSystem: SourceSystem,
  /** Todas as bases onde o agendamento foi encontrado (mesmo dia e unidade). */
  sources: z.array(SourceSystem),
  /** Documentos do atendimento do mesmo dia e unidade. Preenchido só na lista de agendamentos. */
  documents: z.array(z.lazy(() => Document)),
});
export type Appointment = z.infer<typeof Appointment>;

/**
 * Categoria visual do atendimento (ícone + cor do card), derivada por
 * palavra-chave do `typeLabel` — mesma técnica dos outros classificadores
 * desta base (nenhuma das duas bases tem uma coluna fechada em enum pra
 * isso). Cada app mapeia a categoria pro próprio ícone (lucide no web,
 * Ionicons no mobile); a classificação em si mora só aqui pra não
 * duplicar a lista de palavras-chave em três lugares.
 */
export const AttendanceCategory = z.enum([
  "consultation",
  "procedure",
  "homeVisit",
  "prenatal",
  "vaccination",
  "dental",
  "childCare",
  "exam",
  "dressing",
  "group",
  "other",
]);
export type AttendanceCategory = z.infer<typeof AttendanceCategory>;

/**
 * Tipo da unidade de saúde para o ícone do card de atendimento, derivado por
 * palavra-chave do nome da unidade (nenhuma das bases tem coluna de tipo
 * confirmada) — ver classifyHealthUnitKind na API.
 */
export const HealthUnitKind = z.enum([
  "primaryCare", // UBS, UAPS, USF, posto/centro de saúde
  "hospital", // hospital, maternidade
  "emergency", // UPA, pronto-socorro, pronto atendimento
  "caps", // CAPS (atenção psicossocial)
  "specialty", // policlínica, centro de especialidades, ambulatório
  "dental", // CEO (centro de especialidades odontológicas)
  "laboratory",
  "pharmacy",
  "other",
]);
export type HealthUnitKind = z.infer<typeof HealthUnitKind>;

/** Um profissional dentro do atendimento — um atendimento pode ter vários, cada um no seu horário. */
export const AttendanceProfessional = z.object({
  startedAt: z.string().nullable(), // ISO 8601
  name: z.string().nullable(),
  /** CBO (e-SUS PEC) ou especialidade (Sistema IS, que não tem CBO mapeado). */
  cbo: z.string().nullable(),
});
export type AttendanceProfessional = z.infer<typeof AttendanceProfessional>;

export const Attendance = z.object({
  id: z.string(),
  patientId: z.string(),
  professionalName: z.string().nullable(),
  specialty: z.string().nullable(),
  occurredAt: z.string(),
  diagnosis: z.string().nullable(),
  /** Código/descrição CIAP2 da avaliação, quando a base tiver essa classificação separada do CID-10 (ver `diagnosis`). */
  ciap2: z.string().nullable(),
  prescription: z.string().nullable(),
  healthUnitId: z.string().nullable(),
  /** Nome da unidade de saúde, já resolvido — evita o app ter que cruzar `healthUnitId` com a lista de unidades só pra mostrar isso no card. */
  healthUnitName: z.string().nullable(),
  /** Texto original do tipo de atendimento profissional na base de origem (ex. "Consulta programada / Cuidado continuado", "Visita Domiciliar"). `type`/`category` são versões reduzidas, isso aqui é o rótulo completo pra exibir em destaque. */
  typeLabel: z.string().nullable(),
  category: AttendanceCategory,
  type: z.enum(["consultation", "emergency", "routine"]),
  /** Tipo da unidade (ícone do card). */
  healthUnitKind: HealthUnitKind,
  /** Profissionais do atendimento em ordem de horário. `professionalName`/`specialty` continuam com o primeiro, por compatibilidade. */
  professionals: z.array(AttendanceProfessional),
  /** Base de origem principal (e-SUS PEC quando o atendimento existe nas duas). */
  sourceSystem: SourceSystem,
  /** Todas as bases onde o atendimento foi encontrado — duas quando o mesmo atendimento (mesmo dia e unidade) está no e-SUS PEC e no Sistema IS. */
  sources: z.array(SourceSystem),
  /** Documentos (receita, atestado, encaminhamento, exames) emitidos neste atendimento. Preenchido só na lista de atendimentos. */
  documents: z.array(z.lazy(() => Document)),
});
export type Attendance = z.infer<typeof Attendance>;

export const HealthUnit = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["ubs", "hospital", "clinic", "laboratory", "other"]),
  // nullable: nem toda base tem endereço estruturado disponível — melhor
  // omitir na tela do que inventar um texto.
  address: z.string().nullable(),
  phone: z.string().nullable(),
  specialties: z.array(z.string()),
  openingHours: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  /** Tipo da unidade (ícone do card) — mais detalhado que `type`. */
  kind: z.lazy(() => HealthUnitKind),
  cnes: z.string().nullable(),
  /** Base de origem principal (Sistema IS quando a unidade está nas duas: tem endereço e coordenadas). */
  sourceSystem: SourceSystem,
  /** Todas as bases onde a unidade foi encontrada (mesmo CNES). */
  sources: z.array(SourceSystem),
  /** Fila de hoje na unidade, ou null quando não há essa informação (unidade sem e-SUS PEC). */
  queue: z.lazy(() => HealthUnitQueue).nullable(),
});
export type HealthUnit = z.infer<typeof HealthUnit>;

/**
 * Fila do dia na unidade (lista de atendimento do e-SUS PEC, `tb_atend`):
 * quem está aguardando sem classificação de risco ainda (acolhimento /
 * escuta inicial) e quem já passou pelo acolhimento e aguarda a consulta
 * com médico ou enfermeiro.
 */
export const HealthUnitQueue = z.object({
  awaitingTriage: z.number(),
  awaitingConsultation: z.number(),
  updatedAt: z.string(), // ISO 8601
});
export type HealthUnitQueue = z.infer<typeof HealthUnitQueue>;

/**
 * Uma dose da caderneta de vacinação — cruza o calendário vacinal (PNI,
 * fixo por idade) com o que o paciente de fato tomou. `dueDate` é o alvo
 * calculado a partir da data de nascimento; fica `null` quando já
 * administrada (nesse caso o que importa é `administeredAt`).
 */
export const VaccinationCardEntry = z.object({
  id: z.string(),
  immunobiologicName: z.string(),
  doseLabel: z.string(),
  status: z.enum(["administered", "late", "upcoming"]),
  dueDate: z.string().nullable(),
  administeredAt: z.string().nullable(),
  administeredAtHealthUnit: z.string().nullable(),
  administeredByProfessional: z.string().nullable(),
  sourceSystem: SourceSystem,
});
export type VaccinationCardEntry = z.infer<typeof VaccinationCardEntry>;

/**
 * `available: false` quando a base de origem do paciente não tem
 * mapeamento de vacinação ainda (hoje, só e-SUS PEC tem) — diferente de
 * "disponível mas sem nenhuma dose", que é `available: true` com array
 * vazio.
 */
export const VaccinationCardResponse = z.object({
  available: z.boolean(),
  entries: z.array(VaccinationCardEntry),
});
export type VaccinationCardResponse = z.infer<typeof VaccinationCardResponse>;

/**
 * Conteúdo estruturado de um documento clínico (e-SUS PEC não guarda PDF
 * pronto pra atestado/encaminhamento — o "Visualizar atestado" do sistema
 * é montado na hora a partir desses campos). O app monta uma visualização
 * equivalente com o que tiver disponível; campos ausentes simplesmente não
 * aparecem na tela.
 */
/** Um medicamento prescrito numa receita — cada um vira um card próprio na tela, em vez de texto corrido. */
export const PrescriptionMedicationItem = z.object({
  id: z.string(),
  /** Só o princípio ativo — concentração/unidade vêm em `strength`, pra estilizar separado (nome em destaque, resto em tom mais claro). */
  name: z.string(),
  /** Concentração + unidade de fornecimento combinadas, ex. "500 mg (Comprimido)" — null quando a base não tiver nenhuma das duas. */
  strength: z.string().nullable(),
  /** Dose/frequência já formatada pra exibir (ex. "1 comprimido — uma vez ao dia"), ou null se a base não tiver essa informação estruturada nem posologia em texto livre. */
  dose: z.string().nullable(),
  /** Já formatado como "Quantidade: N". */
  quantity: z.string().nullable(),
  /** true quando é uso contínuo — vira badge na UI, em vez de texto em `duration`. */
  continuousUse: z.boolean(),
  /** Período de tratamento ou duração em dias já formatado, uma linha só — null quando for uso contínuo (ver `continuousUse`) ou a base não informar. */
  duration: z.string().nullable(),
  /** Já formatado ("Interrompido em dd/mm/aaaa: motivo") — null quando não foi interrompido. */
  interrupted: z.string().nullable(),
  /** Motivo da prescrição (CID-10 ou CIAP), já formatado como "Motivo: ...". */
  reason: z.string().nullable(),
});
export type PrescriptionMedicationItem = z.infer<typeof PrescriptionMedicationItem>;

/** Um exame dentro de uma requisição — cada um vira um card próprio na lista aberta ao tocar no card da requisição. */
export const ExamRequisitionItem = z.object({
  id: z.string(),
  name: z.string(),
  /** Situação de conferência do resultado — null quando a base não tiver essa informação (não confundir com `false`: nunca conferido ainda). */
  conferred: z.boolean().nullable(),
  requestedAt: z.string().nullable(),
  performedAt: z.string().nullable(),
  resultAt: z.string().nullable(),
  /** Já sem tags HTML, convertido pra texto plano. */
  result: z.string().nullable(),
  observation: z.string().nullable(),
});
export type ExamRequisitionItem = z.infer<typeof ExamRequisitionItem>;

export const DocumentContent = z.object({
  healthUnitName: z.string().nullable(),
  professionalName: z.string().nullable(),
  professionalRole: z.string().nullable(),
  /**
   * Segundo profissional/data — usado só em `type: "exam"`, pro
   * profissional que avaliou o resultado (`professionalName` é quem
   * solicitou). Null quando o exame ainda não tem resultado avaliado, ou
   * pros demais tipos de documento, que só têm um profissional envolvido.
   */
  resultProfessionalName: z.string().nullable(),
  resultAt: z.string().nullable(),
  cid10: z.string().nullable(),
  /** Dias de afastamento (atestado) — null quando não se aplica ao tipo de documento. */
  daysOff: z.number().nullable(),
  /** Texto livre do documento (motivo do encaminhamento, corpo do atestado etc) — já sem tags HTML, convertido pra texto plano. Null para receita/exame, que usam `medications`/`exams` em vez disso. */
  text: z.string().nullable(),
  /** Populado só pra `type: "prescription"` — um item por medicamento. Null/vazio pros demais tipos de documento. */
  medications: z.array(PrescriptionMedicationItem).nullable(),
  /** Populado só pra `type: "exam"` — um item por exame da requisição. Null/vazio pros demais tipos de documento. */
  exams: z.array(ExamRequisitionItem).nullable(),
});
export type DocumentContent = z.infer<typeof DocumentContent>;

export const Document = z.object({
  id: z.string(),
  patientId: z.string(),
  title: z.string(),
  type: z.enum(["prescription", "exam", "certificate", "referral", "report"]),
  issuedAt: z.string(),
  professionalName: z.string().nullable(),
  description: z.string().nullable(),
  /** URL de um arquivo já pronto (quando a base guardar um PDF/anexo) — a maioria dos documentos do e-SUS não tem isso, ver `content`. */
  fileUrl: z.string().nullable(),
  /** Campos estruturados pra montar uma visualização quando não há `fileUrl`. */
  content: DocumentContent.nullable(),
  /** Atendimento (encontro) em que o documento foi emitido, na base de origem — liga o documento ao card de atendimento. */
  attendanceId: z.string().nullable(),
  sourceSystem: SourceSystem,
});
export type Document = z.infer<typeof Document>;

export const Alert = z.object({
  id: z.string(),
  patientId: z.string(),
  title: z.string(),
  message: z.string(),
  /** `other` cobre alertas da base "Tables" (mensagens.msg_alerta) cujo tipo não bate com nenhum dos quatro conhecidos. */
  type: z.enum(["medication", "appointment", "vaccine", "exam", "other"]),
  priority: z.enum(["low", "medium", "high"]),
  isRead: z.boolean(),
  createdAt: z.string(),
});
export type Alert = z.infer<typeof Alert>;

export const DashboardStats = z.object({
  attendancesCount: z.number(),
  appointmentsCount: z.number(),
  alertsCount: z.number(),
  documentsCount: z.number(),
});
export type DashboardStats = z.infer<typeof DashboardStats>;

/**
 * Dados cadastrais do paciente logado — usado no cabeçalho (nome) e na
 * tela de perfil, e também pra sobrepor nos moldes de cartão virtual (ver
 * `TenantTheme.cards`). `name` sempre disponível (mesma fonte do
 * questionário de primeiro acesso); os demais campos vêm `null` quando a
 * base de origem não tiver o dado ou a coluna não estiver mapeada.
 */
export const PatientProfileSummary = z.object({
  name: z.string(),
  cns: z.string().nullable(),
  cpf: z.string().nullable(),
  birthDate: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
});
export type PatientProfileSummary = z.infer<typeof PatientProfileSummary>;

/**
 * Uma comorbidade/condição de saúde estruturada do paciente (hipertensão,
 * diabetes etc). `source` é o texto original vindo da base, sem
 * normalização — quem exibe decide o rótulo.
 */
export const HealthCondition = z.object({
  id: z.string(),
  label: z.string(),
  /** Data de início do problema/condição, quando a base tiver essa data registrada. */
  startedAt: z.string().nullable(),
});
export type HealthCondition = z.infer<typeof HealthCondition>;

export const ContinuousMedication = z.object({
  id: z.string(),
  name: z.string(),
  dosage: z.string().nullable(),
});
export type ContinuousMedication = z.infer<typeof ContinuousMedication>;

export const ExamResult = z.object({
  id: z.string(),
  name: z.string(),
  requestedAt: z.string().nullable(),
  resultAt: z.string().nullable(),
  result: z.string().nullable(),
});
export type ExamResult = z.infer<typeof ExamResult>;

export const AllergyEntry = z.object({
  id: z.string(),
  label: z.string(),
});
export type AllergyEntry = z.infer<typeof AllergyEntry>;

/** Últimas medições/sinais vitais registrados num atendimento — `measuredAt` null quando nenhuma medição foi encontrada (o objeto todo vem `null` nesse caso, ver `HealthSummary.measurements`). */
export const VitalMeasurements = z.object({
  measuredAt: z.string().nullable(),
  weightKg: z.number().nullable(),
  heightCm: z.number().nullable(),
  bloodPressureSystolic: z.number().nullable(),
  bloodPressureDiastolic: z.number().nullable(),
  heartRate: z.number().nullable(),
  temperature: z.number().nullable(),
  oxygenSaturation: z.number().nullable(),
  capillaryGlucose: z.number().nullable(),
});
export type VitalMeasurements = z.infer<typeof VitalMeasurements>;

/**
 * `available: false` quando a base de origem do paciente ainda não tem
 * nada dessas informações mapeadas — cada lista/campo, individualmente,
 * pode vir vazio/null mesmo com `available: true` (significa "mapeado,
 * mas o paciente não tem nenhum registro"), diferente de "não mapeado
 * ainda".
 */
export const HealthSummary = z.object({
  available: z.boolean(),
  conditions: z.array(HealthCondition),
  /** Condições de saúde autorreferidas pelo próprio cidadão (tb_condicoes_saude_auto, e-SUS PEC) — exibidas com badge "Auto referido", separadas de `conditions` (diagnosticadas/CDS) pra não misturar a fonte da informação. */
  selfReportedConditions: z.array(HealthCondition),
  medications: z.array(ContinuousMedication),
  exams: z.array(ExamResult),
  allergies: z.array(AllergyEntry),
  measurements: VitalMeasurements.nullable(),
});
export type HealthSummary = z.infer<typeof HealthSummary>;

// --- Entidades do banco de controle (próprio) ---

export const PlatformUser = z.object({
  id: z.string(),
  tenantId: z.string(),
  displayName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.enum(["pending_first_access", "active", "blocked"]),
  createdAt: z.string(),
});
export type PlatformUser = z.infer<typeof PlatformUser>;

export const TenantContact = z.object({
  id: z.string(),
  type: z.enum(["phone", "email", "whatsapp"]),
  value: z.string(),
  label: z.string(),
});
export type TenantContact = z.infer<typeof TenantContact>;

export const TenantSocialLink = z.object({
  id: z.string(),
  platform: z.enum(["facebook", "instagram", "twitter", "youtube", "linkedin"]),
  url: z.string().url(),
  label: z.string(),
});
export type TenantSocialLink = z.infer<typeof TenantSocialLink>;

export const TenantBanner = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  imageUrl: z.string().url().nullable(),
  order: z.number(),
});
export type TenantBanner = z.infer<typeof TenantBanner>;
