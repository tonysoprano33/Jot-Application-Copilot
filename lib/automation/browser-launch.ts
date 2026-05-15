import { execSync } from "node:child_process";
import path from "node:path";

const SUPPORTED_CHROMIUM_EXECUTABLES = ["brave", "chrome", "msedge", "chromium", "opera"];

export function resolvePreferredChromiumExecutable() {
  if (process.platform !== "win32") {
    return null;
  }

  try {
    const progIdOutput = execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice" /v ProgId',
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const progId = readRegistryValue(progIdOutput);
    if (!progId) {
      return null;
    }

    const commandOutput = execSync(`reg query "HKCR\\${progId}\\shell\\open\\command" /ve`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const launchCommand = readRegistryValue(commandOutput);
    const executablePath = extractExecutablePath(launchCommand);
    if (!executablePath) {
      return null;
    }

    const basename = path.basename(executablePath).toLowerCase();
    return SUPPORTED_CHROMIUM_EXECUTABLES.some((candidate) => basename.includes(candidate)) ? executablePath : null;
  } catch {
    return null;
  }
}

function readRegistryValue(output: string) {
  const match = output.match(/REG_\w+\s+(.+)$/m);
  return match?.[1]?.trim() ?? null;
}

function extractExecutablePath(command: string | null) {
  if (!command) {
    return null;
  }

  const quoted = command.match(/"([^"]+\.exe)"/i);
  if (quoted?.[1]) {
    return quoted[1];
  }

  const plain = command.match(/([A-Za-z]:\\[^ ]+\.exe)/i);
  return plain?.[1] ?? null;
}
