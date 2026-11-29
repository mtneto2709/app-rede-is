import { useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, useWindowDimensions } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { splashImage } from "@/generated/tenant-assets";
import { useTheme } from "@/theme/theme-provider";

/** Tempo que a arte do cliente fica visível ao abrir o app. */
const VISIBLE_MS = 2500;
const FADE_MS = 350;

/**
 * Splash de tela cheia com a arte do cliente (`clients/<slug>/splash.*`),
 * mostrada por cima do app a cada abertura. A splash nativa (só a cor da
 * marca) fica presa até esta imagem carregar, então a transição é direta.
 * O app por baixo já vai montando enquanto isso.
 */
export function AppSplash({ onFinish }: { onFinish: () => void }) {
  const theme = useTheme();
  // Tamanho explícito: só com absoluteFill o iOS desenhava a imagem no
  // tamanho original (1284x2778) a partir do canto, sem ajustar à tela.
  const { width, height } = useWindowDimensions();
  const opacity = useRef(new Animated.Value(1)).current;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    SplashScreen.hideAsync().catch(() => {});
    const timer = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: FADE_MS, useNativeDriver: true }).start(() => onFinish());
    }, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [loaded, opacity, onFinish]);

  // Se a imagem não carregar por algum motivo, não prende o usuário na
  // splash nativa.
  useEffect(() => {
    const fallback = setTimeout(() => setLoaded(true), 1500);
    return () => clearTimeout(fallback);
  }, []);

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.container, { backgroundColor: theme.colors.primary, opacity }]}
    >
      <Image
        source={splashImage}
        style={{ width, height, resizeMode: "cover" }}
        onLoadEnd={() => setLoaded(true)}
        fadeDuration={0}
        accessibilityIgnoresInvertColors
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { zIndex: 1000, elevation: 1000 },
});
