import { existsSync } from "node:fs";
import path from "node:path";
import type { CvVariant } from "@prisma/client";

export type DoctorCheck = {
  label: string;
  status: "ok" | "warn";
  detail: string;
};

export function buildDoctorChecks(args: {
  dbReady: boolean;
  dbDetail?: string;
  cvVariants: CvVariant[];
  activeSavedSearches: number;
  projectsCount: number;
  answerTemplatesCount: number;
  linkedInReady: boolean;
  dryRunEnabled: boolean;
  realApplyAcknowledged: boolean;
  autopilotEnabled: boolean;
  playwrightReady: boolean;
  playwrightNeededNow: boolean;
  staleStartedApplications: number;
}) {
  const checks: DoctorCheck[] = [];

  checks.push({
    label: "Modo real",
    status: args.dbReady ? "ok" : "warn",
    detail: args.dbReady ? "La app ya puede leer y escribir tus datos reales." : args.dbDetail ?? "Todavia falta activar el modo real.",
  });

  checks.push({
    label: "CVs cargados",
    status: args.cvVariants.length > 0 ? "ok" : "warn",
    detail: args.cvVariants.length > 0 ? `${args.cvVariants.length} variantes disponibles.` : "Todavia no hay CVs cargados.",
  });

  checks.push({
    label: "CV por defecto",
    status: args.cvVariants.some((variant) => variant.isDefault) ? "ok" : "warn",
    detail: args.cvVariants.some((variant) => variant.isDefault)
      ? "Hay un CV por defecto para usar como respaldo."
      : "Todavia falta marcar un CV por defecto.",
  });

  const missingFiles = args.cvVariants.filter((variant) => {
    const absolutePath = path.isAbsolute(variant.filePath)
      ? variant.filePath
      : path.resolve(process.cwd(), variant.filePath);
    return !existsSync(absolutePath);
  });

  checks.push({
    label: "Archivos de CV",
    status: missingFiles.length === 0 ? "ok" : "warn",
    detail:
      missingFiles.length === 0
        ? "Todos los archivos cargados existen."
        : `Faltan archivos para: ${missingFiles.map((variant) => variant.label).join(", ")}.`,
  });

  checks.push({
    label: "Proyectos cargados",
    status: args.projectsCount > 0 ? "ok" : "warn",
    detail: args.projectsCount > 0
      ? `${args.projectsCount} proyectos disponibles para responder con evidencia real.`
      : "Todavia no hay proyectos cargados para reforzar respuestas abiertas.",
  });

  checks.push({
    label: "Respuestas guardadas",
    status: args.answerTemplatesCount > 0 ? "ok" : "warn",
    detail: args.answerTemplatesCount > 0
      ? `${args.answerTemplatesCount} respuestas reutilizables disponibles.`
      : "Todavia no hay respuestas reutilizables cargadas.",
  });

  checks.push({
    label: "Credenciales de LinkedIn",
    status: args.linkedInReady ? "ok" : "warn",
    detail: args.linkedInReady ? "La automatizacion puede entrar a LinkedIn." : "Todavia faltan las credenciales de LinkedIn.",
  });

  checks.push({
    label: "Navegador de automatizacion",
    status: args.playwrightReady || !args.playwrightNeededNow ? "ok" : "warn",
    detail: args.playwrightReady
      ? "El navegador de automatizacion ya esta listo."
      : args.playwrightNeededNow
        ? "Todavia falta instalar el navegador para auto-apply."
        : "Todavia no hace falta instalar el navegador. Solo se usa cuando quieras automatizar postulaciones.",
  });

  checks.push({
    label: "Busquedas activas",
    status: args.activeSavedSearches > 0 ? "ok" : "warn",
    detail:
      args.activeSavedSearches > 0
        ? `${args.activeSavedSearches} busquedas listas para importar vacantes.`
        : "Todavia no hay busquedas activas guardadas.",
  });

  checks.push({
    label: "Modo de envio",
    status: args.dryRunEnabled ? "warn" : "ok",
    detail: args.dryRunEnabled ? "El modo prueba esta activo; no se envian postulaciones reales." : "El envio real esta habilitado.",
  });

  checks.push({
    label: "Confirmacion de envio real",
    status: args.dryRunEnabled || args.realApplyAcknowledged ? "ok" : "warn",
    detail: args.dryRunEnabled
      ? "Mientras sigas en modo prueba no hace falta confirmar el envio real."
      : args.realApplyAcknowledged
        ? "La confirmacion explicita para mandar postulaciones reales ya esta dada."
        : "Falta confirmar el envio real antes de mandar postulaciones de verdad.",
  });

  checks.push({
    label: "Automatizacion continua",
    status: args.autopilotEnabled ? "ok" : "warn",
    detail: args.autopilotEnabled
      ? "La automatizacion continua esta activa y puede correr mientras la pestana siga abierta."
      : "La automatizacion continua esta pausada.",
  });

  checks.push({
    label: "Procesos trabados",
    status: args.staleStartedApplications > 0 ? "warn" : "ok",
    detail:
      args.staleStartedApplications > 0
        ? `${args.staleStartedApplications} postulaciones quedaron en curso y conviene recuperarlas.`
        : "No se detectaron postulaciones trabadas.",
  });

  return checks;
}
