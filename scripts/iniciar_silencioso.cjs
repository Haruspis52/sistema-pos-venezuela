const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..");
const LOG_DIR = path.join(ROOT_DIR, "datos_locales");
const LOG_FILE = path.join(LOG_DIR, "server_startup.log");
const APP_URL = "http://localhost:3000";
const HEALTH_HOST = "127.0.0.1";
const HEALTH_PORT = 3000;

function appendLog(message) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [Launcher] ${message}\n`, "utf-8");
  } catch {}
}

function checkHealth(timeoutMs = 700) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: HEALTH_HOST,
        port: HEALTH_PORT,
        path: `/api/health?t=${Date.now()}`,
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
    path.join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
    localApp ? path.join(localApp, "BraveSoftware", "Brave-Browser", "Application", "brave.exe") : "",
  ].filter(Boolean);

  for (const exe of candidates) {
    try {
      if (fs.existsSync(exe)) return exe;
    } catch {}
  }
  return null;
}

function openBrowser() {
  const browser = findBrowserExecutable();
  if (browser) {
    appendLog(`Abriendo navegador en modo aplicacion: ${browser}`);
    const child = spawn(browser, [`--app=${APP_URL}`, "--start-maximized"], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
    return;
  }

  appendLog("Navegador Chromium no encontrado en rutas estandar; abriendo navegador predeterminado...");
  if (process.platform === "win32") {
    const child = spawn("cmd.exe", ["/c", "start", "", APP_URL], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
  }
}

function showWindowsError(message) {
  if (process.platform !== "win32") return;
  try {
    const safeMsg = String(message).replace(/"/g, "'").replace(/\r?\n/g, " | ").slice(0, 450);
    const vbs = `MsgBox "${safeMsg}", 48, "FaradayPOS Venezuela - Aviso de Inicio"`;
    const tmpVbs = path.join(LOG_DIR, "_aviso_inicio.vbs");
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.writeFileSync(tmpVbs, vbs, "utf-8");
    const child = spawn("wscript.exe", [tmpVbs], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
  } catch {}
}

function readTailLog(maxLines = 6) {
  try {
    const content = fs.readFileSync(LOG_FILE, "utf-8").trim();
    const lines = content.split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines).join(" | ");
  } catch {
    return "";
  }
}

async function main() {
  appendLog(`Iniciando desde ${ROOT_DIR} con Node ${process.version}`);

  // 1. Si el servidor ya responde 200 OK en /api/health, abrir ventana al instante sin duplicar procesos
  if (await checkHealth(600)) {
    appendLog("Servidor ya activo en puerto 3000. Abriendo ventana inmediatamente.");
    openBrowser();
    process.exit(0);
  }

  // 2. Verificar que existan las dependencias
  if (!fs.existsSync(path.join(ROOT_DIR, "node_modules"))) {
    const msg = "Falta la carpeta node_modules. Ejecuta primero INSTALAR_CLIENTE_NODEJS.bat.";
    appendLog(`ERROR: ${msg}`);
    showWindowsError(msg);
    process.exit(1);
  }

  // 3. Preparar archivo de log para capturar stdout y stderr reales del servidor hijo
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const logFd = fs.openSync(LOG_FILE, "a");

  const distServer = path.join(ROOT_DIR, "dist", "server.cjs");
  const distIndex = path.join(ROOT_DIR, "dist", "index.html");
  const distAssets = path.join(ROOT_DIR, "dist", "assets");
  const hasProdBundle =
    fs.existsSync(distServer) && fs.existsSync(distIndex) && fs.existsSync(distAssets);

  let serverChild;
  if (hasProdBundle) {
    appendLog("Arrancando en MODO PRODUCCION (dist/server.cjs)...");
    const prodEnv = { ...process.env, NODE_ENV: "production" };
    serverChild = spawn(process.execPath, [distServer], {
      cwd: ROOT_DIR,
      env: prodEnv,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", logFd, logFd],
    });
  } else {
    appendLog("Arrancando en MODO ESTANDAR (server.ts sin HMR)...");
    const devEnv = { ...process.env, DISABLE_HMR: "true" };
    delete devEnv.NODE_ENV;

    const tsxCli = path.join(ROOT_DIR, "node_modules", "tsx", "dist", "cli.mjs");
    if (fs.existsSync(tsxCli)) {
      serverChild = spawn(process.execPath, [tsxCli, path.join(ROOT_DIR, "server.ts")], {
        cwd: ROOT_DIR,
        env: devEnv,
        detached: true,
        windowsHide: true,
        stdio: ["ignore", logFd, logFd],
      });
    } else {
      const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      serverChild = spawn(npmCmd, ["run", "dev"], {
        cwd: ROOT_DIR,
        env: devEnv,
        detached: true,
        windowsHide: true,
        stdio: ["ignore", logFd, logFd],
        shell: process.platform === "win32",
      });
    }
  }

  let childExitedEarly = false;
  let childExitCode = null;
  serverChild.on("exit", (code) => {
    childExitedEarly = true;
    childExitCode = code;
  });
  serverChild.on("error", (err) => {
    childExitedEarly = true;
    appendLog(`ERROR lanzando proceso servidor: ${err.message || err}`);
  });

  serverChild.unref();

  // 4. Esperar activamente hasta que /api/health responda 200 (hasta 30s), saliendo al instante si el proceso muere
  let ready = false;
  for (let i = 0; i < 150; i++) {
    if (await checkHealth(500)) {
      ready = true;
      break;
    }
    if (childExitedEarly) {
      // Confirmar por ultima vez si otro proceso respondio justo en ese instante
      if (await checkHealth(500)) {
        ready = true;
      }
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  try {
    fs.closeSync(logFd);
  } catch {}

  if (ready) {
    appendLog("Servidor respondio HTTP 200 en /api/health. Abriendo interfaz.");
    openBrowser();
    process.exit(0);
  }

  const tail = readTailLog(4);
  const errMsg = childExitedEarly
    ? `El servidor Node.js se cerro al iniciar (codigo ${childExitCode}). Ejecuta INICIAR_SISTEMA_NODEJS.bat para ver el detalle. Ultimo log: ${tail}`
    : `El servidor tardo demasiado en responder en el puerto 3000. Revisa datos_locales/server_startup.log o ejecuta INICIAR_SISTEMA_NODEJS.bat.`;
  appendLog(`FALLO DE ARRANQUE: ${errMsg}`);
  showWindowsError(errMsg);
  process.exit(1);
}

main().catch((err) => {
  appendLog(`ERROR FATAL LAUNCHER: ${err?.stack || err}`);
  showWindowsError(`Error inesperado iniciando FaradayPOS: ${err?.message || err}`);
  process.exit(1);
});
