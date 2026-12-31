import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/jobs", "/sign-in", "/sign-up"].map((path) => ({ url: siteUrl(path) }));
}
