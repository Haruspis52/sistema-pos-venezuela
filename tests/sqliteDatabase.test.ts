import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { initSqliteDatabase, PosSqliteDatabase } from "../src/server/sqliteDatabase";

const tempDirs: string[] = [];
const openDbs: PosSqliteDatabase[] = [];

function createTempDataDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faraday-sqlite-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    try {
      db?.close();
    } catch {}
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

const SAMPLE_PRODUCTS = [
  {
    id: 1,
    codigo_barras: "7591001000101",
    nombre: "Harina PAN 1kg",
    categoria_id: 1,
    categoria_nombre: "Víveres",
    stock_actual: 42,
    stock_minimo: 10,
    costo_promedio: 1.05,
    precio_venta: 1.45,
    alicuota_iva: 0,
    unidad_medida: "Pza",
    se_vende_por_peso: false,
  },
  {
    id: 2,
    codigo_barras: "20001",
    nombre: "Queso Blanco Llanero",
    categoria_id: 2,
    categoria_nombre: "Charcutería",
    stock_actual: 12.75,
    stock_minimo: 2,
    costo_promedio: 5.5,
    precio_venta: 7.8,
    alicuota_iva: 0,
    unidad_medida: "Kg",
    se_vende_por_peso: true,
  },
];

const SAMPLE_SALES = [
  {
    id: 101,
    numero_factura: "FAC-000001",
    numero_control: "00-000001",
    fecha_hora: "2026-12-03T14:20:00.000Z",
    cliente_rif: "V-20123456",
    cliente_nombre: "María Pérez",
    metodo_pago: "Pago Móvil",
    tasa_bcv: 52.4,
    total_usd: 9.25,
    total_ves: 484.7,
    estado: "ACTIVA",
  },
];

const SAMPLE_KARDEX = [
  {
    id: 501,
    producto_id: 2,
    producto_nombre: "Queso Blanco Llanero",
    tipo: "SALIDA_VENTA",
    cantidad: 0.5,
    costo_unitario: 5.5,
    stock_resultante: 12.25,
    fecha_hora: "2026-12-03T14:20:00.000Z",
    referencia_factura: "FAC-000001",
  },
];

describe("SQLite Local POS Database Engine", () => {
  it("persists data atomically with node:sqlite WAL mode, projects relational tables, and survives reopen", async () => {
    const dataDir = createTempDataDir();
    const db = await initSqliteDatabase({ dataDir });
    openDbs.push(db);

    expect(db.engine).toBe("node:sqlite");

    const saveRes = db.saveKeys({
      sqlite_inventario_venezuela_productos_v3: JSON.stringify(SAMPLE_PRODUCTS),
      sqlite_inventario_venezuela_ventas_v3: JSON.stringify(SAMPLE_SALES),
      sqlite_inventario_venezuela_kardex_v3: JSON.stringify(SAMPLE_KARDEX),
      sqlite_inventario_venezuela_bcv_rate_v2: "52.40",
    });

    expect(saveRes.keysSaved).toBe(4);
    expect(saveRes.revision).toBe(1);

    const status = db.getStatus();
    expect(status.walEnabled).toBe(true);
    expect(status.counts.productos).toBe(2);
    expect(status.counts.ventas).toBe(1);
    expect(status.counts.kardex_movimientos).toBe(1);
    expect(status.counts.kv_entries).toBe(4);

    // Export binary backup and check SQLite 3 magic header
    const bin = db.exportBinaryBuffer();
    expect(bin.subarray(0, 16).toString("utf8")).toBe("SQLite format 3\0");
    expect(bin.length).toBeGreaterThan(4096);

    // Close and reopen from disk
    db.close();
    const reopened = await initSqliteDatabase({ dataDir });
    openDbs.push(reopened);

    const snap = reopened.getAllKeys();
    expect(snap.found).toBe(true);
    expect(snap.revision).toBe(1);
    expect(JSON.parse(snap.keys.sqlite_inventario_venezuela_productos_v3)).toHaveLength(2);
    expect(snap.keys.sqlite_inventario_venezuela_bcv_rate_v2).toBe("52.40");
  });

  it("works identically using the pure-WASM sql.js fallback engine and interoperates with pos.db", async () => {
    const dataDir = createTempDataDir();
    const wasmDb = await initSqliteDatabase({ dataDir, forceEngine: "sql.js" });
    openDbs.push(wasmDb);

    expect(wasmDb.engine).toBe("sql.js");

    const res = wasmDb.saveKeys({
      sqlite_inventario_venezuela_productos_v3: JSON.stringify(SAMPLE_PRODUCTS),
      sqlite_bodega_fiados_v3: JSON.stringify([
        { id: "f-1", nombre: "Carlos", telefono: "04120001122", saldo_deuda_usd: 15.5, saldo_deuda_ves: 812.2 },
      ]),
    });

    expect(res.keysSaved).toBe(2);
    expect(wasmDb.getStatus().counts.productos).toBe(2);
    expect(wasmDb.getStatus().counts.fiados).toBe(1);

    const exported = wasmDb.exportBinaryBuffer();
    expect(exported.subarray(0, 16).toString("utf8")).toBe("SQLite format 3\0");

    wasmDb.close();

    // Reopen the exact same pos.db file with the default native engine to prove 100% binary compatibility
    const nativeReopen = await initSqliteDatabase({ dataDir });
    openDbs.push(nativeReopen);

    const readBack = nativeReopen.getAllKeys();
    expect(readBack.found).toBe(true);
    expect(readBack.revision).toBe(1);
    expect(nativeReopen.getStatus().counts.productos).toBe(2);
    expect(nativeReopen.getStatus().counts.fiados).toBe(1);
  });

  it("enforces key allowlist, resists SQL injection payloads, and confines db path inside dataDir", async () => {
    const dataDir = createTempDataDir();
    const db = await initSqliteDatabase({ dataDir, dbFilename: "../../escape_attempt.db" });
    openDbs.push(db);

    // Path traversal filename must be flattened inside dataDir
    expect(path.dirname(db.getStatus().dbPath)).toBe(path.resolve(dataDir));
    expect(path.basename(db.getStatus().dbPath)).toBe("escape_attempt.db");

    const sqliProduct = [
      {
        id: 1,
        codigo_barras: "123'; DROP TABLE productos; --",
        nombre: "Café'); DELETE FROM kv_store; --",
        categoria_id: 1,
        categoria_nombre: "Víveres",
        stock_actual: 5,
        stock_minimo: 1,
        costo_promedio: 2,
        precio_venta: 3,
        alicuota_iva: 0,
        unidad_medida: "Pza",
      },
    ];

    const saveRes = db.saveKeys({
      sqlite_inventario_venezuela_productos_v3: JSON.stringify(sqliProduct),
      "__proto__": "malicious",
      "arbitrary_untrusted_key": "should_not_be_saved",
    });

    expect(saveRes.keysSaved).toBe(1);
    const snap = db.getAllKeys();
    expect(snap.keys["arbitrary_untrusted_key"]).toBeUndefined();
    expect(db.getStatus().counts.productos).toBe(1);
    const parsed = JSON.parse(snap.keys.sqlite_inventario_venezuela_productos_v3);
    expect(parsed[0].nombre).toBe("Café'); DELETE FROM kv_store; --");
  });

  it("auto-migrates legacy db_snapshot.json into SQLite once and preserves .migrated.bak", async () => {
    const dataDir = createTempDataDir();
    const legacyPath = path.join(dataDir, "db_snapshot.json");

    fs.writeFileSync(
      legacyPath,
      JSON.stringify({
        updatedAt: "2026-12-01T10:00:00.000Z",
        keys: {
          sqlite_inventario_venezuela_productos_v3: JSON.stringify(SAMPLE_PRODUCTS),
          sqlite_inventario_venezuela_ventas_v3: JSON.stringify(SAMPLE_SALES),
          sqlite_inventario_venezuela_bcv_rate_v2: "50.00",
        },
      }),
      "utf-8"
    );

    const db = await initSqliteDatabase({ dataDir });
    openDbs.push(db);

    const status = db.getStatus();
    expect(status.migratedFromJsonAt).toBeTruthy();
    expect(status.counts.productos).toBe(2);
    expect(status.counts.ventas).toBe(1);
    expect(status.counts.kv_entries).toBe(3);

    // Original JSON moved safely to .migrated.bak
    expect(fs.existsSync(legacyPath)).toBe(false);
    expect(fs.existsSync(`${legacyPath}.migrated.bak`)).toBe(true);
  });

  it("clears all tables cleanly and increments revision on clearAllData()", async () => {
    const dataDir = createTempDataDir();
    const db = await initSqliteDatabase({ dataDir });
    openDbs.push(db);

    db.saveKeys({
      sqlite_inventario_venezuela_productos_v3: JSON.stringify(SAMPLE_PRODUCTS),
      sqlite_inventario_venezuela_ventas_v3: JSON.stringify(SAMPLE_SALES),
    });
    expect(db.getRevision().revision).toBe(1);

    const cleared = db.clearAllData();
    expect(cleared.revision).toBe(2);

    const status = db.getStatus();
    expect(status.counts.productos).toBe(0);
    expect(status.counts.ventas).toBe(0);
    expect(status.counts.kv_entries).toBe(0);
    expect(db.getAllKeys().found).toBe(false);
  });
});
