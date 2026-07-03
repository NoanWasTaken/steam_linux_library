import type { Metadata } from "next";

export const metadata: Metadata = {
  alternates: { canonical: "/check" },
  title: "PIVOT — Check your Steam library\u2019s Linux compatibility",
  description:
    "Enter your Steam ID to see which of your games run on Linux with ProtonDB tiers and native support information.",
  openGraph: {
    title: "PIVOT — Check your Steam library\u2019s Linux compatibility",
    description:
      "Enter your Steam ID to see which of your games run on Linux with ProtonDB tiers and native support information.",
  },
  twitter: {
    title: "PIVOT — Check your Steam library\u2019s Linux compatibility",
    description:
      "Enter your Steam ID to see which of your games run on Linux with ProtonDB tiers and native support information.",
  },
};

export default function CheckLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
