import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0908",
};

export const metadata: Metadata = {
  title: "Döner Station Höxter – Kebab, Dürüm & Lieferservice am Kaufland",
  description:
    "Döner Station by Burak Döner & Co. – Kebab, Dürüm, International Signature Kebab und mehr am Kaufland in Höxter. Abholung und Lieferservice in Höxter und Umgebung. Telefon 05271 / 6949020.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
