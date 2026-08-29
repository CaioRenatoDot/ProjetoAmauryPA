import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** Histórico paginado (RF-23). O JSON do resultado fica fora da listagem. */
export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const userId = url.searchParams.get("userId");
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");

  const runs = await prisma.optimizationRun.findMany({
    where: {
      ...(userId !== null ? { userId } : {}),
      ...(from !== null || to !== null
        ? {
            createdAt: {
              ...(from !== null ? { gte: new Date(from) } : {}),
              ...(to !== null ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    omit: { result: true },
  });
  return NextResponse.json({ runs });
}
