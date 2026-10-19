import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "jabotiOS",
    short_name: "jabotiOS",
    description: "Operação simples para pequenas equipes de serviço.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f3ec",
    theme_color: "#173c31",
  };
}
