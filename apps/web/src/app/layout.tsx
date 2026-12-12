import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GenesisProvider } from "@/components/providers/GenesisProvider";
import { ToastContainer } from "@/components/ui/ToastContainer";
import "./globals.css";

export const metadata: Metadata = {
  title: "Genesis Research Lab",
  description:
    "Autonomous Scientific Research Platform — organize inputs, coordinate verifiable analysis, run isolated simulations and produce traceable research outputs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <GenesisProvider>
          {children}
          <ToastContainer />
        </GenesisProvider>
      </body>
    </html>
  );
}
