import type { MetadataRoute } from "next";

/**
 * Web App Manifest: иконки СинтексПруф для установленного приложения (PWA).
 * PNG сгенерированы из знака src/app/icon.svg. Для iOS отдельно лежит
 * src/app/apple-icon.png — Next.js сам добавит <link rel="apple-touch-icon">.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "СинтексПруф",
    short_name: "СинтексПруф",
    start_url: "/",
    display: "standalone",
    background_color: "#eceef3",
    theme_color: "#eceef3",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
