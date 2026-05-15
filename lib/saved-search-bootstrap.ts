import { db } from "@/lib/db";
import { buildRecommendedSavedSearches } from "@/lib/search-recommendations";

export async function bootstrapRecommendedSavedSearches() {
  const profile = await db.profile.findFirst({
    include: {
      preference: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  if (!profile?.preference) {
    throw new Error("Completa tu perfil base antes de generar busquedas automaticas.");
  }

  const searches = buildRecommendedSavedSearches(profile.preference);

  for (const search of searches) {
    const source = await db.jobSource.upsert({
      where: {
        name: search.sourceName,
      },
      update: {
        baseUrl: new URL(search.searchUrl).origin,
        isActive: true,
      },
      create: {
        name: search.sourceName,
        baseUrl: new URL(search.searchUrl).origin,
        isActive: true,
      },
    });

    await db.savedSearch.upsert({
      where: {
        sourceId_searchUrl: {
          sourceId: source.id,
          searchUrl: search.searchUrl,
        },
      },
      update: {
        label: search.label,
        resultLimit: search.resultLimit,
        isActive: true,
        notes: search.notes,
      },
      create: {
        sourceId: source.id,
        label: search.label,
        searchUrl: search.searchUrl,
        resultLimit: search.resultLimit,
        isActive: true,
        notes: search.notes,
      },
    });
  }

  return searches.length;
}
