import type { Metadata } from "next";
import { Caveat, Work_Sans } from "next/font/google";
import "./globals.css";

const sans = Work_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const display = Caveat({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "700"],
});

export const metadata: Metadata = {
  title: "Excalidraw Clone | Shared whiteboard",
  description: "Sketch on a shared whiteboard with other people in real time.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${display.variable}`}>{children}</body>
    </html>
  );
}
