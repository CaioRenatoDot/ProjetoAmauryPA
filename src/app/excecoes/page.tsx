"use client";

import { ArrowRight, Ban, KeyRound, TriangleAlert, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useAnimacaoPermitida } from "@/components/animacao";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Selo, TituloPagina, Vazio } from "@/components/layout-comum";
import type { AllocationResult, UnallocatedTeam } from "@/engine/types";
import type { Tom } from "@/components/layout-comum";
import { api } from "@/lib/perfil";
import { cn } from "@/lib/utils";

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

interface Estado {
  chave: UnallocatedTeam["state"];
  titulo: string;
  descricao: string;
  /** Severidade: o prédio não comportar é definitivo; perder a disputa, não. */
  tom: Tom;
  icone: LucideIcon;
  classe: string;
}

const ESTADOS: readonly Estado[] = [
  {
    chave: "INFEASIBLE_FROM_START",
    titulo: "O prédio não comporta",
    descricao:
      "Nenhuma sala jamais serviu a estas equipes — a exclusão veio de restrição estática, antes de qualquer disputa.",
    tom: "risco",
    icone: Ban,
    classe: "ring-danger/30",
  },
  {
    chave: "EXHAUSTED_DURING_CONSTRUCTION",
    titulo: "Perdeu a disputa por espaço",
    descricao:
      "Havia salas compatíveis, mas todas foram ocupadas ou bloqueadas por outras equipes durante a construção.",
    tom: "atencao",
    icone: TriangleAlert,
    classe: "ring-warning/35",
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

  if (carregando)
    return (
      <Envoltorio>
        <Vazio icone={TriangleAlert} titulo="Carregando…" texto="Buscando a alocação vigente." />
      </Envoltorio>
    );
  if (atual?.resultado == null) {
    return (
      <Envoltorio>
        <Vazio
          icone={TriangleAlert}
          titulo="Nenhuma alocação vigente"
          texto="Gere e aceite uma proposta em Alocação para ver as exceções."
        />
      </Envoltorio>
    );
  }

  const excecoes = atual.resultado.unallocated;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <TituloPagina
        icone={TriangleAlert}
        titulo="Exceções"
        descricao={`${excecoes.length} equipe(s) sem sala. Cada uma tem motivo, causa e encaminhamento calculado — nenhuma some do relatório (Artigo IV).`}
      />

      {excecoes.length === 0 && (
        <Vazio titulo="Sem exceções" texto="Todas as equipes foram alocadas nesta execução." />
      )}

      {ESTADOS.map((estado) => {
        const doGrupo = excecoes.filter((u) => u.state === estado.chave);
        if (doGrupo.length === 0) return null;
        const Icone = estado.icone;
        return (
          <Card key={estado.chave} className={estado.classe}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Icone
                  className={cn(
                    "size-4 shrink-0",
                    estado.tom === "risco" ? "text-danger" : "text-warning",
                  )}
                  aria-hidden
                />
                {estado.titulo}
                <Selo tom={estado.tom}>{doGrupo.length}</Selo>
              </CardTitle>
              <p className="text-muted-foreground text-sm">{estado.descricao}</p>
            </CardHeader>
            <CardContent className="grid gap-3 lg:grid-cols-2">
              {doGrupo.map((u, i) => (
                <Excecao
                  key={u.teamId}
                  excecao={u}
                  setor={setores.get(u.sectorId) ?? u.sectorId}
                  tom={estado.tom}
                  ordem={i}
                />
              ))}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function Excecao({
  excecao: u,
  setor,
  tom,
  ordem,
}: {
  excecao: UnallocatedTeam;
  setor: string;
  tom: Tom;
  ordem: number;
}) {
  const animar = useAnimacaoPermitida();
  return (
    <motion.div
      initial={animar ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: ordem * 0.04, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "bg-card flex flex-col gap-2 rounded-lg border p-3 text-sm",
        // A cor da borda esquerda repete a severidade do grupo — quem rola a
        // página longe do cabeçalho continua sabendo em qual estado está.
        tom === "risco" ? "border-l-danger/60 border-l-2" : "border-l-warning/60 border-l-2",
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium">
          <Users className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          {u.teamName}
          <span className="text-muted-foreground font-normal">
            · {u.size} pessoas · {setor}
          </span>
        </span>
        <Selo tom="neutro" className="font-mono">
          {u.reasonCode}
        </Selo>
      </div>

      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[5.5rem_1fr]">
        <dt className="rotulo-campo">Motivo</dt>
        <dd className="text-pretty">{u.reason}</dd>
        <dt className="rotulo-campo">Causa</dt>
        <dd className="text-muted-foreground text-pretty">{u.cause}</dd>
        {u.unmetConstraint !== null && (
          <>
            <dt className="rotulo-campo">Restrição</dt>
            <dd className="font-mono text-xs">{u.unmetConstraint}</dd>
          </>
        )}
      </dl>

      {/* O encaminhamento é o que o Coordenador leva da tela — vem em bloco
          próprio, não como mais uma linha da lista de definições. */}
      <div className="bg-accent/50 ring-primary/15 flex items-start gap-2 rounded-md p-2 ring-1">
        <ArrowRight className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
        <div>
          <p className="rotulo-campo">Encaminhamento</p>
          <p className="font-medium text-pretty">{u.suggestion}</p>
        </div>
      </div>

      {/* Os relaxamentos são CALCULADOS (RF-13): cada linha diz quantas salas a
          desativação liberaria. É o que separa encaminhamento de conselho. */}
      {u.relaxations.length > 0 && (
        <div className="border-t pt-2">
          <p className="rotulo-campo flex items-center gap-1.5">
            <KeyRound className="size-3" aria-hidden />
            Relaxamentos que resolveriam
          </p>
          <ul className="mt-1 space-y-0.5">
            {u.relaxations.map((r) => (
              <li key={r.constraintId} className="flex items-baseline justify-between gap-3">
                <span className="text-pretty">{r.description}</span>
                <Selo tom="positivo" className="shrink-0">
                  +{r.roomsUnlocked} sala(s)
                </Selo>
              </li>
            ))}
          </ul>
        </div>
      )}
    </motion.div>
  );
}

function Envoltorio({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl p-6">{children}</div>;
}
