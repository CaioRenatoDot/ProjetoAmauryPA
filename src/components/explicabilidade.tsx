"use client";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { Allocation, ConstraintCheck } from "@/engine/types";

// Painel de explicabilidade — T-042, RF-10 e RF-11.
//
// A regra visual que importa: `NOT_MET` NÃO pode parecer `PASS`. D-27 criou o
// status para que uma restrição flexível sacrificada tivesse onde ser
// registrada; se na tela ela sair com a mesma cor e o mesmo ícone de "atendida",
// o esforço se perde no último metro e o usuário lê conformidade onde houve
// escolha.

const ESTILO_CHECK: Record<
  ConstraintCheck["status"],
  { rotulo: string; classe: string; simbolo: string }
> = {
  PASS: {
    rotulo: "atendida",
    simbolo: "✓",
    classe: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  NOT_MET: {
    rotulo: "NÃO ATENDIDA",
    simbolo: "!",
    classe: "border-amber-600/50 bg-amber-500/15 text-amber-800 dark:text-amber-200",
  },
  NOT_APPLICABLE: {
    rotulo: "não aplicável",
    simbolo: "–",
    classe: "border-muted bg-muted/40 text-muted-foreground",
  },
};

const FATOR_LEGIVEL: Record<string, string> = {
  FIT: "melhor aproveitamento da sala",
  PREFERRED_FLOOR: "andar preferido da equipe",
  PROXIMITY: "proximidade com as parceiras",
  SPECIALTY_WASTE: "evitou desperdiçar sala especializada",
  SECTOR_CENTROID: "proximidade com o restante do setor",
  ONLY_CANDIDATE: "única sala viável",
  TIE_BREAK_ID: "empate técnico, desempate por identificador",
  PINNED: "fixada pelo Coordenador Geral",
};

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export function PainelExplicabilidade({ alocacao }: { alocacao: Allocation }) {
  const e = alocacao.explanation;
  const sacrificadas = e.checks.filter((c) => c.status === "NOT_MET");

  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="text-base font-semibold">
          {alocacao.teamName} → sala {alocacao.roomCode}
        </h3>
        <p className="text-muted-foreground">
          {alocacao.teamSize} pessoas · capacidade {alocacao.capacity} · andar {alocacao.floor} ·
          turno {alocacao.shift} · ocupação prevista {pct(alocacao.occupancy)}
        </p>
      </div>

      <div className="bg-muted/40 rounded-md border p-3">
        <p className="leading-relaxed">{e.summary}</p>
        <p className="text-muted-foreground mt-2 text-xs">
          Fator decisivo: <span className="font-medium">{FATOR_LEGIVEL[e.decidingFactor]}</span> ·{" "}
          {e.alternativesEvaluated} candidata(s) avaliada(s)
        </p>
      </div>

      {/* O aviso vem ANTES da lista: quem olha rápido precisa ver o que foi
          sacrificado sem ter de ler linha a linha. */}
      {sacrificadas.length > 0 && (
        <div className="rounded-md border border-amber-600/50 bg-amber-500/10 p-3">
          <p className="text-xs font-semibold tracking-wide text-amber-800 uppercase dark:text-amber-200">
            Esta alocação sacrificou {sacrificadas.length} restrição(ões) flexível(eis)
          </p>
          <ul className="mt-1 space-y-0.5 text-amber-900 dark:text-amber-100">
            {sacrificadas.map((c, i) => (
              <li key={`${c.constraint}-${i}`}>
                <span className="font-medium">{c.constraint}</span> — {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="mb-2 font-medium">Verificação das restrições</h4>
        <ul className="space-y-1">
          {e.checks.map((c, i) => {
            const estilo = ESTILO_CHECK[c.status];
            return (
              <li
                key={`${c.constraint}-${i}`}
                className={`flex items-start gap-2 rounded-md border px-2 py-1.5 ${estilo.classe}`}
              >
                <span className="font-mono text-xs leading-5 font-bold">{estilo.simbolo}</span>
                <span className="flex-1">
                  <span className="font-medium">{c.constraint}</span>
                  <span className="ml-1 text-xs opacity-75">({c.severity})</span>
                  <span className="ml-2 text-xs tracking-wide uppercase">{estilo.rotulo}</span>
                  <br />
                  <span className="text-xs opacity-90">{c.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <Separator />

      <div>
        <h4 className="mb-2 font-medium">
          Alternativas rejeitadas
          {e.topAlternatives.length === 0 && (
            <span className="text-muted-foreground ml-2 text-xs font-normal">
              nenhuma — não havia outra sala viável
            </span>
          )}
        </h4>
        {e.topAlternatives.length > 0 && (
          <ul className="space-y-1">
            {e.topAlternatives.map((a) => (
              <li
                key={a.roomId}
                className="flex items-baseline justify-between gap-3 border-b py-1"
              >
                <span>
                  Sala {a.roomCode}{" "}
                  <span className="text-muted-foreground text-xs">
                    (capacidade {a.capacity}) — {a.reason}
                  </span>
                </span>
                <Badge variant="outline" className="font-mono">
                  {a.score.toFixed(1)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
