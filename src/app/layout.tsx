import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import Nav from "@/components/Nav";
import Header from "@/components/Header";
import HideOnShare from "@/components/HideOnShare";
import UpdateBanner from "@/components/UpdateBanner";
import { APP_VERSION } from "@/lib/version";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Library",
  description: "Scan, catalogue and shelve your home library",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Library", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#8a5a2b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4">
          <Suspense fallback={<div className="mb-3 h-5" />}>
            <HideOnShare>
              <Header />
            </HideOnShare>
          </Suspense>
          {children}
        </main>
        <Suspense fallback={null}>
          <Nav />
        </Suspense>
        <UpdateBanner current={APP_VERSION} />
      </body>
    </html>
  );
}
