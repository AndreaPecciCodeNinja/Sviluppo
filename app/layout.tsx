import type { Metadata } from "next";
import { Fraunces, Outfit } from "next/font/google";
import "./globals.css";

const display = Fraunces({ subsets: ["latin", "latin-ext"], variable: "--font-display" });
const sans = Outfit({ subsets: ["latin", "latin-ext"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "Cruscotto",
  description: "Posta, calendario, ClickUp e OneDrive di Andrea Pecci.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body className={`${display.variable} ${sans.variable}`}>{children}</body>
    </html>
  );
}
