import type { ProfilePreference } from "@prisma/client";
import { parseStoredStringList } from "@/lib/profile";

type SearchSourceName = "LinkedIn" | "Get on Board";

export type RecommendedSavedSearch = {
  label: string;
  sourceName: SearchSourceName;
  searchUrl: string;
  resultLimit: number;
  notes: string;
};

type QuerySeed = {
  key: string;
  label: string;
  query: string;
  notes: string;
};

export function buildRecommendedSavedSearches(preference: ProfilePreference | null | undefined) {
  const remoteOnly = preference?.remoteOnly === true;
  const preferredRoles = parseStoredStringList(preference?.preferredRolesJson);
  const preferredKeywords = parseStoredStringList(preference?.preferredKeywordsJson);
  const blockedKeywords = parseStoredStringList(preference?.blockedKeywordsJson);
  const seeds = buildQuerySeeds(preferredRoles, preferredKeywords);

  return seeds.flatMap((seed) => [
    {
      label: `Auto LinkedIn - ${seed.label}`,
      sourceName: "LinkedIn" as const,
      searchUrl: buildLinkedInSearchUrl(seed.query, remoteOnly),
      resultLimit: 15,
      notes: `${seed.notes} Generada automaticamente desde tu perfil.`,
    },
    {
      label: `Auto Get on Board - ${seed.label}`,
      sourceName: "Get on Board" as const,
      searchUrl: buildGetOnBoardSearchUrl(seed.query),
      resultLimit: 12,
      notes: `${seed.notes} Filtrado posterior por scoring y exclusiones: ${blockedKeywords.slice(0, 4).join(", ") || "sin exclusiones cargadas"}.`,
    },
  ]);
}

function buildQuerySeeds(preferredRoles: string[], preferredKeywords: string[]) {
  const roleText = preferredRoles.join(" ").toLowerCase();
  const keywordText = preferredKeywords.join(" ").toLowerCase();
  const seeds: QuerySeed[] = [];

  const wantsData =
    roleText.includes("data") ||
    roleText.includes("report") ||
    keywordText.includes("data") ||
    keywordText.includes("sql") ||
    keywordText.includes("excel");

  const wantsAutomation =
    roleText.includes("automation") ||
    roleText.includes("internal tools") ||
    roleText.includes("python") ||
    keywordText.includes("automation") ||
    keywordText.includes("python") ||
    keywordText.includes("internal tools");

  const wantsOps =
    roleText.includes("operations") ||
    roleText.includes("business analyst") ||
    roleText.includes("administrator") ||
    keywordText.includes("operations");

  if (wantsData) {
    seeds.push({
      key: "data",
      label: "Data y reporting",
      query: "data analyst sql excel reporting",
      notes: "Busca roles de analisis, reporting y operaciones de datos.",
    });
    seeds.push({
      key: "bi",
      label: "BI y analitica",
      query: "bi analyst reporting analyst sql dashboard",
      notes: "Amplia a BI, dashboards y reporting operacional con SQL.",
    });
  }

  if (wantsAutomation) {
    seeds.push({
      key: "automation",
      label: "Python y automatizacion",
      query: "python automation internal tools",
      notes: "Busca puestos con tooling interno, automatizacion y Python aplicado.",
    });
    seeds.push({
      key: "ai-automation",
      label: "AI automation",
      query: "ai automation analyst workflow openai integrations",
      notes: "Busca vacantes con automatizacion aplicada, integraciones y tooling con IA.",
    });
  }

  if (wantsOps) {
    seeds.push({
      key: "ops",
      label: "Operaciones y procesos",
      query: "operations analyst business analyst process improvement",
      notes: "Busca posiciones orientadas a procesos, operaciones y mejora continua.",
    });
    seeds.push({
      key: "data-ops",
      label: "Data ops y sistemas",
      query: "data operations analyst business systems analyst",
      notes: "Busca roles puente entre datos, operaciones y sistemas internos.",
    });
    seeds.push({
      key: "admin-tools",
      label: "Admin e internal tools",
      query: "internal tools administrator operations support automation",
      notes: "Captura roles administrativos/operativos con tooling interno y automatizacion.",
    });
  }

  if (seeds.length === 0) {
    seeds.push(
      {
        key: "fallback-data",
        label: "Data y automatizacion",
        query: "data automation analyst python sql",
        notes: "Busqueda base cuando el perfil todavia no tiene foco suficiente cargado.",
      },
      {
        key: "fallback-ops",
        label: "Analista operativo",
        query: "operations analyst reporting excel",
        notes: "Busqueda base para roles operativos con datos y reporting.",
      },
    );
  }

  return dedupeSeeds(seeds).slice(0, 6);
}

function buildLinkedInSearchUrl(query: string, remoteOnly: boolean) {
  const url = new URL("https://www.linkedin.com/jobs/search/");
  url.searchParams.set("keywords", query);
  url.searchParams.set("f_AL", "true");
  if (remoteOnly) {
    url.searchParams.set("f_WT", "2");
  }
  return url.toString();
}

function buildGetOnBoardSearchUrl(query: string) {
  const url = new URL("https://www.getonbrd.com/jobs");
  url.searchParams.set("search", query);
  return url.toString();
}

function dedupeSeeds(seeds: QuerySeed[]) {
  const seen = new Set<string>();
  return seeds.filter((seed) => {
    if (seen.has(seed.query)) {
      return false;
    }
    seen.add(seed.query);
    return true;
  });
}
