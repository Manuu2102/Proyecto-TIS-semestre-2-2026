// Genera el APK apuntando al backend desplegado (staging en Azure).
// Uso: npm run build:apk   (luego abrir/compilar con Android Studio: npx cap open android)
// Para otro backend: NEXT_PUBLIC_API_URL=http://otra-ip:3001 npm run build:apk
import { execSync } from "node:child_process";

const API_DESPLEGADA = "http://20.80.34.77:3001";

// Las variables del proceso tienen prioridad sobre .env.local (que apunta a localhost).
const env = {
  ...process.env,
  BUILD_APK: "true",
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || API_DESPLEGADA,
};

console.log(`APK → backend: ${env.NEXT_PUBLIC_API_URL}`);
execSync("npx next build", { stdio: "inherit", env });
execSync("npx cap sync android", { stdio: "inherit", env });
