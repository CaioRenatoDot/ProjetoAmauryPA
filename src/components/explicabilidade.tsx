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

// As cores vêm dos TOKENS semânticos do tema, não de classes soltas: é o que
// mantém a distinção PASS/NOT_MET legível também no modo escuro, onde amber
// sobre fundo claro viraria texto ilegível.
const ESTILO_CHECK: Record<
  ConstraintCheck["status"],
  { rotulo: string; classe: string; simbolo: string }
> = {
  PASS: {
    rotulo: "atendida",
    simbolo: "✓",
    classe: "border-success/30 bg-success-surface text-success-foreground",
  },
  NOT_MET: {
    rotulo: "não atendida",
    simbolo: "!",
    classe: "border-warning/45 bg-warning-surface text-warning-foreground",
  },
  NOT_APPLICABLE: {
    rotulo: "não aplicável",
    simbolo: "–",
    classe: "border-border bg-muted/50 text-muted-foreground",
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
        <h3 className="text-base font-semibold text-balance">
          {alocacao.teamName} <span className="text-muted-foreground font-normal">→</span> sala{" "}
          {alocacao.roomCode}
        </h3>
        <p className="text-muted-foreground">
          {alocacao.teamSize} pessoas · capacidade {alocacao.capacity} · andar {alocacao.floor} ·
          turno {alocacao.shift} · ocupação prevista {pct(alocacao.occupancy)}
        </p>
      </div>

      <div className="bg-muted/50 rounded-lg border p-3">
        <p className="leading-relaxed text-pretty">{e.summary}</p>
        <p className="text-muted-foreground mt-2 text-xs">
          Fator decisivo: <span className="font-medium">{FATOR_LEGIVEL[e.decidingFactor]}</span> ·{" "}
          {e.alternativesEvaluated} candidata(s) avaliada(s)
        </p>
      </div>

      {/* O aviso vem ANTES da lista: quem olha rápido precisa ver o que foi
          sacrificado sem ter de ler linha a linha. */}
      {sacrificadas.length > 0 && (
        <div className="border-warning/45 bg-warning-surface text-warning-foreground rounded-md border p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase">
            <span aria-hidden>!</span>
            Sacrificou {sacrificadas.length} restrição(ões) flexível(eis)
          </p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {sacrificadas.map((c, i) => (
              <li key={`${c.constraint}-${i}`}>
                <span className="font-medium">{c.constraint}</span> — {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
          Verificação das restrições
        </h4>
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
        <h4 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">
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
