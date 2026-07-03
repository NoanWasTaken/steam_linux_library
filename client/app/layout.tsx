import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

const siteUrl = "https://pivot.noandelatouche.dev";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "PIVOT — Check your Steam library\u2019s compatibility with Linux",
  description:
    "Find out if your Steam games run on Linux. Check ProtonDB tiers and native Linux support for your entire library before making the switch.",
  keywords: [
    "Steam Linux compatibility",
    "ProtonDB",
    "Linux gaming",
    "Steam Proton",
    "Linux game checker",
    "switch to Linux",
    "Steam library Linux",
  ],
  openGraph: {
    title: "PIVOT — Check your Steam library\u2019s compatibility with Linux",
    description:
      "Find out if your Steam games run on Linux. Check ProtonDB tiers and native Linux support for your entire library before making the switch.",
    url: siteUrl,
    siteName: "PIVOT",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PIVOT — Check your Steam library\u2019s compatibility with Linux",
    description:
      "Find out if your Steam games run on Linux. Check ProtonDB tiers and native Linux support for your entire library before making the switch.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        <link rel="preconnect" href="https://shared.akamai.steamstatic.com" />
        <link rel="dns-prefetch" href="https://shared.akamai.steamstatic.com" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "PIVOT",
              url: siteUrl,
              description:
                "Check your Steam library\u2019s Linux compatibility using ProtonDB tiers and native support data.",
              applicationCategory: "UtilityApplication",
              operatingSystem: "Web",
            }),
          }}
        />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
