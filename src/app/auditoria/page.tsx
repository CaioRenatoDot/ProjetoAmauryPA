"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/perfil";
import { cn } from "@/lib/utils";

// T-050 e T-051 na mesma tela.
//
// O monitoramento fica no topo porque responde à pergunta "o motor está
// saudável?", e a auditoria abaixo responde "o que aconteceu nesta execução?".
// São a mesma investigação em duas escalas.
//
// Registros de execução são imutáveis (Artigo VII): não há botão de editar nem
// de excluir nesta tela, e não é por esquecimento — o banco recusaria a operação
// por trigger.

interface Run {
  id: string;
  createdAt: string;
  userId: string;
  userRole: string;
  engineVersion: string;
  inputHash: string;
  params: string;
  strategy: string;
  isBaseline: boolean;
  status: string;
  teamsAnalyzed: number;
  teamsAllocated: number;
  teamsUnallocated: number;
  hardViolationCount: number;
  softViolations: number;
  occupancy: number;
  buildingOccupancy: number;
  idleSeats: number;
  score: number;
  durationMs: number;
  budgetExceeded: boolean;
  selectionNote?: string | null;
}

interface Override {
  id: string;
  teamId: string;
  fromRoomId: string | null;
  toRoomId: string | null;
  userId: string;
  justification: string;
  overridesHardConstraint: boolean;
  createdAt: string;
}

interface Decisao {
  id: string;
  decision: string;
  userId: string;
  createdAt: string;
}

interface Detalhe {
  run: Run & { overrides: Override[]; decisions: Decisao[] };
}

interface Metricas {
  execucoes: number;
  ultimaDuracaoMs: number | null;
  p50DuracaoMs: number;
  p95DuracaoMs: number;
  taxaMediaAlocacao: number | null;
  ocupacaoMedia: number | null;
  totalConflitos: number;
  violacoesRigidas: number;
  intervencoesManuais: number;
  erros: number;
  serie: { runId: string; taxaAlocacao: number; durationMs: number; score: number }[];
}

export default function AuditoriaPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [metricas, setMetricas] = useState<Metricas | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [usuario, setUsuario] = useState("");

  useEffect(() => {
    void api<{ runs: Run[] }>("/api/runs").then((r) => setRuns(r.runs));
    void api<Metricas>("/api/metrics").then(setMetricas);
  }, []);

  async function filtrar() {
    const q = usuario.trim() === "" ? "" : `?userId=${encodeURIComponent(usuario.trim())}`;
    setRuns((await api<{ runs: Run[] }>(`/api/runs${q}`)).runs);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Auditoria e monitoramento</h1>
        <p className="text-muted-foreground text-sm">
          Toda execução gera registro imutável com autor, parâmetros e hash da entrada (Artigo VII).
        </p>
      </div>

      {metricas !== null && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Motor de alocação</CardTitle>
            <p className="text-muted-foreground text-xs">
              Execuções de baseline ficam de fora destes agregados — incluí-las mediria a heurística
              ingênua junto com o motor (D-14).
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Metrica titulo="Execuções" valor={String(metricas.execucoes)} />
              <Metrica
                titulo="Última duração"
                valor={metricas.ultimaDuracaoMs === null ? "—" : `${metricas.ultimaDuracaoMs} ms`}
              />
              <Metrica
                titulo="p50 / p95"
                valor={`${metricas.p50DuracaoMs} / ${metricas.p95DuracaoMs} ms`}
              />
              <Metrica
                titulo="Taxa média de alocação"
                valor={
                  metricas.taxaMediaAlocacao === null
                    ? "—"
                    : `${(metricas.taxaMediaAlocacao * 100).toFixed(1)}%`
                }
              />
              <Metrica
                titulo="Ocupação média"
                valor={
                  metricas.ocupacaoMedia === null
                    ? "—"
                    : `${(metricas.ocupacaoMedia * 100).toFixed(1)}%`
                }
              />
              <Metrica titulo="Conflitos flexíveis" valor={String(metricas.totalConflitos)} />
              <Metrica
                titulo="Violações rígidas"
                valor={String(metricas.violacoesRigidas)}
                alerta={metricas.violacoesRigidas > 0}
              />
              <Metrica titulo="Intervenções manuais" valor={String(metricas.intervencoesManuais)} />
              <Metrica
                titulo="Erros do motor"
                valor={String(metricas.erros)}
                alerta={metricas.erros > 0}
              />
            </div>

            {metricas.serie.length > 1 && (
              <div>
                <p className="text-muted-foreground mb-1 text-xs">
                  Últimas {metricas.serie.length} execuções — taxa de alocação
                </p>
                <div className="flex h-16 items-end gap-0.5">
                  {metricas.serie.map((p) => (
                    <div
                      key={p.runId}
                      title={`${(p.taxaAlocacao * 100).toFixed(1)}% · ${p.durationMs} ms · J ${p.score.toFixed(1)}`}
                      className="bg-primary/60 min-w-1 flex-1 rounded-t"
                      style={{ height: `${Math.max(4, p.taxaAlocacao * 100)}%` }}
                    />
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">Histórico de execuções ({runs.length})</CardTitle>
          <div className="flex gap-2">
            <input
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void filtrar()}
              placeholder="Filtrar por usuário"
              className="border-input bg-background rounded-md border px-2 py-1 text-sm"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 sticky top-0">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">Quando</th>
                  <th className="px-3 py-2 font-medium">Autor</th>
                  <th className="px-3 py-2 font-medium">Estratégia</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Alocadas</th>
                  <th className="px-3 py-2 text-right font-medium">J</th>
                  <th className="px-3 py-2 text-right font-medium">ms</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => void api<Detalhe>(`/api/runs/${r.id}`).then(setDetalhe)}
                    className={cn(
                      "hover:bg-muted/50 cursor-pointer border-t",
                      detalhe?.run.id === r.id && "bg-muted",
                    )}
                  >
                    <td className="px-3 py-1.5 text-xs">
                      {new Date(r.createdAt).toLocaleString("pt-BR")}
                    </td>
                    <td className="px-3 py-1.5">{r.userId}</td>
                    <td className="px-3 py-1.5">
                      {r.isBaseline ? (
                        <Badge variant="outline">baseline</Badge>
                      ) : (
                        <Badge variant="secondary">portfólio</Badge>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-xs">{r.status}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {r.teamsAllocated}/{r.teamsAnalyzed}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.score.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.durationMs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {runs.length === 0 && (
            <p className="text-muted-foreground p-6 text-center text-sm">Nenhuma execução.</p>
          )}
        </CardContent>
      </Card>

      {detalhe !== null && <DetalheRun detalhe={detalhe} />}
    </div>
  );
}

function DetalheRun({ detalhe }: { detalhe: Detalhe }) {
  const r = detalhe.run;
  const params = JSON.parse(r.params) as Record<string, unknown>;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Execução {r.id}</CardTitle>
        <p className="text-muted-foreground text-xs">
          {r.engineVersion} · {new Date(r.createdAt).toLocaleString("pt-BR")} · {r.userId} (
          {r.userRole})
        </p>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div>
          <p className="text-muted-foreground text-xs">
            Hash do snapshot de entrada — duas execuções com o mesmo hash partiram dos mesmos dados
            (RF-24)
          </p>
          <p className="font-mono text-xs break-all">{r.inputHash}</p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Campo rotulo="Alocadas" valor={`${r.teamsAllocated}/${r.teamsAnalyzed}`} />
          <Campo rotulo="Pontuação J" valor={r.score.toFixed(2)} />
          <Campo rotulo="Aproveitamento (O)" valor={`${(r.occupancy * 100).toFixed(1)}%`} />
          <Campo rotulo="Ocupação do prédio" valor={`${(r.buildingOccupancy * 100).toFixed(1)}%`} />
          <Campo rotulo="Assentos ociosos" valor={String(r.idleSeats)} />
          <Campo rotulo="Violações rígidas" valor={String(r.hardViolationCount)} />
          <Campo rotulo="Flexíveis não atendidas" valor={String(r.softViolations)} />
          <Campo
            rotulo="Orçamento de tempo"
            valor={r.budgetExceeded ? "ESTOURADO — não reprodutível" : "dentro do limite"}
          />
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs">
            Parâmetros gravados, incluindo os pesos de J (D-15)
          </p>
          <pre className="bg-muted/50 overflow-auto rounded-md p-2 text-xs">
            {JSON.stringify(params, null, 2)}
          </pre>
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs">Decisão</p>
          {r.decisions.length === 0 ? (
            <p className="text-muted-foreground">Ainda não aceita nem rejeitada.</p>
          ) : (
            r.decisions.map((d) => (
              <p key={d.id}>
                <Badge variant={d.decision === "ACCEPTED" ? "default" : "secondary"}>
                  {d.decision === "ACCEPTED" ? "aceita" : "rejeitada"}
                </Badge>{" "}
                por {d.userId} em {new Date(d.createdAt).toLocaleString("pt-BR")}
              </p>
            ))
          )}
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs">
            Sobrescritas manuais ({r.overrides.length})
          </p>
          {r.overrides.length === 0 ? (
            <p className="text-muted-foreground">Nenhuma intervenção nesta execução.</p>
          ) : (
            <ul className="space-y-1">
              {r.overrides.map((o) => (
                <li
                  key={o.id}
                  className={cn(
                    "rounded-md border p-2",
                    o.overridesHardConstraint && "border-red-600/50 bg-red-500/10",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{o.teamId}</span>
                    <span className="text-muted-foreground text-xs">
                      {o.fromRoomId ?? "—"} → {o.toRoomId ?? "—"} · {o.userId} ·{" "}
                      {new Date(o.createdAt).toLocaleString("pt-BR")}
                    </span>
                    {o.overridesHardConstraint && (
                      <Badge variant="destructive">violou restrição rígida</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs">{o.justification}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Metrica({ titulo, valor, alerta }: { titulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className="rounded-md border px-3 py-2">
      <p className="text-muted-foreground text-xs">{titulo}</p>
      <p
        className={cn("text-lg font-semibold tabular-nums", alerta === true && "text-destructive")}
      >
        {valor}
      </p>
    </div>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <p className="text-muted-foreground text-xs">{rotulo}</p>
      <p className="tabular-nums">{valor}</p>
    </div>
  );
}
