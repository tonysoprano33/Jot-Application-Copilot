export const answerTemplateKeys = [
  "salary",
  "availability",
  "english",
  "python_years",
  "sql_years",
  "excel_years",
  "work_authorization",
  "needs_sponsorship",
  "relocate",
  "contractor",
  "project_story",
] as const;

export type AnswerTemplateKey = (typeof answerTemplateKeys)[number];

export const answerTemplateMeta: Record<
  AnswerTemplateKey,
  {
    defaultLabel: string;
    hint: string;
  }
> = {
  salary: {
    defaultLabel: "Salario esperado",
    hint: "Rango o criterio salarial conservador.",
  },
  availability: {
    defaultLabel: "Disponibilidad",
    hint: "Inicio, notice period o fecha aproximada.",
  },
  english: {
    defaultLabel: "Ingles",
    hint: "Nivel real de ingles para formularios.",
  },
  python_years: {
    defaultLabel: "Python",
    hint: "Anos de experiencia real con Python.",
  },
  sql_years: {
    defaultLabel: "SQL",
    hint: "Anos de experiencia real con SQL.",
  },
  excel_years: {
    defaultLabel: "Excel",
    hint: "Anos de experiencia real con Excel.",
  },
  work_authorization: {
    defaultLabel: "Permiso de trabajo",
    hint: "Autorizacion legal o situacion migratoria aplicable.",
  },
  needs_sponsorship: {
    defaultLabel: "Sponsorship",
    hint: "Si necesita sponsorship o no.",
  },
  relocate: {
    defaultLabel: "Reubicacion",
    hint: "Disposicion real a reubicarse.",
  },
  contractor: {
    defaultLabel: "Contractor",
    hint: "Preferencia o disponibilidad como contractor.",
  },
  project_story: {
    defaultLabel: "Proyecto relevante",
    hint: "Historia corta y reusable para preguntas abiertas.",
  },
};

export function normalizeAnswerTemplateKey(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}
