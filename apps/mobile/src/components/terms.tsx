import { Linking, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/theme/theme-provider";

/**
 * Termos de Uso e Política de Privacidade do cliente (`theme.legal`, ver
 * TenantTheme). Sem `legal` configurado, nada é mostrado e o primeiro acesso
 * não pede aceite.
 */

const TERMS_LABEL = "Termos de Uso e Política de Privacidade";

function openTerms(url: string) {
  Linking.openURL(url).catch(() => {});
}

/** Caixa de aceite do primeiro acesso: "Li e aceito os Termos…", com o link para o documento. */
export function TermsAcceptance({ accepted, onChange }: { accepted: boolean; onChange: (value: boolean) => void }) {
  const theme = useTheme();
  const legal = theme.legal;
  if (!legal) return null;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 10,
        backgroundColor: theme.colors.surface,
        borderRadius: 16,
        padding: 16,
      }}
    >
      <Pressable
        onPress={() => onChange(!accepted)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: accepted }}
        accessibilityLabel={`Li e aceito os ${TERMS_LABEL}`}
        hitSlop={8}
      >
        <Ionicons
          name={accepted ? "checkbox" : "square-outline"}
          size={24}
          color={accepted ? theme.colors.primary : theme.colors.textSecondary}
        />
      </Pressable>
      <Text style={{ flex: 1, fontSize: 13, color: theme.colors.textPrimary, lineHeight: 19 }}>
        <Text onPress={() => onChange(!accepted)}>Li e aceito os </Text>
        <Text
          onPress={() => openTerms(legal.termsUrl)}
          accessibilityRole="link"
          style={{ color: theme.colors.primary, fontWeight: "600", textDecorationLine: "underline" }}
        >
          {TERMS_LABEL}
        </Text>
        <Text onPress={() => onChange(!accepted)}>, inclusive o uso dos meus dados de saúde para exibição neste aplicativo.</Text>
      </Text>
    </View>
  );
}

/** Aviso curto com link, para a tela de login. */
export function TermsNotice() {
  const theme = useTheme();
  const legal = theme.legal;
  if (!legal) return null;
  return (
    <Text style={{ fontSize: 12, color: theme.colors.textSecondary, textAlign: "center", marginTop: 4 }}>
      Ao entrar, você concorda com os{" "}
      <Text
        onPress={() => openTerms(legal.termsUrl)}
        accessibilityRole="link"
        style={{ color: theme.colors.primary, fontWeight: "600", textDecorationLine: "underline" }}
      >
        {TERMS_LABEL}
      </Text>
      .
    </Text>
  );
}

/** Item de menu/link para o perfil. */
export function TermsLinkRow() {
  const theme = useTheme();
  const legal = theme.legal;
  if (!legal) return null;
  return (
    <Pressable
      onPress={() => openTerms(legal.termsUrl)}
      accessibilityRole="link"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        backgroundColor: theme.colors.surface,
        borderRadius: 16,
        padding: 16,
      }}
    >
      <Ionicons name="document-text-outline" size={20} color={theme.colors.primary} />
      <Text style={{ flex: 1, fontSize: 14, color: theme.colors.textPrimary }}>{TERMS_LABEL}</Text>
      <Ionicons name="open-outline" size={16} color={theme.colors.textSecondary} />
    </Pressable>
  );
}
