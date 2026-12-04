import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import packageJson from "../package.json";
import { APP_VERSION } from "../src/version";

const ROOT_DIR = process.cwd();

describe("Integridad del Servidor de Producción y Actualizador (Regresión 'Not Found')", () => {
  it("mantiene sincronizada la versión entre package.json y src/version.ts", () => {
    expect(packageJson.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_VERSION).toBe(packageJson.version);
  });

  it("server.ts protege el actualizador eliminando NODE_ENV=production y respaldando dist/", () => {
    const serverSource = fs.readFileSync(path.join(ROOT_DIR, "server.ts"), "utf-8");

    // Evita que npm install omita devDependencies (esbuild, tailwindcss) al actualizar en modo producción
    expect(serverSource).toContain("delete childEnv.NODE_ENV");
    expect(serverSource).toContain("npm install --include=dev");
    // Respaldo y restauración atómica de dist/ si npm run build llega a fallar
    expect(serverSource).toContain("dist_backup_tmp");
    // Verificación de dist/index.html antes de devolver sendFile o ready: true
    expect(serverSource).toContain("fs.existsSync(distIndexPath)");
  });

  it("scripts/actualizar_sistema.bat e INICIAR_SISTEMA_NODEJS.bat incluyen las protecciones de producción", () => {
    const updateBat = fs.readFileSync(
      path.join(ROOT_DIR, "scripts", "actualizar_sistema.bat"),
      "utf-8"
    );
    const startBat = fs.readFileSync(
      path.join(ROOT_DIR, "INICIAR_SISTEMA_NODEJS.bat"),
      "utf-8"
    );

    expect(updateBat).toContain('set "NODE_ENV="');
    expect(updateBat).toContain("npm install --include=dev");
    expect(updateBat).toContain("descargar_actualizacion.cjs");
    expect(fs.existsSync(path.join(ROOT_DIR, "scripts", "descargar_actualizacion.cjs"))).toBe(true);
    expect(startBat).toContain('if not exist "dist\\index.html"');
    expect(startBat).toContain('if not exist "dist\\assets"');
    expect(startBat).toContain("wait_and_open_browser.cjs");
    expect(startBat).not.toContain("Invoke-WebRequest");
    expect(fs.existsSync(path.join(ROOT_DIR, "scripts", "wait_and_open_browser.cjs"))).toBe(true);
  });

  it("INICIAR_EN_SEGUNDO_PLANO.vbs delega en el lanzador puro Node.js (scripts/iniciar_silencioso.cjs) sin WinHTTP ni netstat", () => {
    const vbsSource = fs.readFileSync(
      path.join(ROOT_DIR, "INICIAR_EN_SEGUNDO_PLANO.vbs"),
      "utf-8"
    );
    const vbsCodeOnly = vbsSource
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("'"))
      .join("\n");

    const silentLauncherPath = path.join(ROOT_DIR, "scripts", "iniciar_silencioso.cjs");
    expect(fs.existsSync(silentLauncherPath)).toBe(true);
    const launcherSource = fs.readFileSync(silentLauncherPath, "utf-8");

    expect(vbsCodeOnly).toContain("scripts\\iniciar_silencioso.cjs");
    expect(vbsCodeOnly).not.toContain("ServerXMLHTTP");
    expect(vbsCodeOnly).not.toContain("findstr :3000");
    expect(vbsCodeOnly).not.toContain("netstat -ano");
    expect(vbsCodeOnly).not.toContain("cmd /c cd /d");
    expect(launcherSource).toContain("/api/health");
    expect(launcherSource).toContain("server_startup.log");
  });

  it("desactiva Vite HMR en server.ts y evita el bucle de recarga automática en index.html", () => {
    const serverSource = fs.readFileSync(path.join(ROOT_DIR, "server.ts"), "utf-8");
    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf-8");

    expect(serverSource).toContain("hmr: false");
    expect(serverSource).toContain("watch: null");
    expect(indexHtml).not.toContain("mountWatchdog");
    expect(indexHtml).toContain("pos_preload_retried");
  });

  it("protege datos_locales en .gitignore y actualizador ZIP, evita actualizaciones concurrentes y soporta borrado real en reset de fábrica", () => {
    const serverSource = fs.readFileSync(path.join(ROOT_DIR, "server.ts"), "utf-8");
    const gitignore = fs.readFileSync(path.join(ROOT_DIR, ".gitignore"), "utf-8");
    const installBat = fs.readFileSync(path.join(ROOT_DIR, "INSTALAR_CLIENTE_NODEJS.bat"), "utf-8");

    expect(gitignore).toContain("datos_locales/");
    expect(gitignore).toContain("facturas_emitidas/");
    expect(serverSource).toContain('normalizedRel.startsWith("datos_locales/")');
    expect(serverSource).toContain("isUpdateInProgress");
    expect(serverSource).toContain('app.delete("/api/storage/snapshot"');
    expect(serverSource).toContain('execFile("explorer.exe"');
    expect(installBat).toContain("npm install --include=dev");
  });

  it("si existe compilación en dist/, contiene index.html válido y server.cjs", () => {
    const distDir = path.join(ROOT_DIR, "dist");
    const distIndex = path.join(distDir, "index.html");
    const distServer = path.join(distDir, "server.cjs");

    if (fs.existsSync(distDir)) {
      expect(fs.existsSync(distIndex)).toBe(true);
      expect(fs.existsSync(distServer)).toBe(true);
      const html = fs.readFileSync(distIndex, "utf-8");
      expect(html.toLowerCase()).toContain("<!doctype html>");
      expect(html).toContain("<div id=\"root\">");
    }
  });
});
