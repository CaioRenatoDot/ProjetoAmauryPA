import { NextResponse } from "next/server";

// Formato único de erro (plano §6): `{ error: { code, message, details? } }`.
// Um formato só significa que a UI trata erro num lugar só.
export function erro(
  code: string,
  message: string,
  status: number,
  details?: unknown,
): NextResponse {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

/** Perfil vem do cabeçalho (01-specification.md §2): autenticação está fora de escopo. */
export function autor(req: Request): { userId: string; userRole: string } {
  return {
    userId: req.headers.get("X-User-Id") ?? "u-desconhecido",
    userRole: req.headers.get("X-User-Role") ?? "CG",
  };
}
