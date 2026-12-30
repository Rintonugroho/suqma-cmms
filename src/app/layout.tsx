import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppPreferencesProvider } from "@/components/AppPreferencesProvider";
import GlobalOriginExpand from "@/components/GlobalOriginExpand";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SUQMA CMMS — Maintenance Control",
  description: "Sistem Manajemen Maintenance, Availability, SPK & Preventive Maintenance — Cable Manufacturing Plant",
  manifest: "/manifest.json",
  icons: {
    icon: "/logo-suqma.png",
    apple: "/logo-suqma.png",
  },
};

const PREF_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('suqma_theme');if(t==='dark'){document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark');}var l=localStorage.getItem('suqma_lang');if(l==='en'){document.documentElement.lang='en';}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREF_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AppPreferencesProvider>
          <GlobalOriginExpand />
          {children}
        </AppPreferencesProvider>
      </body>
    </html>
  );
}
