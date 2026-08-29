"use client";

import { CircleAlert, GitCompare, Info, ShieldCheck, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BarraProporcional, Selo, Tabela, TituloPagina, Vazio } from "@/components/layout-comum";
import type { Metrics } from "@/engine/types";
import { api } from "@/lib/perfil";
import { cn } from "@/lib/utils";

// T-045 — RF-21.
//
// A tabela antes × depois é metade da tela. A outra metade, e a mais informativa
// neste seed, é a lista das K candidatas: baseline e otimizado COINCIDEM aqui,
// porque a construção vencedora é o próprio first-fit (D-29). Sem a tabela de
// candidatas, a tela pareceria dizer "não houve otimização" — quando o que houve
// foi escolha entre cinco alternativas medidas, e a ingênua ganhou.

interface Run {
  id: string;
  createdAt: string;
  strategy: string;
  isBaseline: boolean;
  score: number;
  teamsAllocated: number;
}

interface Metrica {
  campo: string;
  baseline: number;
  otimizado: number;
  variacaoPercentual: number | null;
}

interface Comparacao {
  mesmaVersaoDoMotor: boolean;
  mesmaEntrada: boolean;
  metricas: Metrica[];
}

interface Candidata {
  k: number;
  ordenacao: string;
  teamsAllocated: number;
  teamsUnallocated: number;
  score: number;
  metrics: Metrics;
  vencedora: boolean;
  elegivel: boolean;
}

interface Candidatas {
  entradaInalterada: boolean;
  selectionNote: string | null;
  candidatas: Candidata[];
}

const ROTULOS: Record<string, string> = {
  teamsAllocated: "Equipes alocadas",
  teamsUnallocated: "Equipes sem sala",
  occupancy: "Aproveitamento (O)",
  buildingOccupancy: "Ocupação do prédio",
  idleSeats: "Assentos ociosos",
  softViolations: "Restrições flexíveis não atendidas",
  hardViolationCount: "Restrições rígidas violadas",
  score: "Pontuação (J)",
  durationMs: "Duração (ms)",
};

function fmt(campo: string, v: number): string {
  if (campo === "occupancy" || campo === "buildingOccupancy") return `${(v * 100).toFixed(1)}%`;
  if (campo === "score") return v.toFixed(2);
  return String(v);
}

export default function ComparacaoPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [candidatas, setCandidatas] = useState<Candidatas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    void api<{ runs: Run[] }>("/api/runs")
      .then((r) => setRuns(r.runs))
      .finally(() => setCarregando(false));
  }, []);

  const otimizado = runs.find((r) => !r.isBaseline) ?? null;
  const baseline = runs.find((r) => r.isBaseline) ?? null;

  useEffect(() => {
    if (otimizado === null) return;
    void api<Candidatas>(`/api/runs/${otimizado.id}/candidates`)
      .then(setCandidatas)
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : "Falha ao reproduzir."));
  }, [otimizado]);

  async function comparar() {
    if (otimizado === null || baseline === null) return;
    try {
      setComparacao(
        await api<Comparacao>(
          `/api/comparison?baselineRunId=${baseline.id}&optimizedRunId=${otimizado.id}`,
        ),
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao comparar.");
    }
  }

  async function gerarBaseline() {
    try {
      await api("/api/optimize/baseline", { method: "POST", body: "{}" });
      setRuns((await api<{ runs: Run[] }>("/api/runs")).runs);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao gerar baseline.");
    }
  }

  if (carregando)
    return (
      <Envoltorio>
        <Vazio icone={GitCompare} titulo="Carregando…" texto="Buscando o histórico de execuções." />
      </Envoltorio>
    );
  if (otimizado === null) {
    return (
      <Envoltorio>
        <Vazio
          icone={GitCompare}
          titulo="Nenhuma execução do portfólio"
          texto="Gere uma proposta em Alocação para poder comparar."
        />
      </Envoltorio>
    );
  }

  // Escala das barras de J: o maior score entre as candidatas. Escalar por 100
  // (o teto teórico de J) achataria as cinco barras num naco do trilho e
  // esconderia justamente a diferença que a tela existe para mostrar.
  const tetoJ = candidatas === null ? 0 : Math.max(0, ...candidatas.candidatas.map((c) => c.score));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <TituloPagina
        icone={GitCompare}
        titulo="Comparação"
        descricao="A solução entregue contra a heurística ingênua que representa a alocação manual."
        acoes={
          baseline === null ? (
            <Button onClick={() => void gerarBaseline()}>Gerar baseline first-fit</Button>
          ) : (
            <Button onClick={() => void comparar()}>Comparar</Button>
          )
        }
      />

      {erro !== null && (
        <Alert variant="destructive">
          <CircleAlert className="size-4" aria-hidden />
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {comparacao !== null && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Antes × depois</CardTitle>
            <p className="text-muted-foreground text-xs">
              {comparacao.mesmaVersaoDoMotor
                ? "Mesma versão do motor"
                : "ATENÇÃO: versões diferentes do motor — os números não são comparáveis"}{" "}
              ·{" "}
              {comparacao.mesmaEntrada
                ? "mesma entrada (hash idêntico)"
                : "ATENÇÃO: entradas diferentes"}
            </p>
          </CardHeader>
          <CardContent className="p-0">
            <Tabela
              cabecalho={
                <>
                  <th>Indicador</th>
                  <th className="text-right!">Baseline</th>
                  <th className="text-right!">Otimizado</th>
                  <th className="text-right!">Variação</th>
                </>
              }
            >
              {comparacao.metricas.map((m) => (
                <tr key={m.campo}>
                  <td>{ROTULOS[m.campo] ?? m.campo}</td>
                  <td className="text-muted-foreground text-right">{fmt(m.campo, m.baseline)}</td>
                  <td className="text-right font-medium">{fmt(m.campo, m.otimizado)}</td>
                  <td className="text-right">
                    {m.variacaoPercentual === null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      `${m.variacaoPercentual > 0 ? "+" : ""}${m.variacaoPercentual.toFixed(1)}%`
                    )}
                  </td>
                </tr>
              ))}
            </Tabela>
          </CardContent>
        </Card>
      )}

      {candidatas !== null && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              As {candidatas.candidatas.length} construções avaliadas
            </CardTitle>
            <p className="text-muted-foreground text-xs">
              Reproduzidas a partir dos parâmetros auditados desta execução — mesma seed, mesmo
              resultado (Artigo II).{" "}
              {candidatas.entradaInalterada
                ? "Os dados não mudaram desde então."
                : "ATENÇÃO: os dados mudaram desde a execução; a reprodução não corresponde ao run original."}
            </p>
          </CardHeader>
          <CardContent className="p-0">
            <Tabela
              cabecalho={
                <>
                  <th>k</th>
                  <th>Ordenação</th>
                  <th className="text-right!">Alocadas</th>
                  <th className="w-56">J</th>
                  <th className="text-right!">O</th>
                  <th className="text-right!">P</th>
                  <th className="text-right!">S</th>
                  <th>Seleção</th>
                </>
              }
            >
              {candidatas.candidatas.map((c, i) => (
                <tr
                  key={c.k}
                  className={cn(
                    c.vencedora && "bg-success-surface/60",
                    !c.elegivel && "opacity-60",
                  )}
                >
                  <td
                    className={cn(
                      "font-mono",
                      c.vencedora && "border-success border-l-2 font-semibold",
                    )}
                  >
                    {c.k}
                  </td>
                  <td>{c.ordenacao}</td>
                  <td className="text-right">{c.teamsAllocated}</td>
                  {/* A barra põe as cinco construções na mesma escala: a
                      diferença entre 63,60 e 72,14 se lê antes de os números
                      serem comparados dígito a dígito. */}
                  <td>
                    <div className="flex items-center gap-2">
                      <BarraProporcional
                        fracao={tetoJ === 0 ? 0 : c.score / tetoJ}
                        classe={c.vencedora ? "bg-success" : "bg-primary/40"}
                        ordem={i}
                        className="flex-1"
                      />
                      <span
                        className={cn(
                          "numero-indicador w-14 shrink-0 text-right",
                          c.vencedora ? "text-success-foreground text-base" : "text-sm",
                        )}
                      >
                        {c.score.toFixed(2)}
                      </span>
                    </div>
                  </td>
                  <td className="text-muted-foreground text-right">
                    {(c.metrics.O * 100).toFixed(1)}%
                  </td>
                  <td className="text-muted-foreground text-right">{c.metrics.P.toFixed(3)}</td>
                  <td className="text-muted-foreground text-right">{c.metrics.S.toFixed(3)}</td>
                  <td>
                    {c.vencedora ? (
                      <Selo tom="positivo" icone={Trophy}>
                        vencedora
                      </Selo>
                    ) : c.elegivel ? (
                      <span className="text-muted-foreground text-xs">elegível</span>
                    ) : (
                      <Selo tom="atencao" icone={ShieldCheck}>
                        barrada pela dominância
                      </Selo>
                    )}
                  </td>
                </tr>
              ))}
            </Tabela>
          </CardContent>
        </Card>
      )}

      {candidatas !== null && (
        <Alert>
          <Info className="size-4" aria-hidden />
          <AlertTitle>Como ler estes números</AlertTitle>
          <AlertDescription className="space-y-1">
            <p>
              A regra de dominância (D-22) só deixa concorrer construções que não alocam menos
              equipes que o first-fit. Entre as elegíveis, vence a de maior J.
              {candidatas.selectionNote === "DOMINANCE_GUARD_ACTIVE" &&
                " Nesta execução a trava agiu: nenhuma outra candidata qualificou."}
            </p>
            <p>
              Quando o first-fit vence, o portfólio não deixou de funcionar — ele garantiu que a
              solução entregue não é pior que a alocação manual, que é o que D-22 promete. A medição
              sobre o seed está registrada em <code>specs/05-decisoes-arquiteturais.md</code>{" "}
              (D-29).
            </p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

function Envoltorio({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl p-6">{children}</div>;
}
