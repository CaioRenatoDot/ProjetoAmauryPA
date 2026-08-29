"use client";

import {
  Armchair,
  Building2,
  DoorOpen,
  Gauge,
  LayoutDashboard,
  LayoutGrid,
  ShieldAlert,
  UserX,
  Users,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useAnimacaoPermitida } from "@/components/animacao";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Indicador, TituloPagina, Vazio } from "@/components/layout-comum";
import type { Allocation, AllocationResult } from "@/engine/types";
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
const CHEIO = {
  limite: 1.01,
  rotulo: "cheio",
  classe: "bg-warning/70",
  texto: "text-warning-foreground",
} as const;
const FAIXAS = [
  { limite: 0, rotulo: "vazio", classe: "bg-muted", texto: "text-muted-foreground" },
  { limite: 0.5, rotulo: "subutilizado", classe: "bg-chart-2/45", texto: "text-foreground" },
  { limite: 0.85, rotulo: "adequado", classe: "bg-success/60", texto: "text-foreground" },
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

  if (carregando)
    return (
      <Envoltorio>
        <Vazio icone={LayoutDashboard} titulo="Carregando…" texto="Buscando a alocação vigente." />
      </Envoltorio>
    );
  if (atual?.resultado == null || atual.run === null) {
    // Sem alocação aceita, não há indicadores. Zeros aqui pareceriam resultado.
    return (
      <Envoltorio>
        <Vazio
          icone={LayoutDashboard}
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
        icone={LayoutDashboard}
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
          icone={Building2}
          numero={r.metrics.buildingOccupancy}
          formatar={pct}
          nota="pessoas-slot ÷ capacidade × 2 turnos"
          ordem={0}
        />
        <Indicador
          rotulo="Aproveitamento dos espaços em uso"
          icone={Gauge}
          numero={r.metrics.O}
          formatar={pct}
          nota="só os slots ocupados"
          ordem={1}
        />
        <Indicador
          rotulo="Assentos ociosos"
          icone={Armchair}
          numero={r.metrics.idleSeats}
          formatar={(n) => String(Math.round(n))}
          nota="dentro dos slots ocupados"
          ordem={2}
        />
        <Indicador
          rotulo="Pontuação (J)"
          icone={Gauge}
          numero={r.score}
          formatar={(n) => n.toFixed(2)}
          nota="0 a 100"
          destaque
          ordem={3}
        />
        <Indicador
          rotulo="Pessoas alocadas"
          icone={Users}
          numero={pessoasAlocadas}
          formatar={(n) => String(Math.round(n))}
          nota={`de ${pessoasAlocadas + pessoasFora} que disputam espaço`}
          ordem={4}
        />
        <Indicador
          rotulo="Equipes sem sala"
          icone={UserX}
          numero={r.unallocated.length}
          formatar={(n) => `${Math.round(n)}/${total}`}
          nota={`${pessoasFora} pessoas`}
          tom={r.unallocated.length > 0 ? "atencao" : "positivo"}
          ordem={5}
        />
        <Indicador
          rotulo="Slots ocupados"
          icone={LayoutGrid}
          numero={slotsOcupados}
          formatar={(n) => `${Math.round(n)}/${slotsTotais}`}
          nota={`${slotsTotais - slotsOcupados} livres`}
          ordem={6}
        />
        <Indicador
          rotulo="Restrições violadas"
          icone={ShieldAlert}
          valor={`${r.metrics.hardViolations} rígidas · ${r.metrics.softViolations} flexíveis`}
          nota="rígidas devem ser sempre 0"
          tom={r.metrics.hardViolations > 0 ? "risco" : "neutro"}
          ordem={7}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ocupação por andar</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {andares.map(([andar, e], i) => {
            const taxa = e.total === 0 ? 0 : e.ocupados / e.total;
            return (
              <BarraAndar
                key={andar}
                andar={andar}
                taxa={taxa}
                ocupados={e.ocupados}
                total={e.total}
                ordem={i}
              />
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <DoorOpen className="size-4" aria-hidden />
            Mapa dos andares
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {FAIXAS.map((f) => (
              <span
                key={f.rotulo}
                className="text-muted-foreground flex items-center gap-1.5 text-xs"
              >
                <span
                  className={cn("border-border/60 inline-block size-3 rounded border", f.classe)}
                />
                {f.rotulo}
              </span>
            ))}
            <span className="text-muted-foreground/70 ml-auto text-xs">
              a escala é a ocupação da sala: pessoas ÷ capacidade
            </span>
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
                  .map((s) => (
                    <CelulaSala key={s.id} sala={s} alocacao={alocacaoPorSala.get(s.id)} />
                  ))}
              </div>
            </div>
          ))}
          {salaPorId.size === 0 && <p className="text-muted-foreground text-sm">Sem salas.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function BarraAndar({
  andar,
  taxa,
  ocupados,
  total,
  ordem,
}: {
  andar: number;
  taxa: number;
  ocupados: number;
  total: number;
  ordem: number;
}) {
  const animar = useAnimacaoPermitida();
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-muted-foreground w-16 shrink-0">Andar {andar}</span>
      <div className="bg-muted h-4 flex-1 overflow-hidden rounded">
        <motion.div
          className={cn("h-full", faixaDe(taxa).classe)}
          // A barra cresce na entrada: a proporção é lida antes do número.
          initial={animar ? { width: 0 } : false}
          animate={{ width: `${taxa * 100}%` }}
          transition={{ duration: 0.5, delay: ordem * 0.04, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <span className="w-24 shrink-0 text-right tabular-nums">
        {ocupados}/{total} slots
      </span>
    </div>
  );
}

/**
 * Célula do mapa. O balão substitui o `title` nativo, que só aparece depois de
 * um segundo de espera e não cabia as quatro informações que interessam:
 * quem ocupa, quantas pessoas, de que capacidade e a que taxa.
 */
function CelulaSala({ sala, alocacao }: { sala: Sala; alocacao: Allocation | undefined }) {
  const taxa = alocacao === undefined ? 0 : alocacao.occupancy;
  const faixa = faixaDe(taxa);
  const descricao =
    alocacao === undefined
      ? `Sala ${sala.code}, capacidade ${sala.capacity}, livre`
      : `Sala ${sala.code}, capacidade ${sala.capacity}, ${alocacao.teamName}, ${alocacao.teamSize} pessoas, ${Math.round(taxa * 100)}%`;

  return (
    <span className="group/sala relative">
      <span
        aria-label={descricao}
        className={cn(
          "border-border/50 flex size-9 cursor-default items-center justify-center rounded border font-mono text-[10px] transition-transform group-hover/sala:scale-110",
          faixa.classe,
          faixa.texto,
        )}
      >
        {sala.code}
      </span>
      <span
        role="tooltip"
        className="bg-popover text-popover-foreground pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 hidden w-52 -translate-x-1/2 rounded-lg border p-2 text-left text-xs shadow-md group-hover/sala:block"
      >
        <span className="block font-mono font-semibold">Sala {sala.code}</span>
        <span className="text-muted-foreground block">
          andar {sala.floor} · capacidade {sala.capacity}
        </span>
        {alocacao === undefined ? (
          <span className="text-muted-foreground mt-1 block italic">nenhuma equipe alocada</span>
        ) : (
          <>
            <span className="mt-1 block font-medium">{alocacao.teamName}</span>
            <span className="text-muted-foreground block">
              {alocacao.teamSize} pessoas · turno {alocacao.shift}
            </span>
            <span className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">ocupação</span>
              <span className="numero-indicador">{Math.round(taxa * 100)}%</span>
            </span>
            <span className={cn("mt-1 block h-1 rounded-full", faixa.classe)} />
            <span className="text-muted-foreground block">{faixa.rotulo}</span>
          </>
        )}
      </span>
    </span>
  );
}

function Envoltorio({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl p-6">{children}</div>;
}
