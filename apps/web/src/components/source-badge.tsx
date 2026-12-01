import type { SourceSystem } from "@rede-is/shared-types";

/**
 * Logo da base de origem (canto do card de atendimento). As duas imagens
 * (public/sources) foram recortadas e ficaram sem fundo (o branco virou
 * transparente) e são mostradas com a mesma altura, cada uma na sua proporção.
 */
const SOURCE_LOGO: Record<SourceSystem, { src: string; label: string }> = {
  "esus-pec": { src: "/sources/esus.png", label: "e-SUS" },
  "sistema-is": { src: "/sources/is.png", label: "Sistema IS" },
};

export function SourceBadge({ source }: { source: SourceSystem }) {
  const { src, label } = SOURCE_LOGO[source];
  // eslint-disable-next-line @next/next/no-img-element -- logo pequena e estática
  return <img src={src} alt={`Origem: ${label}`} title={label} className="h-[26px] w-auto" />;
}
