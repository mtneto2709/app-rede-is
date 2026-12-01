import { Image, type ImageSourcePropType } from "react-native";
import type { SourceSystem } from "@rede-is/shared-types";

/**
 * Logo da base de origem (canto do card de atendimento). As duas imagens
 * foram recortadas e ficaram sem fundo (o branco virou transparente) e são
 * mostradas com a mesma altura, cada uma na sua proporção.
 */
const SOURCE_LOGO: Record<SourceSystem, { image: ImageSourcePropType; aspectRatio: number; label: string }> = {
  "esus-pec": { image: require("../../assets/sources/esus.png"), aspectRatio: 137 / 120, label: "e-SUS" },
  "sistema-is": { image: require("../../assets/sources/is.png"), aspectRatio: 85 / 120, label: "Sistema IS" },
};

const LOGO_HEIGHT = 26;

export function SourceBadge({ source }: { source: SourceSystem }) {
  const { image, aspectRatio, label } = SOURCE_LOGO[source];
  return (
    <Image
      source={image}
      style={{ height: LOGO_HEIGHT, width: LOGO_HEIGHT * aspectRatio }}
      resizeMode="contain"
      accessibilityLabel={`Origem: ${label}`}
    />
  );
}
