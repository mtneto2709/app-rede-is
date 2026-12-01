import { Pressable, Text, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import type { AttendanceProfessional, Document, HealthUnitKind, SourceSystem } from "@rede-is/shared-types";
import { useTheme } from "@/theme/theme-provider";
import { withAlpha } from "@/theme/tone";
import { SourceBadge } from "@/components/source-badge";
import { TYPE_ICON, TYPE_LABEL } from "@/screens/documents-screen";

/**
 * Partes comuns dos cards de Atendimentos e Agendamentos: cabeçalho com a
 * unidade (ícone pelo tipo), tipo de atendimento, data e logos das bases;
 * lista de profissionais por horário; e botões dos documentos.
 */

/** Ícone por tipo de unidade (ver HealthUnitKind). */
export const UNIT_ICON: Record<HealthUnitKind, keyof typeof MaterialCommunityIcons.glyphMap> = {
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

/** Nome por tipo de unidade (ver HealthUnitKind). */
export const UNIT_KIND_LABEL: Record<HealthUnitKind, string> = {
  primaryCare: "Atenção primária",
  hospital: "Hospital",
  emergency: "Urgência e emergência",
  caps: "CAPS",
  specialty: "Especialidades",
  dental: "Odontologia",
  laboratory: "Laboratório",
  pharmacy: "Farmácia",
  other: "Unidade de saúde",
};

export const DIVIDER = { borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.05)", paddingTop: 8 } as const;

const formatTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "--:--";

export function CareCardHeader({
  color,
  unitKind,
  unitName,
  typeLabel,
  date,
  sources,
  extra,
}: {
  color: string;
  unitKind: HealthUnitKind | undefined;
  unitName: string | null;
  typeLabel: string | null;
  date: string;
  sources: SourceSystem[];
  /** Linha opcional abaixo da data (ex.: situação do agendamento). */
  extra?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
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
        <MaterialCommunityIcons name={UNIT_ICON[unitKind ?? "other"]} size={22} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontWeight: "700", color: theme.colors.textPrimary }}>{unitName ?? "Unidade não informada"}</Text>
        {typeLabel && <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{typeLabel}</Text>}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Ionicons name="calendar-outline" size={12} color={theme.colors.textSecondary} />
          <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{new Date(date).toLocaleDateString("pt-BR")}</Text>
        </View>
        {extra}
      </View>
      <View style={{ alignItems: "flex-end", gap: 4 }}>
        {sources.map((source) => (
          <SourceBadge key={source} source={source} />
        ))}
      </View>
    </View>
  );
}

export function ProfessionalsList({ professionals, color }: { professionals: AttendanceProfessional[]; color: string }) {
  const theme = useTheme();
  if (professionals.length === 0) return null;
  return (
    <View style={[DIVIDER, { gap: 6 }]}>
      {professionals.map((professional, index) => (
        <View key={`${professional.name}-${professional.startedAt}-${index}`} style={{ flexDirection: "row", gap: 8 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color, width: 40 }}>{formatTime(professional.startedAt)}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textPrimary }}>
              {professional.name ?? "Profissional não identificado"}
            </Text>
            {professional.cbo && <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{professional.cbo}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

export function DocumentButtons({ documents, onOpen }: { documents: Document[]; onOpen: (doc: Document) => void }) {
  const theme = useTheme();
  if (documents.length === 0) return null;
  return (
    <View style={[DIVIDER, { flexDirection: "row", flexWrap: "wrap", gap: 8 }]}>
      {documents.map((doc) => (
        <Pressable
          key={doc.id}
          onPress={() => onOpen(doc)}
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
  );
}
