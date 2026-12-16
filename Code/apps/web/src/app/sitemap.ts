import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3000";
  const lastModified = new Date("2026-12-12T00:00:00Z");
  return [
    { url: `${base}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/privacy`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/terms`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/content-policy`, lastModified, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/acceptable-use`, lastModified, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/contact`, lastModified, changeFrequency: "monthly", priority: 0.6 },
  ];
}
