export function buildReviewReason(decision: string | undefined, applicationStatus: string | undefined) {
  if (applicationStatus === "review_ready") {
    return "La postulacion llego a un punto donde conviene mirar antes del envio final.";
  }

  if (applicationStatus === "failed") {
    return "La postulacion fallo y conviene revisar el detalle antes de reintentar.";
  }

  if (applicationStatus === "aborted") {
    return "La automatizacion se freno por seguridad o por falta de datos.";
  }

  if (decision === "REVIEW") {
    return "La vacante tiene buen potencial, pero hay algo ambiguo que conviene revisar a mano.";
  }

  return "Pendiente de revision.";
}
