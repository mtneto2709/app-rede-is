import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import type { LoginResult } from "@rede-is/shared-types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../../common/audit/audit.service";
import { TenantsService } from "../tenants/tenants.service";
import { ReviewAccountService } from "./review-account.service";
import { normalizeContact } from "../../common/utils/contact";
import { OtpService } from "./otp/otp.service";
import { SocialLoginService } from "./social-login.service";
import { TokenService } from "./token.service";
import { QuestionnaireService, formatWait, type StartQuestionnaireResult } from "./first-access/questionnaire.service";
import type { RequestOtpDto } from "./dto/request-otp.dto";
import type { VerifyOtpDto } from "./dto/verify-otp.dto";
import type { SocialLoginDto } from "./dto/social-login.dto";
import type { SubmitQuestionnaireDto } from "./dto/submit-questionnaire.dto";
import type { SelectCandidateDto } from "./dto/select-candidate.dto";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly social: SocialLoginService,
    private readonly tokens: TokenService,
    private readonly questionnaire: QuestionnaireService,
    private readonly audit: AuditService,
    private readonly tenants: TenantsService,
    private readonly reviewAccount: ReviewAccountService,
  ) {}

  /**
   * Conta do contato informado (já normalizado, ver normalizeContact). Também
   * encontra contas antigas cujo telefone foi gravado com máscara ou +55;
   * havendo mais de uma para o mesmo número, vale a ativa e já vinculada a um
   * cadastro, depois a mais antiga. A conta encontrada passa a guardar o
   * telefone no formato normalizado (quando isso não colide com outra conta).
   */
  private async findOrCreateUserByContact(tenantId: string, contact: string, isEmail: boolean) {
    if (isEmail) {
      const existing = await this.prisma.platformUser.findFirst({
        where: { tenantId, email: { equals: contact, mode: "insensitive" } },
        orderBy: { createdAt: "asc" },
      });
      if (existing) return existing;
      return this.prisma.platformUser.create({ data: { tenantId, email: contact } });
    }

    const matches = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT u.id
      FROM "PlatformUser" u
      LEFT JOIN "PatientLink" l ON l."userId" = u.id
      WHERE u."tenantId" = ${tenantId}
        AND u.phone IS NOT NULL
        AND regexp_replace(u.phone, '[^0-9]', '', 'g') IN (${contact}, ${`55${contact}`}, ${`0${contact}`})
      ORDER BY (u.status = 'ACTIVE') DESC, (l.id IS NOT NULL) DESC, u."createdAt" ASC
      LIMIT 1`;

    if (matches[0]) {
      const user = await this.prisma.platformUser.findUniqueOrThrow({ where: { id: matches[0].id } });
      if (user.phone !== contact) {
        await this.prisma.platformUser
          .update({ where: { id: user.id }, data: { phone: contact } })
          .catch(() => {
            // Outra conta já tem o número no formato normalizado (duplicata
            // antiga): segue com esta, que é a ativa/vinculada.
          });
      }
      return user;
    }

    return this.prisma.platformUser.create({ data: { tenantId, phone: contact } });
  }

  private async issueLoginResult(
    userId: string,
    tenantId: string,
    contact: string,
    channel: "sms" | "whatsapp" | "email",
    ip?: string,
  ): Promise<LoginResult> {
    const user = await this.prisma.platformUser.findUniqueOrThrow({ where: { id: userId } });

    if (user.status === "BLOCKED") {
      throw new UnauthorizedException("Conta bloqueada. Procure o suporte do seu município.");
    }

    if (user.status === "PENDING_FIRST_ACCESS") {
      await this.audit.record({ tenantId, userId, action: "auth.first_access.required", ipAddress: ip });
      return {
        status: "first_access_required",
        firstAccessToken: await this.tokens.issueFirstAccessToken({ userId, tenantId, channel }),
      };
    }

    await this.audit.record({ tenantId, userId, action: "auth.login.success", ipAddress: ip });
    const { accessToken, refreshToken } = await this.tokens.issueSessionTokens({ userId, tenantId, ipAddress: ip });
    return { status: "authenticated", accessToken, refreshToken };
  }

  async requestOtp(tenantId: string, dto: RequestOtpDto): Promise<void> {
    if (this.reviewAccount.isReviewContact(dto.channel, dto.contact)) {
      return this.reviewAccount.requestCode(tenantId);
    }
    const isEmail = dto.channel === "email";
    const contact = normalizeContact(dto.channel, dto.contact);
    if (!isEmail && !/^\d{10,11}$/.test(contact)) {
      throw new BadRequestException("Informe o celular com DDD, por exemplo (85) 99999-9999.");
    }
    const user = await this.findOrCreateUserByContact(tenantId, contact, isEmail);
    await this.otp.requestCode(dto.channel, contact, user.id);
  }

  async verifyOtp(tenantId: string, dto: VerifyOtpDto, ip?: string): Promise<LoginResult> {
    if (this.reviewAccount.isReviewContact(dto.channel, dto.contact)) {
      return this.reviewAccount.login(tenantId, dto.code, ip);
    }
    const { userId } = await this.otp.verifyCode(dto.channel, normalizeContact(dto.channel, dto.contact), dto.code);
    if (!userId) {
      // Não deveria acontecer (o código sempre é criado vinculado a um
      // usuário em requestOtp), mas nunca autentica sem userId resolvido.
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    return this.issueLoginResult(userId, tenantId, normalizeContact(dto.channel, dto.contact), dto.channel, ip);
  }

  async socialLogin(tenantId: string, dto: SocialLoginDto, ip?: string): Promise<LoginResult> {
    const identity = await this.social.verify(dto.provider, dto.idToken);

    const existingIdentity = await this.prisma.userIdentity.findUnique({
      where: { provider_providerUserId: { provider: dto.provider.toUpperCase() as never, providerUserId: identity.providerUserId } },
      include: { user: true },
    });

    if (existingIdentity) {
      return this.issueLoginResult(existingIdentity.userId, tenantId, identity.email ?? "", "email", ip);
    }

    if (!identity.email) {
      throw new UnauthorizedException("Não foi possível obter o e-mail da conta social");
    }

    const user = await this.findOrCreateUserByContact(tenantId, normalizeContact("email", identity.email), true);
    await this.prisma.userIdentity.create({
      data: { userId: user.id, provider: dto.provider.toUpperCase() as never, providerUserId: identity.providerUserId },
    });

    return this.issueLoginResult(user.id, tenantId, identity.email, "email", ip);
  }

  async getQuestionnaire(firstAccessToken: string): Promise<StartQuestionnaireResult> {
    const payload = this.tokens.verifyFirstAccessToken(firstAccessToken);
    const user = await this.prisma.platformUser.findUniqueOrThrow({ where: { id: payload.sub } });
    const contact = user.email ?? user.phone;
    if (!contact) throw new UnauthorizedException("Usuário sem contato associado");
    return this.questionnaire.start(payload.sub, payload.tenantId, contact, payload.channel);
  }

  async selectQuestionnaireCandidate(firstAccessToken: string, dto: SelectCandidateDto) {
    const payload = this.tokens.verifyFirstAccessToken(firstAccessToken);
    return this.questionnaire.selectCandidate(payload.sub, dto.sourceSystem, dto.sourcePatientId, payload.channel);
  }

  async submitQuestionnaire(
    firstAccessToken: string,
    dto: SubmitQuestionnaireDto,
    tenantSlug: string,
    ip?: string,
  ): Promise<LoginResult> {
    const payload = this.tokens.verifyFirstAccessToken(firstAccessToken);

    // Aceite dos Termos de Uso e Política de Privacidade (quando o cliente
    // tem o documento configurado): conferido antes do questionário, para
    // não consumir uma tentativa, e registrado na auditoria com versão,
    // endereço do documento, data/hora e IP.
    const legal = (await this.tenants.getTheme(tenantSlug)).legal;
    if (legal) {
      if (dto.acceptedTermsVersion !== legal.termsVersion) {
        throw new BadRequestException("Para continuar, leia e aceite os Termos de Uso e a Política de Privacidade.");
      }
      await this.audit.record({
        tenantId: payload.tenantId,
        userId: payload.sub,
        action: "auth.terms.accepted",
        resource: `terms:${legal.termsVersion}`,
        ipAddress: ip,
        metadata: { termsUrl: legal.termsUrl, termsVersion: legal.termsVersion },
      });
    }

    const { passed } = await this.questionnaire.submit(payload.sub, payload.tenantId, dto.attemptId, dto.answers);

    if (!passed) {
      await this.audit.record({ tenantId: payload.tenantId, userId: payload.sub, action: "auth.first_access.failed", ipAddress: ip });
      // O app e o portal carregam perguntas novas logo depois deste erro
      // (cada questionário só pode ser respondido uma vez); a mensagem diz
      // se ainda dá para tentar agora ou quanto tempo esperar.
      const now = new Date();
      const lock = await this.questionnaire.getLockState(payload.sub, now);
      const base = "Algumas respostas não conferem com o seu cadastro.";
      const message = lock.lockedUntil
        ? `${base} Por segurança, aguarde ${formatWait(lock.lockedUntil.getTime() - now.getTime())} para tentar de novo.`
        : lock.failuresBeforeLock === 1
          ? `${base} Responda as novas perguntas com atenção: se errar de novo, será preciso aguardar alguns minutos.`
          : `${base} Responda as novas perguntas abaixo.`;
      throw new UnauthorizedException({ statusCode: 401, message, retryAt: lock.lockedUntil?.toISOString() ?? null });
    }

    await this.audit.record({ tenantId: payload.tenantId, userId: payload.sub, action: "auth.first_access.passed", ipAddress: ip });
    const { accessToken, refreshToken } = await this.tokens.issueSessionTokens({
      userId: payload.sub,
      tenantId: payload.tenantId,
      ipAddress: ip,
    });
    return { status: "authenticated", accessToken, refreshToken };
  }

  async refresh(refreshToken: string, ip?: string) {
    return this.tokens.refresh(refreshToken, { ipAddress: ip });
  }

  async logout(userId: string): Promise<void> {
    await this.tokens.revokeAllSessions(userId);
  }

  /** Exigência das lojas: exclusão de conta acessível dentro do app. */
  /**
   * Exclusão de conta (exigência das lojas): encerra as sessões, apaga
   * telefone e e-mail, bloqueia a conta e remove o vínculo com o cadastro do
   * paciente. Sem remover o vínculo, a pessoa nunca mais conseguia voltar:
   * a conta nova, ao terminar o primeiro acesso, esbarrava em "cadastro já
   * vinculado a outra conta" (o vínculo ficava preso à conta excluída). Os
   * registros de auditoria permanecem (prazo legal, ver Política).
   */
  async deleteAccount(userId: string, tenantId: string): Promise<void> {
    await this.tokens.revokeAllSessions(userId);
    await this.prisma.$transaction([
      this.prisma.patientLink.deleteMany({ where: { userId } }),
      this.prisma.platformUser.update({
        where: { id: userId },
        data: { status: "BLOCKED", email: null, phone: null },
      }),
    ]);
    await this.audit.record({ tenantId, userId, action: "auth.account.deleted" });
  }
}
