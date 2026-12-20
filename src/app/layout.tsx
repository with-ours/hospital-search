import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hospital Search",
  description: "Find hospitals and healthcare facilities near you",
};

export const viewport: Viewport = {
  // Server-rendered so Safari's Adaptive Dark Mode and Chrome's Auto Dark
  // Theme see it before first paint and leave our own dark theme alone.
  colorScheme: "light dark",
  // Draw under the notch and home indicator; the UI pads itself with
  // env(safe-area-inset-*).
  viewportFit: "cover",
  // Safari 26+ ignores theme-color in tabs, but Chrome on Android and
  // installed web apps still use it. Matches --color-surface.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#131a26" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
