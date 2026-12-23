import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ScaleConnect – Hardware Integration Tester",
  description: "Browser-based connectivity tester for electronic weighing scales.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
