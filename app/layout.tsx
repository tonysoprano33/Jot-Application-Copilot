import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Job Application Copilot",
  description: "Dashboard base para perfil, preferencias y CVs.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const acceptLanguage = requestHeaders.get("accept-language")?.toLowerCase() ?? "";
  const lang = acceptLanguage.startsWith("en") ? "en" : "es";

  return (
    <html lang={lang}>
      <body data-locale={lang}>{children}</body>
    </html>
  );
}
