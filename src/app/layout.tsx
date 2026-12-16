import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: "WasMan — Connecting Security. Intelligence. Operations.",
  description:
    "Unified security and surveillance platform for land, maritime and aerial operations in Papua New Guinea.",
  applicationName: "WasMan",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-100 text-slate-900 antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
