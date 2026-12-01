import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Appointment, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { useTheme } from "@/theme/theme-provider";
import { withAlpha } from "@/theme/tone";
import { Card } from "@/components/screen-list";
import { ScreenHeader } from "@/components/screen-header";
import { CareCardHeader, DocumentButtons, ProfessionalsList } from "@/components/care-card-parts";
import { DocumentViewer } from "@/screens/documents-screen";

const STATUS_LABEL: Record<Appointment["status"], string> = {
  scheduled: "Agendado",
  completed: "Compareceu",
  cancelled: "Cancelado",
  missed: "Faltou",
};

type Tab = "futuros" | "passados";

export function AppointmentsScreen() {
  const { data, isLoading, error } = useMeQuery<Appointment[]>("appointments");
  const theme = useTheme();
  const styles = createStyles(theme);
  const [tab, setTab] = useState<Tab>("futuros");
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

  // Borda e selo da situação: verde = compareceu, vermelho = faltou.
  const statusColor: Record<Appointment["status"], string> = {
    scheduled: theme.colors.primary,
    completed: theme.colors.success,
    cancelled: theme.colors.warning,
    missed: theme.colors.danger,
  };

  const now = Date.now();
  const futuros = data?.filter((a) => new Date(a.scheduledAt).getTime() > now) ?? [];
  const passados = data?.filter((a) => new Date(a.scheduledAt).getTime() <= now) ?? [];
  const items = tab === "futuros" ? futuros : passados;

  return (
    <SafeAreaView style={styles.container} edges={["bottom", "left", "right"]}>
      <ScreenHeader title="Agendamentos" />
      <View style={styles.tabBar}>
        <Pressable
          style={[styles.tabButton, tab === "futuros" && styles.tabButtonActive]}
          onPress={() => setTab("futuros")}
        >
          <Text style={[styles.tabLabel, tab === "futuros" && styles.tabLabelActive]}>Futuros</Text>
        </Pressable>
        <Pressable
          style={[styles.tabButton, tab === "passados" && styles.tabButtonActive]}
          onPress={() => setTab("passados")}
        >
          <Text style={[styles.tabLabel, tab === "passados" && styles.tabLabelActive]}>Passados</Text>
        </Pressable>
      </View>
      {isLoading && <ActivityIndicator style={{ marginTop: 24 }} color={theme.colors.primary} />}
      {error && <Text style={styles.error}>{error}</Text>}
      {!isLoading && items.length === 0 && (
        <Text style={styles.empty}>
          {tab === "futuros" ? "Nenhum agendamento futuro no momento." : "Nenhum agendamento passado encontrado."}
        </Text>
      )}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}
        renderItem={({ item }) => {
          const color = statusColor[item.status];
          return (
            <Card style={{ gap: 12, borderLeftWidth: 4, borderLeftColor: color }}>
              <CareCardHeader
                color={color}
                unitKind={item.healthUnitKind}
                unitName={item.healthUnitName}
                typeLabel={item.typeLabel}
                date={item.scheduledAt}
                sources={item.sources?.length ? item.sources : [item.sourceSystem]}
                extra={
                  <View
                    style={{
                      alignSelf: "flex-start",
                      marginTop: 2,
                      backgroundColor: withAlpha(color, "1A"),
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                    }}
                  >
                    <Text style={{ color, fontSize: 11, fontWeight: "700" }}>{STATUS_LABEL[item.status]}</Text>
                  </View>
                }
              />
              <ProfessionalsList
                professionals={
                  item.professionals?.length
                    ? item.professionals
                    : [{ startedAt: item.scheduledAt, name: item.professionalName, cbo: item.specialty }]
                }
                color={color}
              />
              <DocumentButtons documents={item.documents ?? []} onOpen={setOpenDoc} />
            </Card>
          );
        }}
      />
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </SafeAreaView>
  );
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.colors.background },
    error: { color: theme.colors.danger, paddingHorizontal: 20 },
    empty: { color: theme.colors.textSecondary, paddingHorizontal: 20 },
    tabBar: {
      flexDirection: "row",
      backgroundColor: "rgba(0,0,0,0.05)",
      borderRadius: 999,
      padding: 4,
      marginHorizontal: 20,
      marginVertical: 12,
    },
    tabButton: { flex: 1, paddingVertical: 8, borderRadius: 999, alignItems: "center" },
    tabButtonActive: { backgroundColor: theme.colors.surface },
    tabLabel: { fontSize: 13, fontWeight: "600", color: theme.colors.textSecondary },
    tabLabelActive: { color: theme.colors.primary },
  });
}
