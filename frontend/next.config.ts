import type { NextConfig } from "next";

// BUILD_APK=true → HTML estático en out/ para empaquetarlo con Capacitor (APK).
// Sin la variable sigue el build standalone que usa Docker.
const esApk = process.env.BUILD_APK === "true";

const nextConfig: NextConfig = esApk
  ? { output: "export", images: { unoptimized: true }, trailingSlash: true }
  : { output: "standalone" };

export default nextConfig;
