"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type AutopilotPanelProps = {
  enabled: boolean;
  executeApply: boolean;
  intervalMinutes: number;
  lastTickAt?: string | null;
  lastStatus?: string | null;
  lastMessage?: string | null;
};

type AutopilotResponse = {
  ok: boolean;
  status: string;
  message: string;
  lastTickAt?: string | null;
};

export function AutopilotPanel(props: AutopilotPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState(props.lastStatus ?? (props.enabled ? "armed" : "paused"));
  const [message, setMessage] = useState(
    props.lastMessage ??
      (props.enabled
        ? "La automatizacion continua esta lista. Deja esta pestana abierta para que la app ejecute tandas sola."
        : "La automatizacion continua esta pausada."),
  );
  const [lastTickAt, setLastTickAt] = useState(props.lastTickAt ?? null);
  const inFlight = useRef(false);

  const ping = useCallback(async (force = false) => {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;

    try {
      const response = await fetch("/api/autopilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ force }),
      });

      const data = (await response.json()) as AutopilotResponse;
      setStatus(data.status);
      setMessage(data.message);
      setLastTickAt(data.lastTickAt ?? null);

      if (data.status === "completed") {
        startTransition(() => {
          router.refresh();
        });
      }
    } catch (error) {
      setStatus("failed");
      setMessage(error instanceof Error ? error.message : "Error desconocido en la automatizacion continua.");
    } finally {
      inFlight.current = false;
    }
  }, [router, startTransition]);

  useEffect(() => {
    if (!props.enabled) {
      return;
    }

    void ping(false);
    const timer = window.setInterval(() => {
      void ping(false);
    }, 60_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [ping, props.enabled, props.intervalMinutes]);

  const statusClass =
    status === "completed"
      ? "bg-emerald-100 text-emerald-700 dark:border dark:border-emerald-700/60 dark:bg-emerald-950/70 dark:text-emerald-100"
      : status === "failed"
        ? "bg-rose-100 text-rose-700 dark:border dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-100"
        : status === "paused"
          ? "bg-slate-100 text-slate-600 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
          : status === "busy"
            ? "bg-amber-100 text-amber-800 dark:border dark:border-amber-700/60 dark:bg-amber-950/70 dark:text-amber-100"
            : "bg-slate-100 text-slate-700 dark:border dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

  return (
    <article className="rounded-[1.5rem] border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900/90">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-950 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white dark:bg-sky-600">
          automatizacion continua
        </span>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${statusClass}`}>
          {formatAutopilotStatus(status)}
        </span>
      </div>

      <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{message}</p>

      <div className="mt-4 grid gap-2 text-sm text-slate-600 dark:text-slate-300">
        <p>Intervalo: cada {props.intervalMinutes} min</p>
        <p>Modo de tanda: {props.executeApply ? "importar y aplicar" : "solo vista previa"}</p>
        <p>Ultima revision: {lastTickAt ? new Date(lastTickAt).toLocaleString("es-AR") : "nunca"}</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          disabled={isPending}
          onClick={() => void ping(true)}
          type="button"
        >
          Correr ahora
        </button>
        <button
          className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:border-slate-950 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
          disabled={isPending}
          onClick={() => startTransition(() => router.refresh())}
          type="button"
        >
          Actualizar estado
        </button>
      </div>
    </article>
  );
}

function formatAutopilotStatus(status: string) {
  if (status === "completed") return "lista";
  if (status === "failed") return "con error";
  if (status === "paused") return "pausada";
  if (status === "busy") return "trabajando";
  if (status === "waiting") return "esperando";
  if (status === "missing_settings") return "incompleta";
  if (status === "armed") return "activa";
  return status.replaceAll("_", " ").toLowerCase();
}
