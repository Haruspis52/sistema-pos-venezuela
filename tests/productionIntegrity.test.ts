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
    expect(startBat).toContain('if not exist "dist\\index.html"');
    expect(startBat).toContain('if not exist "dist\\assets"');
    expect(startBat).toContain("/api/health");
  });

  it("INICIAR_EN_SEGUNDO_PLANO.vbs espera activamente a /api/health sin falsos positivos de netstat", () => {
    const vbsSource = fs.readFileSync(
      path.join(ROOT_DIR, "INICIAR_EN_SEGUNDO_PLANO.vbs"),
      "utf-8"
    );
    const vbsCodeOnly = vbsSource
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith("'"))
      .join("\n");

    expect(vbsCodeOnly).toContain("http://127.0.0.1:3000/api/health");
    expect(vbsCodeOnly).toContain("IsServerReady");
    expect(vbsCodeOnly).not.toContain("findstr :3000");
    expect(vbsCodeOnly).not.toContain("netstat -ano");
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
