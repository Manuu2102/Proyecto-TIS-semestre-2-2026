import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Empaqueta el build estático (out/) como app Android.
 * Generar: BUILD_APK=true + NEXT_PUBLIC_API_URL=<url del backend> → pnpm build → npx cap sync android
 */
const config: CapacitorConfig = {
  appId: "com.edificio.central",
  appName: "Edificio Central",
  webDir: "out",
  // El backend de staging es HTTP plano: la app también se sirve por http (origen http://localhost)
  // para que el WebView no bloquee las llamadas por contenido mixto.
  server: { androidScheme: "http", cleartext: true },
  android: { allowMixedContent: true },
};

export default config;
