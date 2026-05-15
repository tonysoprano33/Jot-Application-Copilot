import { chromium } from "playwright";

const appUrl = process.env.APP_URL ?? "http://127.0.0.1:3013";
const requiredTexts: string[] = [];

const viewports = [
  { name: "desktop", width: 1440, height: 1200 },
  { name: "mobile", width: 390, height: 844 },
] as const;

async function verifyViewport(page: import("playwright").Page, name: string) {
  try {
    await page.goto(appUrl, { waitUntil: "domcontentloaded", timeout: 120_000 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("ERR_CONNECTION_REFUSED")) {
      throw new Error(`[${name}] No pude abrir ${appUrl}. Levanta la app antes de correr el smoke test.`);
    }

    throw error;
  }

  const title = await page.title();
  if (title !== "Job Application Copilot") {
    throw new Error(`[${name}] Titulo inesperado: ${title}`);
  }

  const bodyHasWorkspace = (await page.getByText("Panel de postulaciones", { exact: false }).count()) > 0;
  const bodyHasActivation = (await page.getByText("Activar modo real", { exact: false }).count()) > 0;
  if (!bodyHasWorkspace && !bodyHasActivation) {
    throw new Error(`[${name}] No encontre una pantalla reconocible de inicio o activacion.`);
  }
  if (bodyHasWorkspace && (await page.getByText("Secciones", { exact: false }).count()) === 0) {
    throw new Error(`[${name}] No encontre la navegacion por secciones.`);
  }

  for (const text of requiredTexts) {
    const locator = page.getByText(text, { exact: false });
    if ((await locator.count()) === 0) {
      throw new Error(`[${name}] No encontre el texto esperado: ${text}`);
    }
  }

  const hasHorizontalOverflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth + 4;
  });

  if (hasHorizontalOverflow) {
    throw new Error(`[${name}] Detecte overflow horizontal en la pagina`);
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const consoleErrors: string[] = [];
  const requestFailures: string[] = [];
  const pageErrors: string[] = [];

  try {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });

      page.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(`[${viewport.name}] ${message.text()}`);
        }
      });

      page.on("pageerror", (error) => {
        pageErrors.push(`[${viewport.name}] ${error.message}`);
      });

      page.on("requestfailed", (request) => {
        requestFailures.push(`[${viewport.name}] ${request.method()} ${request.url()} :: ${request.failure()?.errorText ?? "unknown"}`);
      });

      await verifyViewport(page, viewport.name);
      await page.close();
    }

    if (consoleErrors.length > 0) {
      throw new Error(`Errores de consola detectados:\n${consoleErrors.join("\n")}`);
    }

    if (pageErrors.length > 0) {
      throw new Error(`Errores de pagina detectados:\n${pageErrors.join("\n")}`);
    }

    if (requestFailures.length > 0) {
      throw new Error(`Requests fallidos detectados:\n${requestFailures.join("\n")}`);
    }

    console.log(`Smoke UI OK: ${appUrl} (${viewports.map((viewport) => viewport.name).join(", ")})`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
