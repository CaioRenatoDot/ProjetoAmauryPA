import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

const TELAS = [
  {
    href: "/alocacao",
    titulo: "Alocação",
    texto: "Gerar a proposta e ler a justificativa de cada escolha.",
  },
  {
    href: "/dashboard",
    titulo: "Dashboard",
    texto: "Indicadores da alocação vigente e mapa dos 9 andares.",
  },
  {
    href: "/excecoes",
    titulo: "Exceções",
    texto: "Equipes sem sala, com motivo, causa e encaminhamento.",
  },
  {
    href: "/comparacao",
    titulo: "Comparação",
    texto: "Antes × depois e as construções que o portfólio avaliou.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">SIGEC</h1>
        <p className="text-muted-foreground text-sm">
          Sistema Inteligente de Gestão e Otimização de Espaços Corporativos. O sistema recomenda; o
          Coordenador Geral decide.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {TELAS.map((t) => (
          <Link key={t.href} href={t.href}>
            <Card className="hover:border-foreground/30 h-full transition-colors">
              <CardContent className="px-4 py-3">
                <p className="font-medium">{t.titulo}</p>
                <p className="text-muted-foreground text-sm">{t.texto}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </main>
  );
}
