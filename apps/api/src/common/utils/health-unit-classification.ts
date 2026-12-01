import type { HealthUnitKind } from "@rede-is/shared-types";
/**
 * Nenhuma tabela de unidade de saúde confirmada até agora expôs uma coluna
 * de tipo (UBS/hospital/clínica/laboratório) — classifica por
 * palavra-chave no próprio nome da unidade, que no Brasil quase sempre
 * entrega essa informação (ex.: "UBS FULANO", "HOSPITAL MUNICIPAL X").
 */
export function classifyHealthUnitType(
  name: string,
): "ubs" | "hospital" | "clinic" | "laboratory" | "other" {
  const normalized = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
  if (/HOSPITAL|MATERNIDADE|PRONTO.?SOCORRO|\bUPA\b/.test(normalized)) return "hospital";
  if (/LABORAT/.test(normalized)) return "laboratory";
  if (/CLINICA/.test(normalized)) return "clinic";
  if (/\bUBS\b|POSTO DE SAUDE|CENTRO DE SAUDE|UNIDADE BASICA/.test(normalized)) return "ubs";
  return "other";
}

/**
 * Tipo da unidade para o ícone do card de atendimento — mais detalhado que
 * `classifyHealthUnitType` (UAPS, CAPS, UPA etc.), pela mesma técnica de
 * palavra-chave no nome. A ordem importa: "CEO" e "CAPS" antes de
 * "CENTRO DE SAUDE"; "UPA"/"PRONTO" antes de "HOSPITAL" não importa porque
 * hospital com pronto-socorro continua sendo hospital (testado antes).
 */
export function classifyHealthUnitKind(name: string | null | undefined): HealthUnitKind {
  if (!name) return "other";
  const n = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
  if (/\bCAPS\b|PSICOSSOCIAL/.test(n)) return "caps";
  if (/\bCEO\b|ODONTO/.test(n)) return "dental";
  if (/HOSPITAL|MATERNIDADE|\bHMI\b/.test(n)) return "hospital";
  if (/\bUPA\b|PRONTO.?(SOCORRO|ATENDIMENTO)|\bSAMU\b|URGENCIA|EMERGENCIA/.test(n)) return "emergency";
  if (/LABORAT/.test(n)) return "laboratory";
  if (/FARMACIA/.test(n)) return "pharmacy";
  if (/POLICLINICA|ESPECIALIDADE|AMBULATORIO|\bCER\b|REABILITA|FISIOTERAPIA|CLINICA/.test(n)) return "specialty";
  if (/\bUBS\b|\bUAPS\b|\bUSF\b|\bESF\b|\bUAP\b|POSTO DE SAUDE|CENTRO DE SAUDE|UNIDADE BASICA|ATENCAO PRIMARIA|SAUDE DA FAMILIA/.test(n))
    return "primaryCare";
  return "other";
}

/** Nome da unidade normalizado para comparar entre as bases (sem acento, caixa, pontuação e espaços extras). */
export function normalizeHealthUnitName(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
  return n || null;
}
