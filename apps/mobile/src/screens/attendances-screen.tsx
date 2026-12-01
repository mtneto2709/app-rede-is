import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import type { Attendance, AttendanceCategory, Document, HealthUnitKind } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { useTheme } from "@/theme/theme-provider";
import { withAlpha } from "@/theme/tone";
import { ScreenList, Card } from "@/components/screen-list";
import { SourceBadge } from "@/components/source-badge";
import { DocumentViewer, TYPE_ICON, TYPE_LABEL } from "@/screens/documents-screen";

type ToneKey = "primary" | "secondary" | "success" | "warning" | "danger";

/** Cor da borda por categoria de atendimento — mesma classificação usada no backend (ver AttendanceCategory). */
const CATEGORY_TONE: Record<AttendanceCategory, ToneKey> = {
  consultation: "primary",
  procedure: "warning",
  homeVisit: "success",
  prenatal: "secondary",
  vaccination: "success",
  dental: "secondary",
  childCare: "secondary",
  exam: "secondary",
  dressing: "danger",
  group: "warning",
  other: "primary",
};

/** Ícone por tipo de unidade (ver HealthUnitKind). */
const UNIT_ICON: Record<HealthUnitKind, keyof typeof MaterialCommunityIcons.glyphMap> = {
  primaryCare: "home-plus-outline",
  hospital: "hospital-building",
  emergency: "ambulance",
  caps: "head-heart-outline",
  specialty: "stethoscope",
  dental: "tooth-outline",
  laboratory: "flask-outline",
  pharmacy: "pill",
  other: "hospital-marker",
};

const formatTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--";

export function AttendancesScreen() {
  const { data, isLoading, error } = useMeQuery<Attendance[]>("attendances");
  const theme = useTheme();
  const [openDoc, setOpenDoc] = useState<Document | null>(null);
  const divider = { borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.05)", paddingTop: 8 } as const;

  return (
    <>
      <ScreenList
        title="Atendimentos"
        data={data}
        isLoading={isLoading}
        error={error}
        emptyLabel="Nenhum atendimento encontrado."
        keyExtractor={(item) => item.id}
        renderItem={(item) => {
          const color = theme.colors[CATEGORY_TONE[item.category]];
          const professionals = item.professionals ?? [];
          const documents = item.documents ?? [];
          const sources = item.sources?.length ? item.sources : [item.sourceSystem];

          return (
            <Card style={{ gap: 12, borderLeftWidth: 4, borderLeftColor: color }}>
              {/* Unidade (ícone pelo tipo), tipo de atendimento e data; logos das bases no canto. */}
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
                  <MaterialCommunityIcons name={UNIT_ICON[item.healthUnitKind ?? "other"]} size={22} color={color} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: "700", color: theme.colors.textPrimary }}>
                    {item.healthUnitName ?? "Unidade não informada"}
                  </Text>
                  <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{item.typeLabel ?? "Atendimento"}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Ionicons name="calendar-outline" size={12} color={theme.colors.textSecondary} />
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                      {new Date(item.occurredAt).toLocaleDateString("pt-BR")}
                    </Text>
                  </View>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  {sources.map((source) => (
                    <SourceBadge key={source} source={source} />
                  ))}
                </View>
              </View>

              {/* Profissionais por horário: hora, nome e CBO. */}
              {professionals.length > 0 && (
                <View style={[divider, { gap: 6 }]}>
                  {professionals.map((professional, index) => (
                    <View key={`${professional.name}-${professional.startedAt}-${index}`} style={{ flexDirection: "row", gap: 8 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color, width: 40 }}>{formatTime(professional.startedAt)}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textPrimary }}>
                          {professional.name ?? "Profissional não identificado"}
                        </Text>
                        {professional.cbo && (
                          <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{professional.cbo}</Text>
                        )}
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {(item.ciap2 || item.diagnosis) && (
                <View
                  style={{
                    flexDirection: "row",
                    gap: 8,
                    backgroundColor: withAlpha(theme.colors.secondary, "0D"),
                    borderRadius: 12,
                    padding: 10,
                  }}
                >
                  <Ionicons name="medical-outline" size={16} color={theme.colors.secondary} style={{ marginTop: 1 }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    {item.ciap2 && (
                      <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>
                        <Text style={{ fontWeight: "700" }}>CIAP2: </Text>
                        {item.ciap2}
                      </Text>
                    )}
                    {item.diagnosis && (
                      <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>
                        <Text style={{ fontWeight: "700" }}>CID10: </Text>
                        {item.diagnosis}
                      </Text>
                    )}
                  </View>
                </View>
              )}

              {/* Documentos emitidos no atendimento. */}
              {documents.length > 0 && (
                <View style={[divider, { flexDirection: "row", flexWrap: "wrap", gap: 8 }]}>
                  {documents.map((doc) => (
                    <Pressable
                      key={doc.id}
                      onPress={() => setOpenDoc(doc)}
                      accessibilityRole="button"
                      accessibilityLabel={`Abrir ${TYPE_LABEL[doc.type]}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        borderWidth: 1,
                        borderColor: withAlpha(theme.colors.primary, "40"),
                        backgroundColor: withAlpha(theme.colors.primary, "0D"),
                        borderRadius: 999,
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                      }}
                    >
                      <Ionicons name={TYPE_ICON[doc.type]} size={14} color={theme.colors.primary} />
                      <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.primary }}>{TYPE_LABEL[doc.type]}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </Card>
          );
        }}
      />
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </>
  );
}
