"use client";

import { ArrowRight, Pin, TrendingDown } from "lucide-react";
import { motion } from "motion/react";
import { useAnimacaoPermitida } from "@/components/animacao";
import { APARENCIA_CHECK } from "@/components/estado";
import { Separator } from "@/components/ui/separator";
import type { Allocation } from "@/engine/types";
import { cn } from "@/lib/utils";

// Painel de explicabilidade — T-042, RF-10 e RF-11.
//
// A regra visual que importa: `NOT_MET` NÃO pode parecer `PASS`. D-27 criou o
// status para que uma restrição flexível sacrificada tivesse onde ser
// registrada; se na tela ela sair com a mesma cor e o mesmo ícone de "atendida",
// o esforço se perde no último metro e o usuário lê conformidade onde houve
// escolha. Cor e ícone vêm de `estado.tsx`, um lugar só.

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
  const animar = useAnimacaoPermitida();
  const e = alocacao.explanation;
  const sacrificadas = e.checks.filter((c) => c.status === "NOT_MET");
  const aparenciaAlerta = APARENCIA_CHECK.NOT_MET;
  const IconeAlerta = aparenciaAlerta.icone;
  const fixada = e.decidingFactor === "PINNED";

  // As barras comparam as rejeitadas ENTRE SI, não contra a escolhida: o motor
  // não devolve o score da alocação vencedora, e inventar um valor para
  // completar a escala seria dado fabricado (Artigo IV). O piso é a pior da
  // lista porque comparar contra o zero absoluto achataria tudo — as boas
  // candidatas ficam agrupadas no topo da faixa.
  const scores = e.topAlternatives.map((a) => a.score);
  const teto = scores.length === 0 ? 0 : Math.max(...scores);
  const piso = scores.length === 0 ? 0 : Math.min(...scores);
  const faixa = teto - piso;
  const fracaoDe = (s: number) => (faixa === 0 ? 1 : 0.2 + 0.8 * ((s - piso) / faixa));

  return (
    <motion.div
      // Desliza da direita: o painel é consequência de um clique na tabela à
      // esquerda, e o movimento diz de onde o conteúdo veio. A `key` faz a
      // animação repetir a cada troca de seleção.
      key={alocacao.teamId}
      initial={animar ? { opacity: 0, x: 20 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4 text-sm"
    >
      <div>
        <h3 className="flex flex-wrap items-center gap-1.5 text-base font-semibold text-balance">
          {alocacao.teamName}
          <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="font-mono">sala {alocacao.roomCode}</span>
          {fixada && <Pin className="text-primary size-4 shrink-0" aria-label="fixada" />}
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
        <div className={cn("rounded-lg border p-3", aparenciaAlerta.classe)}>
          <p className="rotulo-campo flex items-center gap-1.5 text-current!">
            <IconeAlerta className="size-4 shrink-0" aria-hidden />
            Sacrificou {sacrificadas.length} restrição(ões) flexível(eis)
          </p>
          <ul className="mt-1.5 space-y-0.5 text-sm">
            {sacrificadas.map((c, i) => (
              <li key={`${c.constraint}-${i}`}>
                <span className="font-medium">{c.constraint}</span> — {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="rotulo-campo mb-2">Verificação das restrições</h4>
        <ul className="space-y-1">
          {e.checks.map((c, i) => {
            const ap = APARENCIA_CHECK[c.status];
            const Icone = ap.icone;
            return (
              <motion.li
                key={`${c.constraint}-${i}`}
                initial={animar ? { opacity: 0, x: 8 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, delay: 0.06 + i * 0.025 }}
                className={cn("flex items-start gap-2 rounded-md border px-2 py-1.5", ap.classe)}
              >
                <Icone className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="flex-1">
                  <span className="font-medium">{c.constraint}</span>
                  <span className="ml-1 text-xs opacity-75">({c.severity})</span>
                  <span className="ml-2 text-xs tracking-wide uppercase">{ap.rotulo}</span>
                  <br />
                  <span className="text-xs opacity-90">{c.detail}</span>
                </span>
              </motion.li>
            );
          })}
        </ul>
      </div>

      <Separator />

      <div>
        <h4 className="rotulo-campo mb-2 flex items-center gap-1.5">
          <TrendingDown className="size-3.5" aria-hidden />
          Alternativas rejeitadas
        </h4>
        {e.topAlternatives.length === 0 ? (
          <p className="text-muted-foreground text-xs">nenhuma — não havia outra sala viável</p>
        ) : (
          // Lista comparativa: a barra transforma os scores em distância entre
          // si, que é o que se quer ler — "perdeu por pouco" ou "nem chegou
          // perto" —, e o número exato continua ao lado para quem confere.
          <ul className="space-y-2">
            {e.topAlternatives.map((a, i) => (
              <ItemAlternativa
                key={a.roomId}
                rotulo={`Sala ${a.roomCode}`}
                detalhe={`capacidade ${a.capacity} — ${a.reason}`}
                score={a.score}
                fracao={fracaoDe(a.score)}
                melhorRejeitada={i === 0}
                ordem={i}
              />
            ))}
          </ul>
        )}
      </div>
    </motion.div>
  );
}

function ItemAlternativa({
  rotulo,
  detalhe,
  score,
  fracao,
  melhorRejeitada,
  ordem,
}: {
  rotulo: string;
  detalhe: string;
  score: number;
  fracao: number;
  /** A que chegou mais perto de vencer — merece o destaque da lista. */
  melhorRejeitada?: boolean;
  ordem: number;
}) {
  const animar = useAnimacaoPermitida();
  return (
    <li className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("font-mono text-xs", melhorRejeitada === true && "font-semibold")}>
          {rotulo} <span className="text-muted-foreground font-sans font-normal">{detalhe}</span>
        </span>
        <span
          className={cn(
            "numero-indicador text-xs",
            melhorRejeitada === true ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {score.toFixed(1)}
        </span>
      </div>
      <div className="bg-muted h-1.5 overflow-hidden rounded-full">
        <motion.div
          className={cn(
            "h-full rounded-full",
            melhorRejeitada === true ? "bg-primary/70" : "bg-border",
          )}
          initial={animar ? { width: 0 } : false}
          animate={{ width: `${fracao * 100}%` }}
          transition={{ duration: 0.45, delay: 0.1 + ordem * 0.05, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </li>
  );
}
