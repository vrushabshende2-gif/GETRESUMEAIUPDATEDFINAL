import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/jobs"], disallow: ["/studio", "/settings", "/recruiter", "/admin", "/assessments", "/api/"] }, sitemap: "/sitemap.xml" };
}
