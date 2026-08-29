"use client";

// Perfil selecionado no cabeçalho (01-specification.md §2). Autenticação real
// está fora de escopo; o perfil é propagado como X-User-Role / X-User-Id, e é o
// que preenche o autor nos registros de auditoria.

export type Perfil = "CG" | "CS";

export const PERFIS: Record<Perfil, { nome: string; userId: string }> = {
  CG: { nome: "Coordenador Geral", userId: "u-cg" },
  CS: { nome: "Coordenador de Setor", userId: "u-cs-tec" },
};

const CHAVE = "sigec:perfil";

export function lerPerfil(): Perfil {
  if (typeof window === "undefined") return "CG";
  try {
    const v = window.localStorage.getItem(CHAVE);
    return v === "CS" ? "CS" : "CG";
  } catch {
    return "CG";
  }
}

export function gravarPerfil(p: Perfil): void {
  try {
    window.localStorage.setItem(CHAVE, p);
  } catch {
    // Navegador com armazenamento bloqueado: o perfil vale só para esta sessão.
  }
}

/** Toda chamada à API carrega o perfil, para que a auditoria saiba quem agiu. */
export async function api<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  const perfil = lerPerfil();
  const r = await fetch(caminho, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-User-Role": perfil,
      "X-User-Id": PERFIS[perfil].userId,
      ...init.headers,
    },
  });
  const corpo: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const e = corpo as { error?: { message?: string } } | null;
    throw new Error(e?.error?.message ?? `Falha em ${caminho} (${r.status}).`);
  }
  return corpo as T;
}
