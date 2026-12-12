import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GenesisProvider } from "@/components/providers/GenesisProvider";
import { ToastContainer } from "@/components/ui/ToastContainer";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3000"),
  title: {
    default: "Genesis Research Lab",
    template: "%s | Genesis Research Lab",
  },
  description:
    "Autonomous Scientific Research Platform — organize inputs, coordinate verifiable analysis, run isolated simulations and produce traceable research outputs.",
  openGraph: {
    title: "Genesis Research Lab",
    description:
      "Multi-user Autonomous Scientific Research Platform with human-supervised planning, verifiable evidence, and isolated Daytona code execution.",
    type: "website",
    siteName: "Genesis Research Lab",
  },
  twitter: {
    card: "summary_large_image",
    title: "Genesis Research Lab",
    description:
      "Autonomous Scientific Research Platform — verifiable scientific research, simulations and traceable deliverables.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen overflow-x-hidden antialiased">
        <GenesisProvider>
          {children}
          <ToastContainer />
        </GenesisProvider>
      </body>
    </html>
  );
}
