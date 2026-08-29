"use client";

import { useEffect, useState } from "react";
import { PainelExplicabilidade } from "@/components/explicabilidade";
import { DialogoSobrescrita } from "@/components/sobrescrita";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Indicador, Selo, Tabela, TituloPagina, Vazio } from "@/components/layout-comum";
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
      <TituloPagina
        titulo="Alocação"
        descricao="O sistema recomenda; a decisão final é sua (Artigo VI)."
        acoes={
          <>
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
              <Selo tom={decisao === "ACCEPTED" ? "positivo" : "neutro"}>
                {decisao === "ACCEPTED" ? "Execução aceita" : "Execução rejeitada"}
              </Selo>
            )}
          </>
        }
      />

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
        <Vazio
          titulo="Nenhuma execução ainda"
          texto="Use Gerar Alocação Otimizada para produzir uma proposta. Nada é exibido antes disso — zeros no lugar de dado ausente pareceriam resultado."
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Indicador rotulo="Pontuação (J)" valor={resultado.score.toFixed(2)} destaque />
            <Indicador
              rotulo="Equipes alocadas"
              valor={`${resultado.allocations.length}/${resultado.allocations.length + resultado.unallocated.length}`}
            />
            <Indicador rotulo="Aproveitamento (O)" valor={pct(resultado.metrics.O)} />
            <Indicador rotulo="Ocupação do prédio" valor={pct(resultado.metrics.buildingOccupancy)} />
            <Indicador rotulo="Assentos ociosos" valor={String(resultado.metrics.idleSeats)} />
            <Indicador
              rotulo="Duração"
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
                <Tabela
                  alturaMaxima="max-h-[34rem]"
                  cabecalho={
                    <>
                      <th>Equipe</th>
                      <th>Pes.</th>
                      <th>Sala</th>
                      <th>Cap.</th>
                      <th>And.</th>
                      <th>Turno</th>
                      <th className="!text-right">Ocup.</th>
                      <th>Justificativa</th>
                      <th />
                    </>
                  }
                >
                  <>
                      {resultado.allocations.map((a) => {
                        const sacrificou = a.explanation.checks.some((c) => c.status === "NOT_MET");
                        return (
                          <tr
                            key={a.teamId}
                            onClick={() => setSelecionada(a)}
                            className={cn(
                              "cursor-pointer",
                              selecionada?.teamId === a.teamId &&
                                "bg-accent/60 ring-primary/30 ring-1 ring-inset",
                            )}
                          >
                            <td className="font-medium">{a.teamName}</td>
                            <td>{a.teamSize}</td>
                            <td className="font-mono">{a.roomCode}</td>
                            <td className="text-muted-foreground">{a.capacity}</td>
                            <td className="text-muted-foreground">{a.floor}</td>
                            <td className="text-muted-foreground text-xs">{a.shift}</td>
                            <td className="text-right">{Math.round(a.occupancy * 100)}%</td>
                            <td>
                              {/* O marcador na LISTA, não só no painel: quem varre a
                                  tabela precisa enxergar onde houve troca. */}
                              {sacrificou ? (
                                <Selo tom="atencao">abriu mão de algo</Selo>
                              ) : (
                                <span className="text-muted-foreground text-xs">tudo atendido</span>
                              )}
                            </td>
                            <td className="text-right">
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
                  </>
                </Tabela>
              </CardContent>
            </Card>

            <Card className="lg:sticky lg:top-20 lg:self-start">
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

