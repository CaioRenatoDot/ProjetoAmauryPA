"use client";

import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { NumeroContado, PASSO_CASCATA, useAnimacaoPermitida } from "@/components/animacao";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Peças visuais compartilhadas. Existem para que "título de página", "cartão de
// indicador" e "estado vazio" tenham UMA forma no sistema — repetir o markup em
// sete telas garante que elas divirjam na primeira alteração.

/**
 * Os quatro tons da escala semântica (ver o bloco de comentário em
 * `globals.css`). `atencao` é o alerta — restrição flexível sacrificada;
 * `risco` é a violação de restrição rígida. São coisas diferentes e por isso
 * têm cores diferentes.
 */
export type Tom = "neutro" | "positivo" | "atencao" | "risco" | "info";

export function TituloPagina({
  titulo,
  descricao,
  acoes,
  icone: Icone,
}: {
  titulo: string;
  descricao?: ReactNode;
  acoes?: ReactNode;
  icone?: LucideIcon;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="flex items-start gap-3">
        {Icone !== undefined && (
          <span className="bg-accent text-accent-foreground ring-primary/15 mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ring-1">
            <Icone className="size-4.5" aria-hidden />
          </span>
        )}
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{titulo}</h1>
          {descricao !== undefined && (
            <p className="text-muted-foreground max-w-2xl text-sm text-pretty">{descricao}</p>
          )}
        </div>
      </div>
      {acoes !== undefined && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

interface BaseIndicador {
  rotulo: string;
  nota?: ReactNode;
  tom?: Tom;
  destaque?: boolean;
  icone?: LucideIcon;
  /** Posição na grade — define o atraso da entrada em cascata. */
  ordem?: number;
}

/**
 * Ou se passa um `valor` já formatado, ou se passa `numero` + `formatar` e o
 * cartão conta até ele na entrada. A união impede o terceiro caso, que seria
 * passar os dois e deixar dois valores discordarem na mesma tela.
 */
type ValorIndicador =
  | { valor: ReactNode; numero?: undefined; formatar?: undefined }
  | { valor?: undefined; numero: number; formatar: (n: number) => string };

const TONS_TEXTO: Record<Tom, string> = {
  neutro: "",
  positivo: "text-success-foreground",
  atencao: "text-warning-foreground",
  risco: "text-danger-foreground",
  info: "text-accent-foreground",
};

/**
 * Cartão de indicador. O valor domina a hierarquia porque é o que se lê primeiro
 * ao varrer uma linha de cartões; o rótulo vem antes em ordem de leitura mas
 * abaixo em peso visual.
 */
export function Indicador({
  rotulo,
  nota,
  tom = "neutro",
  destaque,
  icone: Icone,
  ordem = 0,
  ...v
}: BaseIndicador & ValorIndicador) {
  const animar = useAnimacaoPermitida();
  const atraso = ordem * PASSO_CASCATA;

  return (
    <motion.div
      initial={animar ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: atraso, ease: [0.22, 1, 0.36, 1] }}
    >
      <Card
        className={cn(
          "h-full gap-0 py-0 transition-shadow hover:shadow-sm",
          destaque === true && "ring-primary/30 bg-accent/30 ring-1",
        )}
      >
        <CardContent className="space-y-0.5 px-4 py-3">
          <p className="rotulo-campo flex items-center gap-1.5">
            {Icone !== undefined && <Icone className="size-3.5 shrink-0" aria-hidden />}
            {rotulo}
          </p>
          <p
            className={cn(
              "numero-indicador",
              destaque === true ? "text-3xl" : "text-xl",
              TONS_TEXTO[tom],
            )}
          >
            {v.numero === undefined ? (
              v.valor
            ) : (
              <NumeroContado ate={v.numero} formatar={v.formatar} atraso={atraso} />
            )}
          </p>
          {nota !== undefined && <p className="text-muted-foreground text-xs">{nota}</p>}
        </CardContent>
      </Card>
    </motion.div>
  );
}

/**
 * Estado vazio. Nunca mostra zeros no lugar de dado ausente (Artigo IV) — um
 * "0%" indistinguível de resultado real é pior que a ausência declarada.
 */
export function Vazio({
  titulo,
  texto,
  acao,
  icone: Icone,
}: {
  titulo: string;
  texto: string;
  acao?: ReactNode;
  icone?: LucideIcon;
}) {
  return (
    <Card className="border-border/70 border border-dashed ring-0">
      <CardContent className="flex flex-col items-center gap-2 px-6 py-14 text-center">
        {Icone !== undefined && (
          <Icone className="text-muted-foreground/60 mb-1 size-8" aria-hidden />
        )}
        <p className="font-medium">{titulo}</p>
        <p className="text-muted-foreground max-w-md text-sm text-pretty">{texto}</p>
        {acao !== undefined && <div className="pt-2">{acao}</div>}
      </CardContent>
    </Card>
  );
}

/** Tabela densa com cabeçalho fixo — o padrão de todas as listas do sistema. */
export function Tabela({
  cabecalho,
  children,
  alturaMaxima,
}: {
  cabecalho: ReactNode;
  children: ReactNode;
  alturaMaxima?: string;
}) {
  return (
    <div className={cn("overflow-auto", alturaMaxima)}>
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted/70 supports-[backdrop-filter]:bg-muted/60 sticky top-0 z-10 backdrop-blur">
          <tr className="[&>th]:rotulo-campo [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:whitespace-nowrap">
            {cabecalho}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr:hover]:bg-muted/40 [&>tr>td]:px-3 [&>tr>td]:py-2">
          {children}
        </tbody>
      </table>
    </div>
  );
}

const TONS_SELO: Record<Tom, string> = {
  positivo: "border-success/30 bg-success-surface text-success-foreground",
  atencao: "border-warning/40 bg-warning-surface text-warning-foreground",
  risco: "border-danger/40 bg-danger-surface text-danger-foreground",
  info: "border-primary/25 bg-accent text-accent-foreground",
  neutro: "border-border bg-muted text-muted-foreground",
};

/** Selo de estado com as cores semânticas do tema — nunca cor solta. */
export function Selo({
  tom,
  children,
  className,
  icone: Icone,
}: {
  tom: Tom;
  children: ReactNode;
  className?: string;
  icone?: LucideIcon;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONS_SELO[tom],
        className,
      )}
    >
      {Icone !== undefined && <Icone className="size-3 shrink-0" aria-hidden />}
      {children}
    </span>
  );
}

/**
 * Barra proporcional a um valor. Cresce na entrada — o movimento comunica a
 * grandeza antes de o número ser lido.
 */
export function BarraProporcional({
  fracao,
  classe,
  ordem = 0,
  className,
}: {
  fracao: number;
  classe: string;
  ordem?: number;
  className?: string;
}) {
  const animar = useAnimacaoPermitida();
  const largura = `${Math.max(0, Math.min(1, fracao)) * 100}%`;
  return (
    <div className={cn("bg-muted h-2 overflow-hidden rounded-full", className)}>
      <motion.div
        className={cn("h-full rounded-full", classe)}
        initial={animar ? { width: 0 } : false}
        animate={{ width: largura }}
        transition={{ duration: 0.55, delay: ordem * 0.03, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}
