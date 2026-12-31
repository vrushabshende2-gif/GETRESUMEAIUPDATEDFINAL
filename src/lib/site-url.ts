const productionSiteUrl = "https://www.getresumeai.co.in";

export function siteUrl(path: string) {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  const base = configured || (process.env.NODE_ENV === "production" ? productionSiteUrl : "http://localhost:3000");
  return new URL(path, base).href;
}
