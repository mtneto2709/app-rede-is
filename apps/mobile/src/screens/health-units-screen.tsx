import { Linking, Pressable, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import type { HealthUnit } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { useTheme } from "@/theme/theme-provider";
import { withAlpha } from "@/theme/tone";
import { ScreenList, Card } from "@/components/screen-list";
import { SourceBadge } from "@/components/source-badge";
import { DIVIDER, UNIT_ICON, UNIT_KIND_LABEL } from "@/components/care-card-parts";

/** A fila do dia é recarregada sozinha neste intervalo enquanto a tela está aberta. */
const QUEUE_REFRESH_MS = 60_000;

/** Abre o app de mapas do aparelho (Google Maps/Apple Maps/Waze — o que estiver configurado como padrão). */
function openInMaps(unit: HealthUnit) {
  const query =
    unit.latitude != null && unit.longitude != null
      ? `${unit.latitude},${unit.longitude}`
      : [unit.name, unit.address].filter(Boolean).join(", ");
  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  Linking.openURL(url).catch(() => {});
}

function callUnit(phone: string) {
  Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`).catch(() => {});
}

export function HealthUnitsScreen() {
  const { data, isLoading, error } = useMeQuery<HealthUnit[]>("health-units", { refreshMs: QUEUE_REFRESH_MS });
  const theme = useTheme();
  const color = theme.colors.primary;

  return (
    <ScreenList
      title="Unidades de Saúde"
      data={data}
      isLoading={isLoading}
      error={error}
      emptyLabel="Nenhuma unidade encontrada."
      keyExtractor={(item) => item.id}
      renderItem={(item) => {
        const kind = item.kind ?? "other";
        const sources = item.sources?.length ? item.sources : [item.sourceSystem];
        return (
          <Card style={{ gap: 12, borderLeftWidth: 4, borderLeftColor: color }}>
            {/* Ícone pelo tipo, nome, tipo e endereço; logos das bases no canto. */}
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: withAlpha(color, "1A"),
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <MaterialCommunityIcons name={UNIT_ICON[kind]} size={22} color={color} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: "700", color: theme.colors.textPrimary }}>{item.name}</Text>
                <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{UNIT_KIND_LABEL[kind]}</Text>
                {item.address && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Ionicons name="location-outline" size={12} color={theme.colors.textSecondary} />
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary, flex: 1 }}>{item.address}</Text>
                  </View>
                )}
              </View>
              <View style={{ alignItems: "flex-end", gap: 4 }}>
                {sources.map((source) => (
                  <SourceBadge key={source} source={source} />
                ))}
              </View>
            </View>

            {/* Fila de hoje (e-SUS PEC): acolhimento e consulta. */}
            {item.queue && (
              <View style={[DIVIDER, { gap: 8 }]}>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <QueueTile
                    icon="clipboard-pulse-outline"
                    value={item.queue.awaitingTriage}
                    label="Aguardando acolhimento"
                    hint="ainda não classificados"
                    color={theme.colors.warning}
                  />
                  <QueueTile
                    icon="doctor"
                    value={item.queue.awaitingConsultation}
                    label="Aguardando consulta"
                    hint="médico ou enfermeiro"
                    color={theme.colors.primary}
                  />
                </View>
                <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>
                  Fila de hoje · atualizado às{" "}
                  {new Date(item.queue.updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                </Text>
              </View>
            )}

            <View style={[DIVIDER, { flexDirection: "row", gap: 16 }]}>
              <Pressable onPress={() => openInMaps(item)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Ionicons name="map-outline" size={14} color={theme.colors.primary} />
                <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: "600" }}>Abrir no mapa</Text>
              </Pressable>
              {item.phone && (
                <Pressable onPress={() => callUnit(item.phone!)} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Ionicons name="call-outline" size={14} color={theme.colors.primary} />
                  <Text style={{ color: theme.colors.primary, fontSize: 12, fontWeight: "600" }}>{item.phone}</Text>
                </Pressable>
              )}
            </View>
          </Card>
        );
      }}
    />
  );
}

function QueueTile({
  icon,
  value,
  label,
  hint,
  color,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  value: number;
  label: string;
  hint: string;
  color: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      style={{ flex: 1, backgroundColor: withAlpha(color, "0D"), borderRadius: 12, padding: 10, gap: 2 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <MaterialCommunityIcons name={icon} size={18} color={color} />
        <Text style={{ fontSize: 22, fontWeight: "800", color }}>{value}</Text>
      </View>
      <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.textPrimary }}>{label}</Text>
      <Text style={{ fontSize: 10, color: theme.colors.textSecondary }}>{hint}</Text>
    </View>
  );
}
