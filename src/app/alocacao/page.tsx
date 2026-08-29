"use client";

import { useEffect, useState } from "react";
import { PainelExplicabilidade } from "@/components/explicabilidade";
import { DialogoSobrescrita } from "@/components/sobrescrita";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Allocation, AllocationResult } from "@/engine/types";
import { api } from "@/lib/perfil";
import { cn } from "@/lib/utils";

// T-041 e T-042. Tudo nesta tela vem da API real; nada é mockado. Enquanto não
// houver execução, a tela diz que não há — em vez de mostrar zeros que pareceriam
// resultado (Artigo IV).

interface RespostaOtimizacao extends AllocationResult {
  runId: string;
  durationMs: number;
  inputHash: string;
}

interface Atual {
  run: { id: string; durationMs: number; createdAt: string } | null;
  resultado: AllocationResult | null;
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export default function AlocacaoPage() {
  const [resultado, setResultado] = useState<RespostaOtimizacao | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [duracao, setDuracao] = useState<number | null>(null);
  const [selecionada, setSelecionada] = useState<Allocation | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [decisao, setDecisao] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sobrescrevendo, setSobrescrevendo] = useState<Allocation | null>(null);
  const [avisoSobrescrita, setAvisoSobrescrita] = useState<string | null>(null);

  // Carrega a alocação vigente, se houver — a tela não nasce vazia depois de o
  // Coordenador já ter aceitado uma execução.
  useEffect(() => {
    void api<Atual>("/api/allocations/current")
      .then((a) => {
        if (a.resultado !== null && a.run !== null) {
          setResultado({
            ...a.resultado,
            runId: a.run.id,
            durationMs: a.run.durationMs,
            inputHash: "",
          });
          setRunId(a.run.id);
          setDuracao(a.run.durationMs);
          setDecisao("ACCEPTED");
        }
      })
      .catch(() => setResultado(null));
  }, []);

  async function otimizar() {
    setCarregando(true);
    setErro(null);
    setSelecionada(null);
    setDecisao(null);
    try {
      const r = await api<RespostaOtimizacao>("/api/optimize", {
        method: "POST",
        body: JSON.stringify({ seed: 42, K: 5 }),
      });
      setResultado(r);
      setRunId(r.runId);
      setDuracao(r.durationMs);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao otimizar.");
    } finally {
      setCarregando(false);
    }
  }

  async function decidir(d: "ACCEPTED" | "REJECTED") {
    if (runId === null) return;
    try {
      await api(`/api/runs/${runId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: d }),
      });
      setDecisao(d);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao registrar a decisão.");
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Alocação</h1>
          <p className="text-muted-foreground text-sm">
            O sistema recomenda; a decisão final é sua (Artigo VI).
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => void otimizar()} disabled={carregando}>
            {carregando ? "Otimizando…" : "Gerar Alocação Otimizada"}
          </Button>
          {resultado !== null && decisao === null && (
            <>
              <Button variant="outline" onClick={() => void decidir("ACCEPTED")}>
                Aceitar
              </Button>
              <Button variant="outline" onClick={() => void decidir("REJECTED")}>
                Rejeitar
              </Button>
            </>
          )}
          {decisao !== null && (
            <Badge variant={decisao === "ACCEPTED" ? "default" : "secondary"}>
              {decisao === "ACCEPTED" ? "Aceita" : "Rejeitada"}
            </Badge>
          )}
        </div>
      </div>

      {avisoSobrescrita !== null && (
        <Alert>
          <AlertTitle>Intervenção registrada</AlertTitle>
          <AlertDescription>
            {avisoSobrescrita} Ela aparece no detalhe desta execução em <strong>Auditoria</strong>.
          </AlertDescription>
        </Alert>
      )}

      {sobrescrevendo !== null && runId !== null && (
        <DialogoSobrescrita
          alocacao={sobrescrevendo}
          runId={runId}
          aberto
          aoFechar={() => setSobrescrevendo(null)}
          aoConcluir={setAvisoSobrescrita}
        />
      )}

      {erro !== null && (
        <Alert variant="destructive">
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {resultado === null ? (
        <Card>
          <CardContent className="text-muted-foreground py-10 text-center text-sm">
            Nenhuma execução ainda. Use <strong>Gerar Alocação Otimizada</strong> para produzir uma
            proposta.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Indicador titulo="Pontuação (J)" valor={resultado.score.toFixed(2)} destaque />
            <Indicador
              titulo="Equipes alocadas"
              valor={`${resultado.allocations.length}/${resultado.allocations.length + resultado.unallocated.length}`}
            />
            <Indicador titulo="Aproveitamento (O)" valor={pct(resultado.metrics.O)} />
            <Indicador
              titulo="Ocupação do prédio"
              valor={pct(resultado.metrics.buildingOccupancy)}
            />
            <Indicador titulo="Assentos ociosos" valor={String(resultado.metrics.idleSeats)} />
            <Indicador
              titulo="Duração"
              valor={duracao === null ? "—" : `${duracao} ms`}
              nota={`construção k=${resultado.winningStart}`}
            />
          </div>

          {resultado.hardViolations.length === 0 ? null : (
            <Alert variant="destructive">
              <AlertTitle>Violações rígidas detectadas</AlertTitle>
              <AlertDescription>
                {resultado.hardViolations.length} — isto é bug de severidade máxima (Artigo III).
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Proposta — {resultado.allocations.length} alocações
                </CardTitle>
                <p className="text-muted-foreground text-xs">
                  Clique numa linha para ver por que aquela sala foi escolhida.
                </p>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-[32rem] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 sticky top-0">
                      <tr className="text-left">
                        <th className="px-3 py-2 font-medium">Equipe</th>
                        <th className="px-3 py-2 font-medium">Pes.</th>
                        <th className="px-3 py-2 font-medium">Sala</th>
                        <th className="px-3 py-2 font-medium">Cap.</th>
                        <th className="px-3 py-2 font-medium">And.</th>
                        <th className="px-3 py-2 font-medium">Turno</th>
                        <th className="px-3 py-2 text-right font-medium">Ocup.</th>
                        <th className="px-3 py-2 font-medium">Justificativa</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {resultado.allocations.map((a) => {
                        const sacrificou = a.explanation.checks.some((c) => c.status === "NOT_MET");
                        return (
                          <tr
                            key={a.teamId}
                            onClick={() => setSelecionada(a)}
                            className={cn(
                              "hover:bg-muted/50 cursor-pointer border-t",
                              selecionada?.teamId === a.teamId && "bg-muted",
                            )}
                          >
                            <td className="px-3 py-1.5">{a.teamName}</td>
                            <td className="px-3 py-1.5 tabular-nums">{a.teamSize}</td>
                            <td className="px-3 py-1.5 font-mono">{a.roomCode}</td>
                            <td className="px-3 py-1.5 tabular-nums">{a.capacity}</td>
                            <td className="px-3 py-1.5 tabular-nums">{a.floor}</td>
                            <td className="px-3 py-1.5 text-xs">{a.shift}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {Math.round(a.occupancy * 100)}%
                            </td>
                            <td className="px-3 py-1.5">
                              {/* O marcador na LISTA, não só no painel: quem varre a
                                  tabela precisa enxergar onde houve troca. */}
                              {sacrificou ? (
                                <span className="rounded border border-amber-600/50 bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-800 dark:text-amber-200">
                                  abriu mão de algo
                                </span>
                              ) : (
                                <span className="text-muted-foreground text-xs">tudo atendido</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setSobrescrevendo(a);
                                }}
                              >
                                Sobrescrever
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:sticky lg:top-6 lg:self-start">
              <CardHeader>
                <CardTitle className="text-base">Por que esta sala?</CardTitle>
              </CardHeader>
              <CardContent>
                {selecionada === null ? (
                  <p className="text-muted-foreground text-sm">Selecione uma alocação na tabela.</p>
                ) : (
                  <PainelExplicabilidade alocacao={selecionada} />
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Indicador({
  titulo,
  valor,
  nota,
  destaque,
}: {
  titulo: string;
  valor: string;
  nota?: string;
  destaque?: boolean;
}) {
  return (
    <Card>
      <CardContent className="px-4 py-3">
        <p className="text-muted-foreground text-xs">{titulo}</p>
        <p className={cn("tabular-nums", destaque ? "text-2xl font-semibold" : "text-lg")}>
          {valor}
        </p>
        {nota !== undefined && <p className="text-muted-foreground text-xs">{nota}</p>}
      </CardContent>
    </Card>
  );
}
