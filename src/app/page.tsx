import {
  AlertTriangle,
  ArrowRight,
  GitCompare,
  LayoutDashboard,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";

const TELAS = [
  {
    href: "/alocacao",
    icone: Sparkles,
    titulo: "Alocação",
    texto: "Gerar a proposta e ler, linha a linha, por que cada sala foi escolhida.",
    destaque: true,
  },
  {
    href: "/dashboard",
    icone: LayoutDashboard,
    titulo: "Dashboard",
    texto: "Indicadores da alocação vigente e o mapa dos 9 andares.",
  },
  {
    href: "/excecoes",
    icone: AlertTriangle,
    titulo: "Exceções",
    texto: "Equipes sem sala, com motivo, causa e encaminhamento calculado.",
  },
  {
    href: "/comparacao",
    icone: GitCompare,
    titulo: "Comparação",
    texto: "Antes × depois e as cinco construções que o portfólio avaliou.",
  },
  {
    href: "/restricoes",
    icone: SlidersHorizontal,
    titulo: "Restrições",
    texto: "Ativar e desativar sem excluir. Rígidas filtram; flexíveis penalizam.",
  },
  {
    href: "/auditoria",
    icone: ScrollText,
    titulo: "Auditoria",
    texto: "Histórico imutável, com hash da entrada e as intervenções manuais.",
  },
];

const PRINCIPIOS = [
  {
    titulo: "Toda recomendação vem com a conta aberta",
    texto:
      "A justificativa traz os números da decisão — “42 ≤ 45”, não “capacidade suficiente” — e confessa o que foi sacrificado.",
  },
  {
    titulo: "Nenhuma equipe some do relatório",
    texto:
      "Quem fica sem sala aparece com motivo, causa e um encaminhamento calculado, não com texto genérico.",
  },
  {
    titulo: "A decisão final é humana",
    texto:
      "Uma sobrescrita que viola restrição rígida é aceita, marcada e registrada. O sistema avisa; ele não bloqueia.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl space-y-10 px-6 py-12">
      <section className="space-y-3">
        <p className="text-primary text-xs font-semibold tracking-widest uppercase">
          Gestão de espaços corporativos
        </p>
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance">
          O sistema recomenda; o Coordenador Geral decide.
        </h1>
        <p className="text-muted-foreground max-w-2xl text-pretty">
          85 equipes, 110 salas, 9 andares. O motor propõe uma distribuição e explica cada escolha —
          inclusive o que ele abriu mão para chegar nela.
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TELAS.map((t) => {
          const Icone = t.icone;
          return (
            <Link key={t.href} href={t.href} className="group">
              <Card
                className={
                  "hover:ring-primary/40 h-full gap-0 py-0 transition-all hover:-translate-y-0.5 hover:shadow-sm" +
                  (t.destaque === true ? " ring-primary/30 bg-accent/40" : "")
                }
              >
                <CardContent className="flex items-start gap-3 px-4 py-4">
                  <span className="bg-accent text-accent-foreground ring-primary/15 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ring-1">
                    <Icone className="size-4" aria-hidden />
                  </span>
                  <div className="space-y-1">
                    <p className="group-hover:text-primary flex items-center gap-1.5 font-medium transition-colors">
                      {t.titulo}
                      <ArrowRight
                        aria-hidden
                        className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-70"
                      />
                    </p>
                    <p className="text-muted-foreground text-sm text-pretty">{t.texto}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </section>

      <section className="grid gap-6 border-t pt-8 sm:grid-cols-3">
        {PRINCIPIOS.map((p) => (
          <div key={p.titulo} className="space-y-1">
            <p className="text-sm font-medium text-balance">{p.titulo}</p>
            <p className="text-muted-foreground text-sm text-pretty">{p.texto}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
