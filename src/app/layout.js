import "./globals.css";
import { Toaster } from "sonner";
import { SessionProvider } from "@/context/SessionContext";
import AppShell from "@/components/AppShell";

export const metadata = {
  title: "Kualitas Data SE2026",
  description: "Pemeriksaan kode KBLI, NTB minus, data ekstrim, dan konfirmasi data Sensus Ekonomi 2026.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body suppressHydrationWarning className="min-h-screen bg-slate-50 text-slate-900">
        <SessionProvider>
          <AppShell>{children}</AppShell>
          <Toaster position="bottom-right" richColors closeButton />
        </SessionProvider>
      </body>
    </html>
  );
}
