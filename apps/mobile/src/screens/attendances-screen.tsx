import { useState } from "react";
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Attendance, AttendanceCategory, Document } from "@rede-is/shared-types";
import { useMeQuery } from "@/lib/use-me-query";
import { useTheme } from "@/theme/theme-provider";
import { withAlpha } from "@/theme/tone";
import { ScreenList, Card } from "@/components/screen-list";
import { CareCardHeader, DocumentButtons, ProfessionalsList } from "@/components/care-card-parts";
import { DocumentViewer } from "@/screens/documents-screen";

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

export function AttendancesScreen() {
  const { data, isLoading, error } = useMeQuery<Attendance[]>("attendances");
  const theme = useTheme();
  const [openDoc, setOpenDoc] = useState<Document | null>(null);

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
          return (
            <Card style={{ gap: 12, borderLeftWidth: 4, borderLeftColor: color }}>
              <CareCardHeader
                color={color}
                unitKind={item.healthUnitKind}
                unitName={item.healthUnitName}
                typeLabel={item.typeLabel ?? "Atendimento"}
                date={item.occurredAt}
                sources={item.sources?.length ? item.sources : [item.sourceSystem]}
              />
              <ProfessionalsList professionals={item.professionals ?? []} color={color} />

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

              <DocumentButtons documents={item.documents ?? []} onOpen={setOpenDoc} />
            </Card>
          );
        }}
      />
      {openDoc && <DocumentViewer doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </>
  );
}
