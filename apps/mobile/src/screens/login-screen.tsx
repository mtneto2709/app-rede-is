import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Image,
  ActivityIndicator,
  Keyboard,
  ScrollView,
  Platform,
} from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTheme } from "@/theme/theme-provider";
import { useAuth } from "@/lib/auth-context";
import { authApi } from "@/lib/api-client";
import type { RootStackParamList } from "@/navigation/root-navigator";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { logoImage } from "@/generated/tenant-assets";
import { TermsNotice } from "@/components/terms";

type Props = NativeStackScreenProps<RootStackParamList, "Login">;
type Channel = "sms" | "whatsapp" | "email";

const CHANNEL_LABEL: Record<Channel, string> = { sms: "SMS", whatsapp: "WhatsApp", email: "E-mail" };

export function LoginScreen({ navigation }: Props) {
  const theme = useTheme();
  const { setAccessToken } = useAuth();

  const [step, setStep] = useState<"contact" | "code">("contact");
  const [channel, setChannel] = useState<Channel>(theme.auth.otpChannels[0] ?? "sms");
  const [contact, setContact] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const keyboardOpen = keyboardHeight > 0;
  // No Android (edge-to-edge) a altura informada não inclui a barra de
  // navegação, que fica entre o teclado e o app — somamos o inset dela.
  // No iOS a altura já cobre a área do indicador de início.
  const keyboardOverlap = keyboardOpen ? keyboardHeight + (Platform.OS === "android" ? insets.bottom : 0) : 0;
  const scrollRef = useRef<ScrollView>(null);

  // Telas pequenas: se mesmo com a logo reduzida o bloco não couber acima
  // do teclado, rola até o fim para o botão ficar visível.
  useEffect(() => {
    if (keyboardOpen) requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  }, [keyboardOpen]);

  async function handleRequestCode() {
    setError(null);
    setIsSubmitting(true);
    try {
      await authApi.requestOtp(theme.slug, channel, contact);
      setStep("code");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro inesperado");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVerifyCode() {
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await authApi.verifyOtp(theme.slug, channel, contact, code);
      if (result.status === "authenticated" && result.accessToken) {
        setAccessToken(result.accessToken);
      } else if (result.status === "first_access_required" && result.firstAccessToken) {
        navigation.navigate("FirstAccess", { firstAccessToken: result.firstAccessToken });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Código inválido ou expirado");
    } finally {
      setIsSubmitting(false);
    }
  }

  const styles = createStyles(theme);

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          { paddingTop: insets.top + 24, paddingBottom: 24 + Math.max(insets.bottom, keyboardOverlap) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {logoImage !== null && (
          <View style={styles.logoArea}>
            <Image
              source={logoImage}
              style={[styles.logo, keyboardOpen && styles.logoCompact]}
              resizeMode="contain"
              accessibilityRole="image"
              accessibilityLabel={theme.branding.appName}
            />
          </View>
        )}
        <Text style={styles.title}>{theme.branding.appName}</Text>
        <Text style={styles.subtitle}>Acesse seus atendimentos, agendamentos e documentos de saúde.</Text>

        {step === "contact" ? (
          <>
            {theme.auth.otpChannels.length > 1 && (
              <View style={styles.channelRow}>
                {theme.auth.otpChannels.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setChannel(c)}
                    style={[styles.channelButton, channel === c && styles.channelButtonActive]}
                  >
                    <Text style={channel === c ? styles.channelTextActive : styles.channelText}>{CHANNEL_LABEL[c]}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            <TextInput
              style={styles.input}
              placeholder={channel === "email" ? "seuemail@exemplo.com" : "(00) 00000-0000"}
              keyboardType={channel === "email" ? "email-address" : "phone-pad"}
              value={contact}
              onChangeText={setContact}
              autoCapitalize="none"
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={styles.button} onPress={handleRequestCode} disabled={isSubmitting}>
              {isSubmitting ? <ActivityIndicator color={theme.colors.primaryForeground} /> : <Text style={styles.buttonText}>Enviar código</Text>}
            </Pressable>
            <TermsNotice />
          </>
        ) : (
          <>
            <Text style={styles.subtitle}>Digite o código enviado para {contact}.</Text>
            <TextInput
              style={[styles.input, styles.codeInput]}
              placeholder="000000"
              keyboardType="number-pad"
              value={code}
              onChangeText={setCode}
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={styles.button} onPress={handleVerifyCode} disabled={isSubmitting}>
              {isSubmitting ? <ActivityIndicator color={theme.colors.primaryForeground} /> : <Text style={styles.buttonText}>Confirmar</Text>}
            </Pressable>
            <Pressable onPress={() => setStep("contact")}>
              <Text style={styles.linkText}>Usar outro contato</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/**
 * Altura atual do teclado (0 quando fechado). Usado no lugar do
 * KeyboardAvoidingView, que não reagia ao teclado nesta tela (o formulário
 * ficava coberto, com o botão "Enviar código" escondido).
 */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

function createStyles(theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    flex: { flex: 1, backgroundColor: theme.colors.background },
    container: { flexGrow: 1, padding: 24, justifyContent: "center", gap: 12 },
    // Logo e formulário formam um bloco só, centralizado na vertical. Com o
    // teclado aberto o bloco sobe para o espaço livre acima dele e a logo
    // encolhe para tudo continuar visível.
    logoArea: { alignItems: "center", marginBottom: 20 },
    logo: { width: "75%", maxWidth: 300, aspectRatio: 1518 / 373 },
    logoCompact: { width: "50%", maxWidth: 200 },
    title: { fontSize: 20, fontWeight: "600", textAlign: "center", color: theme.colors.textPrimary },
    subtitle: { fontSize: 13, textAlign: "center", color: theme.colors.textSecondary, marginBottom: 8 },
    channelRow: { flexDirection: "row", gap: 8 },
    channelButton: { flex: 1, borderWidth: 1, borderColor: "#00000020", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
    channelButtonActive: { borderColor: theme.colors.primary, backgroundColor: `${theme.colors.primary}15` },
    channelText: { fontSize: 13, color: theme.colors.textSecondary },
    channelTextActive: { fontSize: 13, color: theme.colors.primary, fontWeight: "600" },
    input: { borderWidth: 1, borderColor: "#00000020", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15 },
    codeInput: { textAlign: "center", fontSize: 20, letterSpacing: 6 },
    error: { color: theme.colors.danger, fontSize: 13 },
    button: { backgroundColor: theme.colors.primary, borderRadius: 12, paddingVertical: 14, alignItems: "center" },
    buttonText: { color: theme.colors.primaryForeground, fontWeight: "600" },
    linkText: { color: theme.colors.textSecondary, textAlign: "center", fontSize: 13, marginTop: 4 },
  });
}
