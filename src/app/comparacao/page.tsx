"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

  if (carregando) return <Aviso texto="Carregando…" />;
  if (otimizado === null) {
    return <Aviso texto="Nenhuma execução do portfólio ainda. Gere uma proposta em Alocação." />;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Comparação</h1>
          <p className="text-muted-foreground text-sm">
            A solução entregue contra a heurística ingênua que representa a alocação manual.
          </p>
        </div>
        <div className="flex gap-2">
          {baseline === null ? (
            <Button onClick={() => void gerarBaseline()}>Gerar baseline first-fit</Button>
          ) : (
            <Button onClick={() => void comparar()}>Comparar</Button>
          )}
        </div>
      </div>

      {erro !== null && (
        <Alert variant="destructive">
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
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">Indicador</th>
                  <th className="px-3 py-2 text-right font-medium">Baseline</th>
                  <th className="px-3 py-2 text-right font-medium">Otimizado</th>
                  <th className="px-3 py-2 text-right font-medium">Variação</th>
                </tr>
              </thead>
              <tbody>
                {comparacao.metricas.map((m) => (
                  <tr key={m.campo} className="border-t">
                    <td className="px-3 py-1.5">{ROTULOS[m.campo] ?? m.campo}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {fmt(m.campo, m.baseline)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {fmt(m.campo, m.otimizado)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {m.variacaoPercentual === null
                        ? "—"
                        : `${m.variacaoPercentual > 0 ? "+" : ""}${m.variacaoPercentual.toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">k</th>
                  <th className="px-3 py-2 font-medium">Ordenação</th>
                  <th className="px-3 py-2 text-right font-medium">Alocadas</th>
                  <th className="px-3 py-2 text-right font-medium">J</th>
                  <th className="px-3 py-2 text-right font-medium">O</th>
                  <th className="px-3 py-2 text-right font-medium">P</th>
                  <th className="px-3 py-2 text-right font-medium">S</th>
                  <th className="px-3 py-2 font-medium">Seleção</th>
                </tr>
              </thead>
              <tbody>
                {candidatas.candidatas.map((c) => (
                  <tr key={c.k} className={cn("border-t", c.vencedora && "bg-emerald-500/10")}>
                    <td className="px-3 py-1.5 font-mono">{c.k}</td>
                    <td className="px-3 py-1.5">{c.ordenacao}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{c.teamsAllocated}</td>
                    <td className="px-3 py-1.5 text-right font-medium tabular-nums">
                      {c.score.toFixed(2)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {(c.metrics.O * 100).toFixed(1)}%
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {c.metrics.P.toFixed(3)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {c.metrics.S.toFixed(3)}
                    </td>
                    <td className="px-3 py-1.5">
                      {c.vencedora ? (
                        <Badge>vencedora</Badge>
                      ) : c.elegivel ? (
                        <span className="text-muted-foreground text-xs">elegível</span>
                      ) : (
                        <Badge variant="outline" className="text-xs">
                          barrada pela dominância
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {candidatas !== null && (
        <Alert>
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

function Aviso({ texto }: { texto: string }) {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <Card>
        <CardContent className="text-muted-foreground py-10 text-center text-sm">
          {texto}
        </CardContent>
      </Card>
    </div>
  );
}
