import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/jobs"], disallow: ["/studio", "/dashboard", "/applications", "/settings", "/recruiter", "/admin", "/assessments", "/api/"] }, sitemap: siteUrl("/sitemap.xml") };
}
