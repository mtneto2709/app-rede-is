import { useCallback, useState } from "react";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider } from "@/theme/theme-provider";
import { AuthProvider } from "@/lib/auth-context";
import { RootNavigator } from "@/navigation/root-navigator";
import { AppSplash } from "@/components/app-splash";

// Mantém a splash nativa até a splash do app (AppSplash) estar na tela —
// sem isso ela some no primeiro frame e o usuário nunca a vê.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <View style={{ flex: 1 }}>
            <RootNavigator />
            {showSplash && <AppSplash onFinish={handleSplashFinish} />}
          </View>
          <StatusBar style={showSplash ? "light" : "auto"} />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
