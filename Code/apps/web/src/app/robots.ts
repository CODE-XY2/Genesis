import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/privacy", "/terms", "/content-policy", "/acceptable-use", "/contact"],
        disallow: ["/app/", "/login", "/signup", "/forgot-password", "/api/"],
      },
    ],
    sitemap: "/sitemap.xml",
  };
}
