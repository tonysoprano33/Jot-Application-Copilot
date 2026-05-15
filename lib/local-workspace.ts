import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

const isWindows = process.platform === "win32";
const defaultDatabaseUrl = "file:./local.db";
const legacyBundledPostgresUrl = "postgresql://postgres:postgres@localhost:5432/job_application_copilot?schema=public";

type PrepareLocalWorkspaceOptions = {
  installBrowser?: boolean;
  regenerateClient?: boolean;
  seedStarterData?: boolean;
};

export function runCommand(command: string, args: string[], label: string) {
  console.log(`\n> ${label}`);
  const useShell = isWindows && /\.(cmd|bat)$/i.test(command);
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    stdio: "inherit",
    shell: useShell,
  });

  if (result.status !== 0) {
    const extraDetail = result.error ? ` ${result.error.message}` : "";
    throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}.${extraDetail}`);
  }
}

export function getNpmCommand() {
  return isWindows ? "npm.cmd" : "npm";
}

export function getNpxCommand() {
  return isWindows ? "npx.cmd" : "npx";
}

export function ensureEnvFile() {
  const envPath = path.resolve(process.cwd(), ".env");
  const envExamplePath = path.resolve(process.cwd(), ".env.example");

  if (!existsSync(envPath)) {
    if (existsSync(envExamplePath)) {
      copyFileSync(envExamplePath, envPath);
      console.log("Created .env from .env.example");
    } else {
      writeFileSync(envPath, `DATABASE_URL="${defaultDatabaseUrl}"\n`, "utf8");
      console.log("Created .env with local defaults");
    }
  }

  normalizeDatabaseUrl(envPath);
  return envPath;
}

export function readDatabaseUrl() {
  const envPath = path.resolve(process.cwd(), ".env");

  if (existsSync(envPath)) {
    const content = readFileSync(envPath, "utf8");
    const parsed = parse(content);
    if (parsed.DATABASE_URL) {
      process.env.DATABASE_URL = parsed.DATABASE_URL;
      return parsed.DATABASE_URL;
    }
  }

  return process.env.DATABASE_URL ?? null;
}

export function isSqliteDatabaseUrl(databaseUrl: string) {
  return databaseUrl.startsWith("file:");
}

export function resolveSqliteDatabasePath(databaseUrl: string) {
  if (!isSqliteDatabaseUrl(databaseUrl)) {
    return null;
  }

  const rawPath = databaseUrl.slice("file:".length);
  if (!rawPath) {
    return null;
  }

  const normalizedPath = rawPath.replace(/^\.[\\/]/, "");
  if (path.isAbsolute(normalizedPath)) {
    return normalizedPath;
  }

  return path.resolve(process.cwd(), "prisma", normalizedPath);
}

export function prepareLocalWorkspace(options: PrepareLocalWorkspaceOptions = {}) {
  const { installBrowser = false, regenerateClient = true, seedStarterData = false } = options;

  ensureEnvFile();
  const databaseUrl = readDatabaseUrl();
  if (!databaseUrl) {
    throw new Error("Missing DATABASE_URL. Recreate .env and try again.");
  }

  const sqlitePath = resolveSqliteDatabasePath(databaseUrl);
  if (sqlitePath) {
    mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }

  const npxCommand = getNpxCommand();

  if (regenerateClient) {
    runCommand(npxCommand, ["prisma", "generate"], "Generate Prisma Client");
  }
  runCommand(npxCommand, ["prisma", "db", "push"], "Create local database");

  if (seedStarterData) {
    const npmCommand = getNpmCommand();
    runCommand(npmCommand, ["run", "generate:sample-cvs"], "Generate sample CV placeholders");
    runCommand(npmCommand, ["run", "seed"], "Seed starter data");
  }

  if (installBrowser) {
    installAutomationBrowser();
  }

  return {
    databaseUrl,
    sqlitePath,
  };
}

export function installAutomationBrowser() {
  const npxCommand = getNpxCommand();
  runCommand(npxCommand, ["playwright", "install", "chromium"], "Install browser automation");
}

export function resetLocalWorkspace(options: { seedStarterData?: boolean } = {}) {
  const { seedStarterData = false } = options;

  ensureEnvFile();
  const databaseUrl = readDatabaseUrl();
  if (!databaseUrl) {
    throw new Error("Missing DATABASE_URL. Recreate .env and try again.");
  }

  const sqlitePath = resolveSqliteDatabasePath(databaseUrl);
  if (sqlitePath) {
    for (const suffix of ["", "-journal", "-shm", "-wal"]) {
      rmSync(`${sqlitePath}${suffix}`, { force: true });
    }
    mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }

  const npxCommand = getNpxCommand();

  runCommand(npxCommand, ["prisma", "generate"], "Generate Prisma Client");
  runCommand(npxCommand, ["prisma", "db", "push", "--force-reset", "--accept-data-loss"], "Reset local database");

  if (seedStarterData) {
    const npmCommand = getNpmCommand();
    runCommand(npmCommand, ["run", "generate:sample-cvs"], "Generate sample CV placeholders");
    runCommand(npmCommand, ["run", "seed"], "Seed starter data");
  }
}

function normalizeDatabaseUrl(envPath: string) {
  const content = readFileSync(envPath, "utf8");
  const parsed = parse(content);
  const currentValue = parsed.DATABASE_URL;
  const nextValue =
    !currentValue || currentValue === legacyBundledPostgresUrl
      ? defaultDatabaseUrl
      : currentValue;

  if (nextValue !== currentValue) {
    const nextContent = upsertEnvValue(content, "DATABASE_URL", nextValue);
    writeFileSync(envPath, nextContent, "utf8");
  }

  process.env.DATABASE_URL = nextValue;
}

function upsertEnvValue(content: string, key: string, value: string) {
  const line = `${key}="${value}"`;
  const pattern = new RegExp(`^${key}=.*$`, "m");

  if (pattern.test(content)) {
    return content.replace(pattern, line);
  }

  return `${content.trimEnd()}\n${line}\n`;
}
