import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AI Reel Studio", template: "%s · AI Reel Studio" },
  description: "Beat-synced reels from your music, photos and videos — generated automatically, fully editable.",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0d",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The on-screen keyboard shrinks the layout instead of covering inputs.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark h-dvh">
      <body className="h-dvh overflow-hidden bg-bg text-fg antialiased">{children}</body>
    </html>
  );
}
