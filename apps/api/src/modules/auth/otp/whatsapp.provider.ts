import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Env } from "@rede-is/config";
import { ENV } from "../../../common/env/env.module";
import type { OtpChannelSender } from "./otp-channel.interface";
import { toInternationalPhone } from "../../../common/utils/contact";

const GRAPH_API_VERSION = "v21.0";

/**
 * Só dígitos com DDI, sem "+" — formato exigido pela Cloud API. O contato
 * chega como DDD + número (ver normalizeContact); sem o 55 a Meta não
 * entrega a mensagem a um número brasileiro.
 */
function normalizePhoneNumber(contact: string): string {
  return toInternationalPhone(contact);
}

/**
 * Envia o código via WhatsApp Business Cloud API (Meta), usando um template
 * da categoria "Autenticação" com o botão nativo "Copiar código" — o
 * formato que a Meta exige hoje para templates de OTP. Além da variável no
 * corpo, o botão de "copiar código" precisa do próprio componente `button`
 * com `sub_type: "url"` recebendo o mesmo código.
 *
 * Requer: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_TOKEN (token permanente de
 * um System User, não o token de teste de 24h), WHATSAPP_TEMPLATE_NAME e
 * WHATSAPP_TEMPLATE_LANGUAGE (ex.: "pt_BR").
 */
@Injectable()
export class WhatsappProvider implements OtpChannelSender {
  private readonly logger = new Logger(WhatsappProvider.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  async send(contact: string, code: string): Promise<void> {
    if (!this.env.WHATSAPP_API_TOKEN) {
      if (this.env.NODE_ENV === "production") {
        throw new Error("WHATSAPP_API_TOKEN não configurado em produção");
      }
      this.logger.warn(`[DEV] Código WhatsApp para ${contact}: ${code}`);
      return;
    }

    if (!this.env.WHATSAPP_PHONE_NUMBER_ID || !this.env.WHATSAPP_TEMPLATE_NAME || !this.env.WHATSAPP_TEMPLATE_LANGUAGE) {
      throw new Error(
        "WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE_NAME e WHATSAPP_TEMPLATE_LANGUAGE são obrigatórios para enviar por WhatsApp",
      );
    }

    const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;

    let response: Response;
    try {
      // Sem timeout, uma rede instável deixa o fetch pendurado indefinidamente
      // — e o botão "Enviar código" no app fica girando pra sempre, sem
      // nunca mostrar um erro. 15s é generoso pra a Graph API responder.
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.env.WHATSAPP_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: normalizePhoneNumber(contact),
          type: "template",
          template: {
            name: this.env.WHATSAPP_TEMPLATE_NAME,
            language: { code: this.env.WHATSAPP_TEMPLATE_LANGUAGE },
            components: [
              {
                type: "body",
                parameters: [{ type: "text", text: code }],
              },
              {
                type: "button",
                sub_type: "url",
                index: "0",
                parameters: [{ type: "text", text: code }],
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Falha de rede ao enviar WhatsApp (${message.includes("timeout") ? "timeout" : "erro"}): ${message}`);
      throw new Error("Não foi possível enviar o código por WhatsApp (falha de rede)");
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      this.logger.error(`Falha ao enviar WhatsApp (status ${response.status}): ${body}`);
      throw new Error("Não foi possível enviar o código por WhatsApp");
    }
  }
}
