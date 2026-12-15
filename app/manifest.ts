import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ALEX — Assistente Pessoal",
    short_name: "ALEX",
    description: "Centro de controlo pessoal ALEX.",
    start_url: "/",
    display: "standalone",
    background_color: "#090d12",
    theme_color: "#090d12",
    lang: "pt-PT",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" }
    ]
  };
}
