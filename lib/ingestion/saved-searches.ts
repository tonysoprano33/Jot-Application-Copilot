import { db } from "@/lib/db";
import { runIngestion } from "@/lib/ingestion/runner";

export async function runSavedSearch(savedSearchId: string) {
  const savedSearch = await db.savedSearch.findUnique({
    where: {
      id: savedSearchId,
    },
    include: {
      source: true,
    },
  });

  if (!savedSearch) {
    throw new Error("Saved search not found.");
  }

  await db.savedSearch.update({
    where: {
      id: savedSearch.id,
    },
    data: {
      lastRunAt: new Date(),
      lastStatus: "started",
      lastError: null,
    },
  });

  try {
    const result = await runIngestion({
      sourceName: normalizeSourceName(savedSearch.source.name),
      searchUrl: savedSearch.searchUrl,
      limit: savedSearch.resultLimit,
    });

    await db.savedSearch.update({
      where: {
        id: savedSearch.id,
      },
      data: {
        lastRunAt: new Date(),
        lastStatus: "completed",
        lastResultCount: result.total,
        lastNewJobs: result.created,
        lastApplyCount: result.applied,
        lastReviewCount: result.review,
        lastSkipCount: result.skipped,
        lastError: null,
      },
    });

    return result;
  } catch (error) {
    await db.savedSearch.update({
      where: {
        id: savedSearch.id,
      },
      data: {
        lastRunAt: new Date(),
        lastStatus: "failed",
        lastError: error instanceof Error ? error.message : "Unknown saved search error.",
      },
    });

    throw error;
  }
}

export async function runActiveSavedSearches() {
  const searches = await db.savedSearch.findMany({
    where: {
      isActive: true,
    },
    include: {
      source: true,
    },
    orderBy: [
      { lastRunAt: "asc" },
      { updatedAt: "desc" },
    ],
  });

  const results = [];
  for (const search of searches) {
    try {
      const result = await runSavedSearch(search.id);
      results.push({
        id: search.id,
        label: search.label,
        result,
      });
    } catch (error) {
      results.push({
        id: search.id,
        label: search.label,
        result: {
          total: 0,
          created: 0,
          applied: 0,
          review: 0,
          skipped: 0,
        },
        error: error instanceof Error ? error.message : "Unknown saved search error.",
      });
    }
  }

  return results;
}

function normalizeSourceName(value: string): "LinkedIn" | "Get on Board" {
  return value === "Get on Board" ? "Get on Board" : "LinkedIn";
}
