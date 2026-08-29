"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AllocationResult, UnallocatedTeam } from "@/engine/types";
import { api } from "@/lib/perfil";

// T-044 — RF-12 e RF-13.
//
// A tela agrupa pelos DOIS estados de infactibilidade (D-07), porque os
// encaminhamentos são diferentes: "o prédio não comporta" pede mudança física ou
// divisão da equipe; "perdeu a disputa" pede mudança de prioridade ou de
// restrição. Misturar os dois numa lista só devolveria ao Coordenador o problema
// de descobrir qual é qual.

interface Atual {
  run: { id: string } | null;
  resultado: AllocationResult | null;
}

interface Setor {
  id: string;
  name: string;
}

const ESTADOS = [
  {
    chave: "INFEASIBLE_FROM_START" as const,
    titulo: "O prédio não comporta",
    descricao:
      "Nenhuma sala jamais serviu a estas equipes — a exclusão veio de restrição estática, antes de qualquer disputa.",
    classe: "border-destructive/40",
  },
  {
    chave: "EXHAUSTED_DURING_CONSTRUCTION" as const,
    titulo: "Perdeu a disputa por espaço",
    descricao:
      "Havia salas compatíveis, mas todas foram ocupadas ou bloqueadas por outras equipes durante a construção.",
    classe: "border-amber-600/40",
  },
];

export default function ExcecoesPage() {
  const [atual, setAtual] = useState<Atual | null>(null);
  const [setores, setSetores] = useState<Map<string, string>>(new Map());
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    void Promise.all([
      api<Atual>("/api/allocations/current"),
      api<{ sectors: Setor[] }>("/api/sectors"),
    ])
      .then(([a, s]) => {
        setAtual(a);
        setSetores(new Map(s.sectors.map((x) => [x.id, x.name])));
      })
      .finally(() => setCarregando(false));
  }, []);

  if (carregando) return <Aviso texto="Carregando…" />;
  if (atual?.resultado == null) {
    return (
      <Aviso texto="Nenhuma alocação vigente. Gere e aceite uma proposta para ver as exceções." />
    );
  }

  const excecoes = atual.resultado.unallocated;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Exceções</h1>
        <p className="text-muted-foreground text-sm">
          {excecoes.length} equipe(s) sem sala. Toda uma delas tem motivo, causa e encaminhamento
          computado — nenhuma some do relatório (Artigo IV).
        </p>
      </div>

      {excecoes.length === 0 && <Aviso texto="Todas as equipes foram alocadas nesta execução." />}

      {ESTADOS.map((estado) => {
        const doGrupo = excecoes.filter((u) => u.state === estado.chave);
        if (doGrupo.length === 0) return null;
        return (
          <Card key={estado.chave} className={estado.classe}>
            <CardHeader>
              <CardTitle className="text-base">
                {estado.titulo}{" "}
                <span className="text-muted-foreground font-normal">({doGrupo.length})</span>
              </CardTitle>
              <p className="text-muted-foreground text-sm">{estado.descricao}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {doGrupo.map((u) => (
                <Excecao key={u.teamId} excecao={u} setor={setores.get(u.sectorId) ?? u.sectorId} />
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Excecao({ excecao: u, setor }: { excecao: UnallocatedTeam; setor: string }) {
  return (
    <div className="rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">
          {u.teamName}{" "}
          <span className="text-muted-foreground font-normal">
            · {u.size} pessoas · {setor}
          </span>
        </span>
        <Badge variant="outline" className="font-mono text-xs">
          {u.reasonCode}
        </Badge>
      </div>

      <dl className="mt-2 grid gap-1 sm:grid-cols-[7rem_1fr]">
        <dt className="text-muted-foreground text-xs">Motivo</dt>
        <dd>{u.reason}</dd>
        <dt className="text-muted-foreground text-xs">Causa</dt>
        <dd>{u.cause}</dd>
        {u.unmetConstraint !== null && (
          <>
            <dt className="text-muted-foreground text-xs">Restrição</dt>
            <dd className="font-mono text-xs">{u.unmetConstraint}</dd>
          </>
        )}
        <dt className="text-muted-foreground text-xs">Encaminhamento</dt>
        <dd className="font-medium">{u.suggestion}</dd>
      </dl>

      {/* Os relaxamentos são CALCULADOS (RF-13): cada linha diz quantas salas a
          desativação liberaria. É o que separa encaminhamento de conselho. */}
      {u.relaxations.length > 0 && (
        <div className="mt-2 border-t pt-2">
          <p className="text-muted-foreground text-xs">Relaxamentos que resolveriam</p>
          <ul className="mt-1 space-y-0.5">
            {u.relaxations.map((r) => (
              <li key={r.constraintId} className="flex items-baseline justify-between gap-3">
                <span>{r.description}</span>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  +{r.roomsUnlocked} sala(s)
                </Badge>
              </li>
            ))}
          </ul>
        </div>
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
