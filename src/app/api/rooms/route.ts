import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** Listagem somente-leitura sobre o seed (D-23). CRUD de salas está fora de escopo. */
export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const floor = url.searchParams.get("floor");
  const type = url.searchParams.get("type");
  const rooms = await prisma.room.findMany({
    where: {
      ...(floor !== null ? { floor: Number(floor) } : {}),
      ...(type !== null ? { type } : {}),
    },
    orderBy: { code: "asc" },
  });
  return NextResponse.json({ rooms });
}
