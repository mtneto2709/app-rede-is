import { randomUUID } from "node:crypto";
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import type { Env } from "@rede-is/config";
import type { AuthChannel } from "@rede-is/shared-types";
import { ENV } from "../../../common/env/env.module";
import { PrismaService } from "../../../common/prisma/prisma.service";
import { SistemaIsRepository } from "../../integrations/sistema-is/sistema-is.repository";
import { EsusPecRepository } from "../../integrations/esus-pec/esus-pec.repository";
import type { IdentityProfile } from "../../../common/database/patient-source-repository.interface";
import { maskCpf, maskName } from "../../../common/utils/masking";

const QUESTIONS_PER_ATTEMPT = 5;
const MIN_QUESTIONS_TO_START = 3; // se a base não tiver dados suficientes, não dá pra montar um questionário confiável
const MIN_CORRECT_TO_PASS_RATIO = 0.8; // 4 de 5, ou todas se tiver menos de 5 disponíveis
/**
 * Travas temporárias e progressivas em vez de bloqueio definitivo: o público
 * (muitos idosos, baixa escolaridade) erra com frequência e não pode depender
 * do suporte para voltar. Os primeiros erros seguidos são livres; a partir
 * do FREE_FAILURES + 1º erro, cada novo erro impõe uma espera maior (10 min,
 * 30 min, 2 h e daí em diante 6 h). Só contam os erros seguidos desde o
 * último acerto e dentro da janela de FAILURE_WINDOW_MS — depois de um dia
 * sem tentar, a contagem recomeça do zero.
 */
const FREE_FAILURES = 2;
const LOCK_STEPS_MS = [10 * 60_000, 30 * 60_000, 2 * 3_600_000, 6 * 3_600_000];
const FAILURE_WINDOW_MS = 24 * 3_600_000;

export interface QuestionnaireLockState {
  /** Erros seguidos que contam para a trava. */
  failures: number;
  /** Até quando novas tentativas estão bloqueadas (null = liberado). */
  lockedUntil: Date | null;
  /** Quantos erros ainda podem acontecer antes da próxima trava. */
  failuresBeforeLock: number;
}

/** "10 minutos", "1 hora", "2 horas e 15 minutos". */
export function formatWait(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (totalMinutes < 60) return plural(totalMinutes, "minuto", "minutos");
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? plural(hours, "hora", "horas")
    : `${plural(hours, "hora", "horas")} e ${plural(minutes, "minuto", "minutos")}`;
}

/** Espera imposta depois do N-ésimo erro seguido (0 = sem espera). */
export function lockDurationAfter(failures: number): number {
  if (failures <= FREE_FAILURES) return 0;
  return LOCK_STEPS_MS[Math.min(failures - FREE_FAILURES - 1, LOCK_STEPS_MS.length - 1)]!;
}

type SourceSystem = "sistema-is" | "esus-pec";

export interface IdentityCandidateDto {
  sourceSystem: SourceSystem;
  sourcePatientId: string;
  maskedName: string;
}

export interface QuestionnaireReadyResult {
  attemptId: string;
  questions: { id: string; prompt: string; options: { id: string; label: string }[] }[];
}

export type StartQuestionnaireResult =
  | { status: "candidates"; candidates: IdentityCandidateDto[] }
  | ({ status: "ready" } & QuestionnaireReadyResult);

// Distratores sintéticos — não usam dados de outros pacientes para evitar
// qualquer vazamento de PII de terceiros nas opções erradas. Nomes
// separados por gênero: a pergunta "nome do meio da mãe" só pode ter
// distratores femininos, e "primeiro nome do pai" só masculinos — misturar
// os dois entrega a resposta de graça (sobraria só uma opção do gênero certo).
const FEMALE_NAME_DISTRACTORS = [
  "Maria",
  "Ana",
  "Francisca",
  "Raimunda",
  "Marta",
  "Antônia",
  "Josefa",
  "Conceição",
  "Aparecida",
  "Fátima",
];
const MALE_NAME_DISTRACTORS = [
  "José",
  "João",
  "Antônio",
  "Francisco",
  "Pedro",
  "Manoel",
  "Raimundo",
  "Sebastião",
  "Carlos",
  "Paulo",
];
const CITY_DISTRACTORS = ["Fortaleza", "Sobral", "Juazeiro do Norte", "Maracanaú", "Caucaia", "Quixadá"];
const STREET_DISTRACTORS = ["Rua das Flores", "Rua da Paz", "Avenida Brasil", "Rua São José", "Travessa Central"];
const NEIGHBORHOOD_DISTRACTORS = ["Centro", "Vila Nova", "Jardim América", "Bela Vista", "São José"];

interface FieldOption {
  key: string;
  prompt: string;
  buildCorrect: (profile: IdentityProfile) => string | null;
  buildDistractors: (correct: string) => string[];
  /** Só entra no sorteio se a função retornar true (ex.: depende do canal de login). */
  isAvailable?: (channel: AuthChannel) => boolean;
}

/**
 * Uppercase + sem acento, só para COMPARAR — nunca para exibir (perderia a
 * grafia correta em português). Os dados reais do paciente às vezes vêm
 * inteiramente em caixa alta e sem acento de sistemas legados, então
 * "JOSE" (real) e "José" (distrator) são o mesmo nome mas não batem numa
 * comparação de string simples — o que deixava a opção certa por chances
 * duplicada na lista, ou identificável só pela diferença de formatação.
 */
function normalizeForCompare(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .trim();
}

function pickRandom(items: string[], count: number, exclude: string[] = []): string[] {
  const excludeNormalized = exclude.map(normalizeForCompare);
  const pool = items.filter((i) => !excludeNormalized.includes(normalizeForCompare(i)));
  const shuffled = shuffle(pool);
  return shuffled.slice(0, count);
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = temp;
  }
  return copy;
}

function computeAge(birthDate: string): number {
  const birth = new Date(birthDate);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const hasNotHadBirthdayThisYear =
    now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate());
  if (hasNotHadBirthdayThisYear) age -= 1;
  return age;
}

function middleNameOf(fullName: string): string | null {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 3) return null; // sem nome do meio de fato
  return parts.slice(1, -1).join(" ");
}

function firstNameOf(fullName: string): string | null {
  const parts = fullName.trim().split(/\s+/);
  return parts[0] ?? null;
}

const FIELD_OPTIONS: FieldOption[] = [
  {
    key: "motherMiddleName",
    prompt: "Qual é o nome do meio da sua mãe?",
    buildCorrect: (p) => (p.motherName ? middleNameOf(p.motherName) : null),
    buildDistractors: (correct) => pickRandom(FEMALE_NAME_DISTRACTORS, 4, [correct]),
  },
  {
    key: "fatherFirstName",
    prompt: "Qual é o primeiro nome do seu pai?",
    buildCorrect: (p) => (p.fatherName ? firstNameOf(p.fatherName) : null),
    buildDistractors: (correct) => pickRandom(MALE_NAME_DISTRACTORS, 4, [correct]),
  },
  {
    key: "age",
    prompt: "Qual é a sua idade?",
    buildCorrect: (p) => (p.birthDate ? String(computeAge(p.birthDate)) : null),
    buildDistractors: (correct) => {
      const real = Number(correct);
      const offsets = shuffle([-7, -4, -2, 2, 4, 7, 10]).slice(0, 6);
      const values = new Set<string>();
      for (const offset of offsets) {
        const candidate = real + offset;
        if (candidate > 0 && candidate < 120) values.add(String(candidate));
        if (values.size === 4) break;
      }
      return [...values];
    },
  },
  {
    key: "birthCity",
    prompt: "Em qual cidade você nasceu?",
    buildCorrect: (p) => p.birthCity,
    buildDistractors: (correct) => pickRandom(CITY_DISTRACTORS, 4, [correct]),
  },
  {
    key: "cpf",
    prompt: "Qual desses é o seu CPF?",
    buildCorrect: (p) => (p.cpf ? maskCpf(p.cpf) : null),
    buildDistractors: () =>
      Array.from({ length: 4 }, () => maskCpf(String(Math.floor(Math.random() * 100_000_000_000)).padStart(11, "0"))),
  },
  {
    key: "street",
    prompt: "Em qual dessas ruas você mora ou já morou?",
    buildCorrect: (p) => p.streets[0] ?? null,
    buildDistractors: (correct) => pickRandom(STREET_DISTRACTORS, 4, [correct]),
  },
  {
    key: "neighborhood",
    prompt: "Em qual desses bairros você mora ou já morou?",
    buildCorrect: (p) => p.neighborhoods[0] ?? null,
    buildDistractors: (correct) => pickRandom(NEIGHBORHOOD_DISTRACTORS, 4, [correct]),
  },
  {
    key: "mobilePhone",
    prompt: "Qual desses é o seu celular?",
    buildCorrect: (p) => (p.mobilePhones[0] ? formatPhoneOption(p.mobilePhones[0]) : null),
    buildDistractors: (correct) => Array.from({ length: 4 }, () => randomPhoneLike(correct)),
    isAvailable: (channel) => channel === "email",
  },
  {
    key: "email",
    prompt: "Qual desses é o seu e-mail?",
    buildCorrect: (p) => p.emails[0] ?? null,
    buildDistractors: (correct) => Array.from({ length: 4 }, () => randomEmailLike(correct)),
    isAvailable: (channel) => channel === "sms" || channel === "whatsapp",
  },
];

function formatPhoneOption(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}
function randomPhoneLike(exclude: string): string {
  let value: string;
  do {
    const ddd = 80 + Math.floor(Math.random() * 10);
    const rest = Math.floor(90000_0000 + Math.random() * 9999_9999).toString();
    value = `(${ddd}) 9${rest.slice(0, 4)}-${rest.slice(4, 8)}`;
  } while (value === exclude);
  return value;
}
function randomEmailLike(exclude: string): string {
  const domains = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br"];
  let value: string;
  do {
    const user = Math.random().toString(36).slice(2, 8);
    value = `${user}@${domains[Math.floor(Math.random() * domains.length)]}`;
  } while (value === exclude);
  return value;
}

/**
 * Questionário de validação de identidade no primeiro acesso: perguntas
 * geradas a partir de dados que só o titular saberia, comparadas contra o
 * registro encontrado no e-SUS PEC (prioridade) ou no Sistema IS — nunca
 * contra algo fornecido pelo próprio usuário no cadastro.
 */
@Injectable()
export class QuestionnaireService {
  private readonly logger = new Logger(QuestionnaireService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sistemaIs: SistemaIsRepository,
    private readonly esusPec: EsusPecRepository,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Todos os cadastros (em qualquer uma das duas bases) cujo contato bate
   * com o informado no login. Erros de conexão/consulta em cada base são
   * logados (nunca escondidos silenciosamente) e reportados de volta em
   * `errors`, para que `start()` possa dar um diagnóstico melhor do que
   * "não encontramos" quando na verdade uma das bases falhou ao consultar.
   */
  private async findCandidates(
    contact: string,
  ): Promise<{ candidates: IdentityCandidateDto[]; errors: { source: SourceSystem; message: string }[] }> {
    const errors: { source: SourceSystem; message: string }[] = [];

    const [fromEsus, fromIs] = await Promise.all([
      this.esusPec.findIdentityCandidatesByContact(contact).catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`Falha ao buscar cadastro no e-SUS PEC por contato: ${message}`);
        errors.push({ source: "esus-pec", message });
        return [];
      }),
      this.sistemaIs.findIdentityCandidatesByContact(contact).catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`Falha ao buscar cadastro no Sistema IS por contato: ${message}`);
        errors.push({ source: "sistema-is", message });
        return [];
      }),
    ]);

    // e-SUS primeiro — é a base priorizada quando a mesma pessoa aparecer em ambas.
    const candidates = [
      ...fromEsus.map((c) => ({ sourceSystem: "esus-pec" as const, sourcePatientId: c.sourcePatientId, maskedName: maskName(c.name) })),
      ...fromIs.map((c) => ({ sourceSystem: "sistema-is" as const, sourcePatientId: c.sourcePatientId, maskedName: maskName(c.name) })),
    ];

    return { candidates, errors };
  }

  private repositoryFor(sourceSystem: SourceSystem) {
    return sourceSystem === "esus-pec" ? this.esusPec : this.sistemaIs;
  }

  private buildQuestionsFromProfile(profile: IdentityProfile, channel: AuthChannel) {
    const usable = FIELD_OPTIONS.filter((field) => {
      if (field.isAvailable && !field.isAvailable(channel)) return false;
      return field.buildCorrect(profile) !== null;
    });

    if (usable.length < MIN_QUESTIONS_TO_START) {
      throw new BadRequestException(
        "Não há dados suficientes no seu cadastro para gerar o questionário de validação. Procure o suporte do seu município.",
      );
    }

    const chosen = shuffle(usable).slice(0, QUESTIONS_PER_ATTEMPT);

    return chosen.map((field) => {
      const correct = field.buildCorrect(profile)!;
      const correctOptionId = randomUUID();
      // Caixa alta em todas as opções: dados reais do paciente às vezes vêm
      // inteiramente em maiúsculas de sistemas legados, enquanto os
      // distratores sintéticos são escritos em caixa normal — a diferença
      // de formatação sozinha já entregava qual era a resposta certa.
      const options = shuffle([
        { id: correctOptionId, label: correct.toUpperCase() },
        ...field.buildDistractors(correct).map((label) => ({ id: randomUUID(), label: label.toUpperCase() })),
      ]);
      return { field: field.key, prompt: field.prompt, correctOptionId, options };
    });
  }

  /**
   * Estado da trava do usuário: erros seguidos (tentativas respondidas e
   * reprovadas desde o último acerto, dentro da janela) e até quando está
   * bloqueado. Tentativas só montadas e nunca respondidas não contam —
   * recarregar a tela não pode gastar tentativa.
   */
  async getLockState(userId: string, now = new Date()): Promise<QuestionnaireLockState> {
    const lastPass = await this.prisma.questionnaireAttempt.findFirst({
      where: { userId, passed: true },
      orderBy: { resolvedAt: "desc" },
      select: { resolvedAt: true },
    });
    const windowStart = new Date(now.getTime() - FAILURE_WINDOW_MS);
    const since = lastPass?.resolvedAt && lastPass.resolvedAt > windowStart ? lastPass.resolvedAt : windowStart;
    const failed = await this.prisma.questionnaireAttempt.findMany({
      where: { userId, passed: false, resolvedAt: { gt: since } },
      orderBy: { resolvedAt: "desc" },
      select: { resolvedAt: true },
    });
    const failures = failed.length;
    const lockMs = lockDurationAfter(failures);
    const lockEnd = lockMs > 0 && failed[0]?.resolvedAt ? new Date(failed[0].resolvedAt.getTime() + lockMs) : null;
    return {
      failures,
      lockedUntil: lockEnd && lockEnd > now ? lockEnd : null,
      failuresBeforeLock: Math.max(0, FREE_FAILURES + 1 - failures),
    };
  }

  /**
   * Chamado tanto de start() (saída antecipada, evita consultar Sistema
   * IS/e-SUS à toa se o usuário está em espera) quanto de dentro de
   * createAttempt() (ponto único onde a tentativa é de fato criada — cobre
   * também selectCandidate()).
   */
  private async assertAttemptsAvailable(userId: string): Promise<void> {
    const now = new Date();
    const { lockedUntil } = await this.getLockState(userId, now);
    if (lockedUntil) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Por segurança, aguarde ${formatWait(lockedUntil.getTime() - now.getTime())} para tentar de novo.`,
          retryAt: lockedUntil.toISOString(),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Primeiro passo: acha o(s) cadastro(s) e monta o questionário direto se houver só um. */
  async start(userId: string, tenantId: string, contact: string, channel: AuthChannel): Promise<StartQuestionnaireResult> {
    await this.assertAttemptsAvailable(userId);

    const { candidates, errors } = await this.findCandidates(contact);
    if (candidates.length === 0) {
      // Em produção nunca expor detalhe de infraestrutura ao usuário final —
      // mas em desenvolvimento isso costuma ser a diferença entre "não achei
      // mesmo" e "uma das duas bases falhou/ainda não está mapeada", que é
      // muito mais rápido de diagnosticar vendo aqui do que só no log.
      const devDetail =
        this.env.NODE_ENV !== "production" && errors.length > 0
          ? ` [DEV] Falha ao consultar: ${errors.map((e) => `${e.source} — ${e.message}`).join("; ")}`
          : "";
      throw new BadRequestException(
        `Não localizamos seu cadastro nas bases de saúde. Procure o suporte do seu município.${devDetail}`,
      );
    }

    if (candidates.length > 1) {
      return { status: "candidates", candidates };
    }

    const only = candidates[0]!;
    const attempt = await this.createAttempt(userId, only.sourceSystem, only.sourcePatientId, channel);
    return { status: "ready", ...attempt };
  }

  /** Segundo passo (só quando houve desambiguação): monta o questionário para o candidato escolhido. */
  async selectCandidate(
    userId: string,
    sourceSystem: SourceSystem,
    sourcePatientId: string,
    channel: AuthChannel,
  ): Promise<QuestionnaireReadyResult> {
    return this.createAttempt(userId, sourceSystem, sourcePatientId, channel);
  }

  private async createAttempt(
    userId: string,
    sourceSystem: SourceSystem,
    sourcePatientId: string,
    channel: AuthChannel,
  ): Promise<QuestionnaireReadyResult> {
    await this.assertAttemptsAvailable(userId);

    const profile = await this.repositoryFor(sourceSystem)
      .getIdentityProfile(sourcePatientId)
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`Falha ao carregar perfil de identidade (${sourceSystem}/${sourcePatientId}): ${message}`);
        const devDetail = this.env.NODE_ENV !== "production" ? ` [DEV] ${sourceSystem}: ${message}` : "";
        throw new BadRequestException(`Não foi possível carregar os dados do cadastro selecionado.${devDetail}`);
      });
    if (!profile) {
      throw new BadRequestException("Não foi possível carregar os dados do cadastro selecionado.");
    }

    const built = this.buildQuestionsFromProfile(profile, channel);

    const attempt = await this.prisma.questionnaireAttempt.create({
      data: {
        userId,
        questionIds: built.map((q) => q.field),
        answerKey: Object.fromEntries(built.map((q) => [q.field, q.correctOptionId])),
        sourceSystem,
        sourcePatientId,
      },
    });

    return {
      attemptId: attempt.id,
      questions: built.map((q) => ({
        id: q.field,
        prompt: q.prompt,
        options: q.options.map((o) => ({ id: o.id, label: o.label })),
      })),
    };
  }

  async submit(
    userId: string,
    tenantId: string,
    attemptId: string,
    answers: { questionId: string; optionId: string }[],
  ): Promise<{ passed: boolean }> {
    const attempt = await this.prisma.questionnaireAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.userId !== userId) {
      throw new UnauthorizedException("Tentativa de validação inválida");
    }
    if (attempt.resolvedAt) {
      throw new BadRequestException("Estas perguntas já foram respondidas. Responda as novas perguntas.");
    }

    const answerKey = attempt.answerKey as Record<string, string>;
    const correctCount = answers.filter((a) => answerKey[a.questionId] === a.optionId).length;
    const total = Object.keys(answerKey).length;
    let passed = correctCount >= Math.ceil(total * MIN_CORRECT_TO_PASS_RATIO);

    const devBypass = this.env.NODE_ENV !== "production" && this.env.AUTH_DEV_ALWAYS_PASS_QUESTIONNAIRE;
    if (devBypass && !passed) {
      this.logger.warn(
        `[DEV] AUTH_DEV_ALWAYS_PASS_QUESTIONNAIRE ativo — aprovando tentativa ${attemptId} apesar de ${correctCount}/${total} respostas corretas.`,
      );
      passed = true;
    }

    await this.prisma.questionnaireAttempt.update({
      where: { id: attempt.id },
      data: { correctCount, passed, resolvedAt: new Date() },
    });

    if (passed && attempt.sourceSystem && attempt.sourcePatientId) {
      // upsert (não create): reenviar o mesmo attempt (ex.: retry de rede)
      // não pode virar erro. O que precisa virar erro claro é o OUTRO
      // unique ([tenantId, sourceSystem, sourcePatientId]) — esse mesmo
      // cadastro já vinculado a uma conta diferente DENTRO DO MESMO
      // cliente — capturado abaixo em vez de deixar subir como 500
      // genérico (Prisma P2002). tenantId entra na chave pra não colidir
      // entre clientes diferentes (ver comentário no schema.prisma).
      await this.prisma.patientLink
        .upsert({
          where: { userId },
          create: { userId, tenantId, sourceSystem: attempt.sourceSystem, sourcePatientId: attempt.sourcePatientId },
          update: { sourceSystem: attempt.sourceSystem, sourcePatientId: attempt.sourcePatientId },
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.error(`Falha ao vincular cadastro (${attemptId}): ${message}`);
          if (message.includes("sourceSystem") || message.includes("sourcePatientId")) {
            throw new BadRequestException(
              "Este cadastro já está vinculado a outra conta. Procure o suporte do seu município.",
            );
          }
          throw err;
        });
      await this.prisma.platformUser.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    }

    return { passed };
  }
}
