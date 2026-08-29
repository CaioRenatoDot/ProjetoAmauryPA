"use client";

import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Peças visuais compartilhadas. Existem para que "título de página", "cartão de
// indicador" e "estado vazio" tenham UMA forma no sistema — repetir o markup em
// sete telas garante que elas divirjam na primeira alteração.

export function TituloPagina({
  titulo,
  descricao,
  acoes,
}: {
  titulo: string;
  descricao?: ReactNode;
  acoes?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{titulo}</h1>
        {descricao !== undefined && (
          <p className="text-muted-foreground max-w-2xl text-sm text-pretty">{descricao}</p>
        )}
      </div>
      {acoes !== undefined && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

/**
 * Cartão de indicador. O valor domina a hierarquia porque é o que se lê primeiro
 * ao varrer uma linha de cartões; o rótulo vem antes em ordem de leitura mas
 * abaixo em peso visual.
 */
export function Indicador({
  rotulo,
  valor,
  nota,
  tom = "neutro",
  destaque,
}: {
  rotulo: string;
  valor: ReactNode;
  nota?: ReactNode;
  tom?: "neutro" | "positivo" | "atencao" | "risco";
  destaque?: boolean;
}) {
  const tons = {
    neutro: "",
    positivo: "text-success-foreground",
    atencao: "text-warning-foreground",
    risco: "text-danger-foreground",
  } as const;

  return (
    <Card className={cn("gap-0 py-0", destaque === true && "ring-primary/25 ring-1")}>
      <CardContent className="space-y-0.5 px-4 py-3">
        <p className="text-muted-foreground text-[0.7rem] font-medium tracking-wide uppercase">
          {rotulo}
        </p>
        <p
          className={cn(
            "font-semibold tabular-nums",
            destaque === true ? "text-3xl" : "text-xl",
            tons[tom],
          )}
        >
          {valor}
        </p>
        {nota !== undefined && <p className="text-muted-foreground text-xs">{nota}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * Estado vazio. Nunca mostra zeros no lugar de dado ausente (Artigo IV) — um
 * "0%" indistinguível de resultado real é pior que a ausência declarada.
 */
export function Vazio({ titulo, texto, acao }: { titulo: string; texto: string; acao?: ReactNode }) {
  return (
    <Card className="border-border/70 border border-dashed ring-0">
      <CardContent className="flex flex-col items-center gap-2 px-6 py-14 text-center">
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
        <thead className="bg-muted/60 supports-[backdrop-filter]:bg-muted/50 sticky top-0 z-10 backdrop-blur">
          <tr className="text-muted-foreground [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:text-xs [&>th]:font-medium [&>th]:tracking-wide [&>th]:whitespace-nowrap [&>th]:uppercase">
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

/** Selo de estado com as cores semânticas do tema — nunca cor solta. */
export function Selo({
  tom,
  children,
  className,
}: {
  tom: "positivo" | "atencao" | "risco" | "neutro" | "info";
  children: ReactNode;
  className?: string;
}) {
  const tons = {
    positivo: "border-success/30 bg-success-surface text-success-foreground",
    atencao: "border-warning/40 bg-warning-surface text-warning-foreground",
    risco: "border-danger/40 bg-danger-surface text-danger-foreground",
    info: "border-primary/25 bg-accent text-accent-foreground",
    neutro: "border-border bg-muted text-muted-foreground",
  } as const;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
        tons[tom],
        className,
      )}
    >
      {children}
    </span>
  );
}
