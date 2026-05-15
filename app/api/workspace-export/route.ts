import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const profile = await db.profile.findFirst({
    include: {
      preference: true,
      projects: true,
      cvVariants: true,
      answerTemplates: true,
      automationSettings: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  const savedSearches = await db.savedSearch.findMany({
    include: {
      source: true,
    },
    orderBy: [
      { sourceId: "asc" },
      { label: "asc" },
    ],
  });

  const payload = {
    exportedAt: new Date().toISOString(),
    profile,
    savedSearches,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="jobcopilot-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
