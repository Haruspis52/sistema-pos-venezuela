const fs = require("fs");
const path = require("path");

const DEFAULT_REPO = "Haruspis52/sistema-pos-venezuela";
const ROOT_DIR = path.resolve(__dirname, "..");

const SKIP_PREFIXES = [
  ".git/",
  ".env",
  "node_modules/",
  "datos_locales/",
  "backups/",
  "facturas_emitidas/",
];

function shouldSkip(relPath) {
  const normalized = relPath.replace(/\\/g, "/");
  if (!normalized) return true;
  if (SKIP_PREFIXES.some((prefix) => normalized === prefix.replace(/\/$/, "") || normalized.startsWith(prefix))) {
    return true;
  }
  if (normalized.endsWith(".sqlite") || normalized.endsWith(".db")) {
    return true;
  }
  return false;
}

async function downloadZipBuffer(repo) {
  const urls = [
    `https://codeload.github.com/${repo}/zip/refs/heads/main`,
    `https://github.com/${repo}/archive/refs/heads/main.zip`,
    `https://codeload.github.com/${repo}/zip/refs/heads/master`,
  ];

  for (const url of urls) {
    try {
      console.log(`[Updater] Descargando desde ${url} ...`);
      const res = await fetch(url, {
        headers: {
          "User-Agent": "FaradayPOS-Updater",
          Accept: "application/zip, application/octet-stream, */*",
        },
        redirect: "follow",
      });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        return Buffer.from(arr);
      }
      console.warn(`[Updater] HTTP ${res.status} en ${url}`);
    } catch (err) {
      console.warn(`[Updater] Error en ${url}: ${err.message || err}`);
    }
  }
  throw new Error(`No se pudo descargar el paquete ZIP desde GitHub (${repo}). Verifica tu conexión a internet.`);
}

async function main() {
  const repoArg = process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2].trim() : DEFAULT_REPO;
  const cleanRepo = repoArg
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "") || DEFAULT_REPO;

  let JSZip;
  try {
    JSZip = require("jszip");
  } catch {
    throw new Error("Falta la librería jszip. Ejecuta primero: npm install --include=dev");
  }

  const zipBuffer = await downloadZipBuffer(cleanRepo);
  const zip = await JSZip.loadAsync(zipBuffer);

  const rootFolder = Object.keys(zip.files).find((f) => f.endsWith("/") && f.split("/").length === 2) || "";
  const filesToWrite = [];

  for (const [relativePath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    let targetRel = rootFolder && relativePath.startsWith(rootFolder)
      ? relativePath.slice(rootFolder.length)
      : relativePath;

    if (shouldSkip(targetRel)) continue;

    const fullPath = path.join(ROOT_DIR, targetRel);
    const data = await entry.async("nodebuffer");
    filesToWrite.push({ fullPath, dir: path.dirname(fullPath), data });
  }

  for (const item of filesToWrite) {
    if (!fs.existsSync(item.dir)) {
      fs.mkdirSync(item.dir, { recursive: true });
    }
    fs.writeFileSync(item.fullPath, item.data);
  }

  let version = "";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf-8"));
    version = pkg.version ? ` (v${pkg.version})` : "";
  } catch {}

  console.log(`[OK] Se actualizaron ${filesToWrite.length} archivos desde GitHub${version} sin tocar tus datos locales.`);
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message || err}`);
  process.exit(1);
});
