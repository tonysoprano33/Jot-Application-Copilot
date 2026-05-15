import { db } from "@/lib/db";
import { canonicalizeJobUrl, normalizeTextFingerprint } from "@/lib/ingestion/normalize";
import type { NormalizedJobInput } from "@/lib/jobs";
import { applyManualDecisionOverride } from "@/lib/manual-decision";
import { evaluateJob } from "@/lib/scoring";

export async function upsertJobAndScore(input: NormalizedJobInput) {
  const canonicalUrl = canonicalizeJobUrl(input.url);
  const profile = await db.profile.findFirst({
    include: {
      preference: true,
      cvVariants: true,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  const source = await db.jobSource.upsert({
    where: {
      name: input.sourceName,
    },
    update: {
      baseUrl: new URL(input.url).origin,
      isActive: true,
    },
    create: {
      name: input.sourceName,
      baseUrl: new URL(input.url).origin,
      isActive: true,
    },
  });

  const similarJob = await db.job.findFirst({
    where: {
      sourceId: source.id,
      OR: [
        { sourceJobId: input.sourceJobId },
        { url: canonicalUrl },
      ],
    },
  });

  const titleFingerprint = normalizeTextFingerprint(input.title);
  const companyFingerprint = normalizeTextFingerprint(input.company);
  const fallbackDuplicate = similarJob
    ?? (await db.job.findFirst({
      where: {
        sourceId: source.id,
      },
      orderBy: {
        discoveredAt: "desc",
      },
    }));

  const shouldMergeByFingerprint =
    fallbackDuplicate &&
    normalizeTextFingerprint(fallbackDuplicate.title) === titleFingerprint &&
    normalizeTextFingerprint(fallbackDuplicate.company) === companyFingerprint;

  const created = !(shouldMergeByFingerprint || similarJob);

  const job = shouldMergeByFingerprint || similarJob
    ? await db.job.update({
        where: {
          id: (similarJob ?? fallbackDuplicate!).id,
        },
        data: {
          sourceJobId: input.sourceJobId,
          title: input.title,
          company: input.company,
          location: input.location,
          workMode: input.workMode,
          seniority: input.seniority,
          employmentType: input.employmentType,
          salaryText: input.salaryText,
          languageRequirement: input.languageRequirement,
          applyType: input.applyType,
          description: input.description,
          url: canonicalUrl,
        },
      })
    : await db.job.create({
        data: {
          sourceId: source.id,
          sourceJobId: input.sourceJobId,
          title: input.title,
          company: input.company,
          location: input.location,
          workMode: input.workMode,
          seniority: input.seniority,
          employmentType: input.employmentType,
          salaryText: input.salaryText,
          languageRequirement: input.languageRequirement,
          applyType: input.applyType,
          description: input.description,
          url: canonicalUrl,
        },
      });

  if (!profile) {
    return { job, profile: null, score: null, created };
  }

  const result = evaluateJob(profile, input);
  const existingScore = await db.jobScore.findFirst({
    where: {
      jobId: job.id,
      profileId: profile.id,
    },
    select: {
      id: true,
      manualDecision: true,
      manualDecisionReason: true,
      manualDecisionAt: true,
    },
  });
  const nextScore = applyManualDecisionOverride(result, existingScore ?? {});

  const score = existingScore
    ? await db.jobScore.update({
        where: {
          id: existingScore.id,
        },
        data: {
          fitScore: nextScore.fitScore,
          technicalRisk: nextScore.technicalRisk,
          englishRisk: nextScore.englishRisk,
          confidence: nextScore.confidence,
          recommendedCvVariantId: nextScore.recommendedCvVariantId,
          decision: nextScore.decision,
          reason: nextScore.reason,
        },
      })
    : await db.jobScore.create({
        data: {
          jobId: job.id,
          profileId: profile.id,
          fitScore: nextScore.fitScore,
          technicalRisk: nextScore.technicalRisk,
          englishRisk: nextScore.englishRisk,
          confidence: nextScore.confidence,
          recommendedCvVariantId: nextScore.recommendedCvVariantId,
          decision: nextScore.decision,
          reason: nextScore.reason,
        },
      });

  return { job, profile, score, created };
}
