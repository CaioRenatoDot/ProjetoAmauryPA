"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Indicador, TituloPagina, Vazio } from "@/components/layout-comum";
import type { AllocationResult } from "@/engine/types";
import { api } from "@/lib/perfil";
import { cn } from "@/lib/utils";

// T-043 — RF-18, RF-19, RF-20. Lê de CurrentAllocation (D-13).
//
// Os três nomes de ocupação aparecem SEPARADOS e rotulados (D-10). Chamar as
// três de "ocupação" foi o erro que a revisão de spec pegou, e repeti-lo aqui
// desfaria a correção onde ela mais importa: na tela que o Coordenador lê.

interface Sala {
  id: string;
  code: string;
  floor: number;
  capacity: number;
  available: boolean;
}

interface Atual {
  run: { id: string; createdAt: string; teamsAnalyzed: number } | null;
  resultado: AllocationResult | null;
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

// Faixas com as cores semânticas do tema: "cheio" usa o token de atenção, não
// um amber solto — assim a escala continua legível no modo escuro.
const CHEIO = { limite: 1.01, rotulo: "cheio", classe: "bg-warning/70" } as const;
const FAIXAS = [
  { limite: 0, rotulo: "vazio", classe: "bg-muted" },
  { limite: 0.5, rotulo: "subutilizado", classe: "bg-chart-2/45" },
  { limite: 0.85, rotulo: "adequado", classe: "bg-success/60" },
  CHEIO,
] as const;

// Retorno garantido: com noUncheckedIndexedAccess (D-24), `FAIXAS[n]` seria
// `| undefined` e o fallback precisa ser um valor concreto, não um índice.
function faixaDe(ocupacao: number): (typeof FAIXAS)[number] {
  return FAIXAS.find((f) => ocupacao <= f.limite) ?? CHEIO;
}

export default function DashboardPage() {
  const [atual, setAtual] = useState<Atual | null>(null);
  const [salas, setSalas] = useState<Sala[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    void Promise.all([api<Atual>("/api/allocations/current"), api<{ rooms: Sala[] }>("/api/rooms")])
      .then(([a, r]) => {
        setAtual(a);
        setSalas(r.rooms);
      })
      .finally(() => setCarregando(false));
  }, []);

  if (carregando) return <Envoltorio><Vazio titulo="Carregando…" texto="Buscando a alocação vigente." /></Envoltorio>;
  if (atual?.resultado == null || atual.run === null) {
    // Sem alocação aceita, não há indicadores. Zeros aqui pareceriam resultado.
    return (
      <Envoltorio>
        <Vazio
          titulo="Nenhuma alocação vigente"
          texto="Gere uma proposta em Alocação e aceite-a para que o dashboard tenha o que mostrar. Zeros aqui pareceriam resultado."
        />
      </Envoltorio>
    );
  }

  const r = atual.resultado;
  const total = r.allocations.length + r.unallocated.length;
  const pessoasAlocadas = r.allocations.reduce((a, x) => a + x.teamSize, 0);
  const pessoasFora = r.unallocated.reduce((a, x) => a + x.size, 0);
  const disponiveis = salas.filter((s) => s.available);
  const slotsTotais = disponiveis.length * 2;
  const slotsOcupados = r.allocations.reduce((a, x) => a + x.slots.length, 0);

  const porAndar = new Map<number, { ocupados: number; total: number }>();
  for (const s of disponiveis) {
    const e = porAndar.get(s.floor) ?? { ocupados: 0, total: 0 };
    e.total += 2;
    porAndar.set(s.floor, e);
  }
  for (const a of r.allocations) {
    const e = porAndar.get(a.floor);
    if (e !== undefined) e.ocupados += a.slots.length;
  }
  const andares = [...porAndar.entries()].sort((a, b) => a[0] - b[0]);
  const salaPorId = new Map(salas.map((s) => [s.id, s]));
  const alocacaoPorSala = new Map(r.allocations.map((a) => [a.roomId, a]));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <TituloPagina
        titulo="Dashboard"
        descricao={
          <>
            Alocação vigente · execução{" "}
            <span className="font-mono text-xs">{atual.run.id.slice(0, 10)}…</span> ·{" "}
            {new Date(atual.run.createdAt).toLocaleString("pt-BR")}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador
          rotulo="Ocupação do prédio"
          valor={pct(r.metrics.buildingOccupancy)}
          nota="pessoas-slot ÷ capacidade × 2 turnos"
        />
        <Indicador
          rotulo="Aproveitamento dos espaços em uso"
          valor={pct(r.metrics.O)}
          nota="só os slots ocupados"
        />
        <Indicador
          rotulo="Assentos ociosos"
          valor={String(r.metrics.idleSeats)}
          nota="dentro dos slots ocupados"
        />
        <Indicador rotulo="Pontuação (J)" valor={r.score.toFixed(2)} nota="0 a 100" destaque />
        <Indicador
          rotulo="Pessoas alocadas"
          valor={`${pessoasAlocadas}`}
          nota={`de ${pessoasAlocadas + pessoasFora} que disputam espaço`}
        />
        <Indicador
          rotulo="Equipes sem sala"
          valor={`${r.unallocated.length}/${total}`}
          nota={`${pessoasFora} pessoas`}
        />
        <Indicador
          rotulo="Slots ocupados"
          valor={`${slotsOcupados}/${slotsTotais}`}
          nota={`${slotsTotais - slotsOcupados} livres`}
        />
        <Indicador
          rotulo="Restrições violadas"
          valor={`${r.metrics.hardViolations} rígidas · ${r.metrics.softViolations} flexíveis`}
          nota="rígidas devem ser sempre 0"
          tom={r.metrics.hardViolations > 0 ? "risco" : "neutro"}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ocupação por andar</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {andares.map(([andar, e]) => {
            const taxa = e.total === 0 ? 0 : e.ocupados / e.total;
            return (
              <div key={andar} className="flex items-center gap-3 text-sm">
                <span className="text-muted-foreground w-16 shrink-0">Andar {andar}</span>
                <div className="bg-muted h-4 flex-1 overflow-hidden rounded">
                  <div
                    className={cn("h-full", faixaDe(taxa).classe)}
                    style={{ width: `${taxa * 100}%` }}
                  />
                </div>
                <span className="w-24 shrink-0 text-right tabular-nums">
                  {e.ocupados}/{e.total} slots
                </span>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mapa dos andares</CardTitle>
          <div className="text-muted-foreground flex flex-wrap gap-3 text-xs">
            {FAIXAS.map((f) => (
              <span key={f.rotulo} className="flex items-center gap-1">
                <span className={cn("inline-block size-3 rounded-sm", f.classe)} /> {f.rotulo}
              </span>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {andares.map(([andar]) => (
            <div key={andar} className="flex items-start gap-3">
              <span className="text-muted-foreground w-16 shrink-0 pt-1 text-sm">
                Andar {andar}
              </span>
              <div className="flex flex-wrap gap-1">
                {disponiveis
                  .filter((s) => s.floor === andar)
                  .sort((a, b) => a.code.localeCompare(b.code))
                  .map((s) => {
                    const a = alocacaoPorSala.get(s.id);
                    const taxa = a === undefined ? 0 : a.occupancy;
                    return (
                      <span
                        key={s.id}
                        title={
                          a === undefined
                            ? `Sala ${s.code} · capacidade ${s.capacity} · livre`
                            : `Sala ${s.code} · capacidade ${s.capacity} · ${a.teamName} (${a.teamSize}p, ${Math.round(taxa * 100)}%)`
                        }
                        className={cn(
                          "flex size-9 items-center justify-center rounded-sm border font-mono text-[10px]",
                          faixaDe(taxa).classe,
                        )}
                      >
                        {s.code}
                      </span>
                    );
                  })}
              </div>
            </div>
          ))}
          {salaPorId.size === 0 && <p className="text-muted-foreground text-sm">Sem salas.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function Envoltorio({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl p-6">{children}</div>;
}
