/**
 * Forma única de guardar e comparar o contato do login. Antes, o texto era
 * usado como digitado: "85991270556", "(85) 99127-0556" e "+5585991270556"
 * viravam três contas diferentes. Num segundo aparelho a pessoa digitava de
 * outro jeito, caía numa conta nova e, ao refazer o primeiro acesso, levava
 * "cadastro já vinculado a outra conta".
 *
 *  - telefone: só dígitos, DDD + número (10 ou 11 dígitos), sem o DDI 55 e
 *    sem o 0 de discagem. Ex.: "+55 (85) 99127-0556" -> "85991270556".
 *  - e-mail: sem espaços nas pontas e em minúsculas.
 */
export function normalizeContact(channel: string, contact: string): string {
  if (channel === "email" || contact.includes("@")) return contact.trim().toLowerCase();
  return normalizeBrazilianPhone(contact);
}

export function normalizeBrazilianPhone(contact: string): string {
  let digits = contact.replace(/\D/g, "");
  if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
  else if (/^0\d{10,11}$/.test(digits)) digits = digits.slice(1);
  return digits;
}

/** Número no formato internacional, só dígitos (DDI 55 + DDD + número), como pede a API do WhatsApp. */
export function toInternationalPhone(contact: string): string {
  const digits = normalizeBrazilianPhone(contact);
  return /^\d{10,11}$/.test(digits) ? `55${digits}` : digits;
}
