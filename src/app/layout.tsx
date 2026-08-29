import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Cabecalho } from "@/components/cabecalho";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "SIGEC", template: "%s · SIGEC" },
  description: "Sistema Inteligente de Gestão e Otimização de Espaços Corporativos",
};

// Aplica o tema ANTES da primeira pintura. Sem isto a página nasce clara e o
// `useEffect` do cabeçalho a escurece depois — um piscar branco a cada
// navegação, que num painel de indicadores é o bastante para parecer quebrado.
const TEMA_ANTES_DA_PINTURA = `
try {
  var s = localStorage.getItem("sigec:tema");
  var escuro = s === "escuro" || (s === null && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", escuro);
} catch (e) {}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_ANTES_DA_PINTURA }} />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <Cabecalho />
        {children}
      </body>
    </html>
  );
}
