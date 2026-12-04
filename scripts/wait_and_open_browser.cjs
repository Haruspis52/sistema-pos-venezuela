const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const APP_URL = "http://localhost:3000";
const HEALTH_HOST = "127.0.0.1";
const HEALTH_PORT = 3000;
const HEALTH_PATH = "/api/health";

function checkHealth(timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: HEALTH_HOST,
        port: HEALTH_PORT,
        path: `${HEALTH_PATH}?t=${Date.now()}`,
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

function findBrowserExecutable() {
  if (process.platform !== "win32") return null;
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localApp = process.env.LOCALAPPDATA || "";

  const candidates = [
    path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
    localApp ? path.join(localApp, "Google", "Chrome", "Application", "chrome.exe") : "",
    path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
    localApp ? path.join(localApp, "Microsoft", "Edge", "Application", "msedge.exe") : "",
  ].filter(Boolean);

  for (const exe of candidates) {
    try {
      if (fs.existsSync(exe)) return exe;
    } catch {}
  }
  return null;
}

function openAppWindow() {
  const browser = findBrowserExecutable();
  if (browser) {
    const child = spawn(browser, [`--app=${APP_URL}`, "--start-maximized"], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
    return;
  }

  if (process.platform === "win32") {
    const child = spawn("cmd.exe", ["/c", "start", "", APP_URL], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));

  if (args.has("--check-only")) {
    const ok = await checkHealth(900);
    process.exit(ok ? 0 : 1);
  }

  if (args.has("--open-now")) {
    openAppWindow();
    process.exit(0);
  }

  // Esperar hasta 45 segundos (180 intentos x 250ms) a que /api/health responda 200
  for (let i = 0; i < 180; i++) {
    const ok = await checkHealth(700);
    if (ok) {
      openAppWindow();
      process.exit(0);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  process.exit(1);
}

main().catch(() => process.exit(1));
