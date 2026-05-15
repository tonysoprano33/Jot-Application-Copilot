type ScoreShape = {
  fitScore: number;
  technicalRisk: number;
  englishRisk: number;
  confidence: number;
  recommendedCvVariantId: string | null;
  decision: string;
  reason: string;
};

type ManualDecisionShape = {
  manualDecision?: string | null;
  manualDecisionReason?: string | null;
  manualDecisionAt?: Date | null;
};

export function applyManualDecisionOverride<T extends ScoreShape>(
  score: T,
  manual: ManualDecisionShape,
) {
  if (!manual.manualDecision) {
    return score;
  }

  const detail = [
    `Manual override activo a ${manual.manualDecision}.`,
    manual.manualDecisionReason ? `Nota manual: ${manual.manualDecisionReason}` : null,
    score.reason,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    ...score,
    decision: manual.manualDecision,
    reason: detail,
  };
}
