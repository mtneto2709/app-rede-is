import { Inject, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import type { Env } from "@rede-is/config";
import type { LoginResult } from "@rede-is/shared-types";
import { ENV } from "../../common/env/env.module";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../../common/audit/audit.service";
import { SistemaIsRepository } from "../integrations/sistema-is/sistema-is.repository";
import { TokenService } from "./token.service";

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Conta de revisão das lojas (Google Play / App Store). O revisor não tem
 * cadastro nas bases de saúde nem recebe SMS/WhatsApp, e não pode ver dados
 * de pacientes reais. Então:
 *  - o login é pelo canal e-mail, com um e-mail reservado
 *    (REVIEW_ACCOUNT_EMAIL) e um código fixo (REVIEW_ACCOUNT_CODE) — nenhuma
 *    mensagem é enviada;
 *  - a conta já entra vinculada a um paciente FICTÍCIO do Sistema IS
 *    (REVIEW_ACCOUNT_IS_PATIENT_ID), sem passar pelo questionário;
 *  - antes de vincular, confere que o nome desse paciente no banco contém
 *    REVIEW_ACCOUNT_PATIENT_NAME. Se o servidor estiver ligado a uma base em
 *    que esse código é de outra pessoa, o acesso é negado.
 * Sem as quatro variáveis, nada disso existe. Todo uso fica na auditoria.
 */
@Injectable()
export class ReviewAccountService {
  private readonly logger = new Logger(ReviewAccountService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sistemaIs: SistemaIsRepository,
    private readonly tokens: TokenService,
  ) {}

  private get config() {
    const { REVIEW_ACCOUNT_EMAIL, REVIEW_ACCOUNT_CODE, REVIEW_ACCOUNT_IS_PATIENT_ID, REVIEW_ACCOUNT_PATIENT_NAME } = this.env;
    if (!REVIEW_ACCOUNT_EMAIL || !REVIEW_ACCOUNT_CODE || !REVIEW_ACCOUNT_IS_PATIENT_ID || !REVIEW_ACCOUNT_PATIENT_NAME) return null;
    return {
      email: REVIEW_ACCOUNT_EMAIL.trim().toLowerCase(),
      code: REVIEW_ACCOUNT_CODE,
      patientId: REVIEW_ACCOUNT_IS_PATIENT_ID,
      patientName: normalize(REVIEW_ACCOUNT_PATIENT_NAME),
    };
  }

  /** É o e-mail da conta de revisão, pelo canal e-mail, com a conta configurada? */
  isReviewContact(channel: string, contact: string): boolean {
    const config = this.config;
    return !!config && channel === "email" && contact.trim().toLowerCase() === config.email;
  }

  /** Pedido de código para a conta de revisão: não envia nada (o código é o fixo). */
  async requestCode(tenantId: string): Promise<void> {
    await this.audit.record({ tenantId, action: "auth.review_account.code_requested" });
  }

  async login(tenantId: string, code: string, ip?: string): Promise<LoginResult> {
    const config = this.config;
    if (!config || !this.sameCode(code, config.code)) {
      await this.audit.record({ tenantId, action: "auth.review_account.failed", ipAddress: ip });
      throw new UnauthorizedException("Código inválido ou expirado");
    }

    const profile = await this.sistemaIs.getIdentityProfile(config.patientId).catch(() => null);
    if (!profile || !normalize(profile.name).includes(config.patientName)) {
      // Não loga o nome encontrado: pode ser de um paciente real.
      this.logger.error(
        `Conta de revisão bloqueada: o paciente ${config.patientId} do Sistema IS não é "${config.patientName}" (ou não existe) nesta base.`,
      );
      await this.audit.record({ tenantId, action: "auth.review_account.blocked_patient_mismatch", ipAddress: ip });
      throw new UnauthorizedException("Conta de revisão indisponível. Procure o suporte.");
    }

    const user =
      (await this.prisma.platformUser.findFirst({ where: { tenantId, email: config.email } })) ??
      (await this.prisma.platformUser.create({ data: { tenantId, email: config.email } }));
    await this.prisma.platformUser.update({ where: { id: user.id }, data: { status: "ACTIVE" } });
    await this.prisma.patientLink.upsert({
      where: { userId: user.id },
      update: { sourceSystem: "sistema-is", sourcePatientId: config.patientId },
      create: { tenantId, userId: user.id, sourceSystem: "sistema-is", sourcePatientId: config.patientId },
    });

    await this.audit.record({ tenantId, userId: user.id, action: "auth.review_account.login", ipAddress: ip });
    const { accessToken, refreshToken } = await this.tokens.issueSessionTokens({ userId: user.id, tenantId, ipAddress: ip });
    return { status: "authenticated", accessToken, refreshToken };
  }

  private sameCode(given: string, expected: string): boolean {
    const a = Buffer.from(given.trim());
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
