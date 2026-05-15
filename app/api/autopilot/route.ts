import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { runOperationCycle } from "@/lib/operations/cycle";

function minutesSince(value: Date | null | undefined) {
  if (!value) {
    return Number.POSITIVE_INFINITY;
  }

  return (Date.now() - value.getTime()) / (60 * 1000);
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { force?: boolean };
    const force = body.force === true;

    const profile = await db.profile.findFirst({
      include: {
        automationSettings: true,
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    if (!profile?.automationSettings) {
      return NextResponse.json({ ok: false, status: "missing_settings", message: "Todavia no guardaste la configuracion de automatizacion. Completa esa base antes de dejar la app corriendo sola." }, { status: 400 });
    }

    const settings = profile.automationSettings;
    const enabled = settings.autopilotEnabled === true;
    const intervalMinutes = Math.max(1, settings.autopilotIntervalMinutes ?? 15);
    const due = minutesSince(settings.autopilotLastTickAt) >= intervalMinutes;

    if (!enabled && !force) {
      return NextResponse.json({
        ok: true,
        status: "paused",
        message: "La automatizacion continua esta pausada. Puedes dejarla asi y correr tandas manuales cuando quieras.",
        lastTickAt: settings.autopilotLastTickAt,
      });
    }

    if (!force && !due) {
      return NextResponse.json({
        ok: true,
        status: "waiting",
        message: `La proxima tanda se correra cuando pasen ${intervalMinutes} minutos desde la ultima revision. No hace falta hacer nada mientras tanto.`,
        lastTickAt: settings.autopilotLastTickAt,
      });
    }

    const activeRun = await db.run.findFirst({
      where: {
        status: "started",
        mode: {
          in: ["operation_cycle", "auto_apply", "ingestion"],
        },
      },
      orderBy: {
        startedAt: "desc",
      },
    });

    if (activeRun) {
      return NextResponse.json({
        ok: true,
        status: "busy",
        message: `Ya hay una tanda en curso (${activeRun.mode}). Conviene esperar a que termine antes de lanzar otra.`,
        lastTickAt: settings.autopilotLastTickAt,
      });
    }

    const executeApply = settings.autopilotExecuteApply !== false;
    if (executeApply && settings.dryRun === false && settings.realApplyAcknowledged !== true) {
      return NextResponse.json({
        ok: false,
        status: "missing_settings",
        message: "Antes de aplicar en modo real, confirma el envio real desde Automatizacion para levantar el bloqueo de seguridad.",
        lastTickAt: settings.autopilotLastTickAt,
      }, { status: 400 });
    }

    const result = await runOperationCycle({ executeApply });
    const submitted = result.applyResults.filter((item) => item.status === "submitted").length;
    const reviewReady = result.applyResults.filter((item) => item.status === "review_ready" || item.status === "preview").length;
    const failed = result.applyResults.filter((item) => item.status === "failed" || item.status === "aborted").length;
    const message = executeApply
      ? `Tanda completada. Enviadas=${submitted}, para revisar=${reviewReady}, frenadas o fallidas=${failed}. Si hubo frenos, revisalos antes de seguir automatizando.`
      : `Vista previa completada. Vacantes listas para aplicar: ${reviewReady}.`;

    const updated = await db.automationSettings.update({
      where: {
        profileId: profile.id,
      },
      data: {
        autopilotLastTickAt: new Date(),
        autopilotLastStatus: "completed",
        autopilotLastMessage: message,
      },
      select: {
        autopilotLastTickAt: true,
      },
    });

    return NextResponse.json({
      ok: true,
      status: "completed",
      message,
      lastTickAt: updated.autopilotLastTickAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido en la automatizacion continua.";

    const profile = await db.profile.findFirst({
      include: {
        automationSettings: true,
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    if (profile?.automationSettings) {
      await db.automationSettings.update({
        where: {
          profileId: profile.id,
        },
        data: {
          autopilotLastTickAt: new Date(),
          autopilotLastStatus: "failed",
          autopilotLastMessage: message,
        },
      });
    }

    return NextResponse.json({ ok: false, status: "failed", message }, { status: 500 });
  }
}
