import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Mi Asesor",
  description: "Tu asistente financiero por WhatsApp, hecho para Argentina",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
