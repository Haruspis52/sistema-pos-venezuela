import fs from "fs";
import path from "path";
import { createRequire } from "module";

export type SqliteEngineType = "node:sqlite" | "sql.js";

export interface SqliteStatusInfo {
  engine: SqliteEngineType;
  walEnabled: boolean;
  dbPath: string;
  fileSizeBytes: number;
  revision: number;
  updatedAt: string | null;
  migratedFromJsonAt: string | null;
  counts: {
    productos: number;
    categorias: number;
    ventas: number;
    kardex_movimientos: number;
    fiados: number;
    cierres_caja: number;
    clientes: number;
    kv_entries: number;
  };
}

export interface SqliteSnapshotReadResult {
  found: boolean;
  keys: Record<string, string>;
  revision: number;
  updatedAt: string | null;
  engine: SqliteEngineType;
}

/**
 * Claves oficiales permitidas del sistema POS para prevenir escritura arbitraria.
 */
export const ALLOWED_POS_KV_KEYS = new Set<string>([
  "sqlite_inventario_venezuela_productos_v3",
  "sqlite_inventario_venezuela_categorias_v2",
  "sqlite_inventario_venezuela_kardex_v3",
  "sqlite_inventario_venezuela_ventas_v3",
  "sqlite_inventario_venezuela_bcv_rate_v2",
  "sqlite_inventario_venezuela_correlativos_v3",
  "sqlite_bodega_fiados_v3",
  "sqlite_bodega_cierres_caja_v3",
  "sqlite_subscription_license_v1",
  "sqlite_pos_operational_mode_v1",
  "sqlite_pos_users_v1",
  "sqlite_pos_current_user_v1",
  "sqlite_negocio_cliente_config_v1",
  "sqlite_initial_setup_completed_v1",
  "sistema_edicion_activa",
  "sqlite_clientes_directorio_v1",
  "sqlite_emisor_fiscal_v1",
  "pos_global_billing_config_v1",
  "sqlite_license_clock_guard_v1",
]);

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS db_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv_store (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categorias (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  raw_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS productos (
  id INTEGER PRIMARY KEY,
  codigo_barras TEXT NOT NULL DEFAULT '',
  nombre TEXT NOT NULL,
  categoria_id INTEGER NOT NULL DEFAULT 1,
  stock_actual REAL NOT NULL DEFAULT 0,
  stock_minimo REAL NOT NULL DEFAULT 0,
  precio_costo REAL NOT NULL DEFAULT 0,
  precio_venta REAL NOT NULL DEFAULT 0,
  alicuota_iva INTEGER NOT NULL DEFAULT 16,
  unidad_medida TEXT NOT NULL DEFAULT 'Pza',
  venta_por_peso INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_productos_codigo ON productos (codigo_barras);
CREATE INDEX IF NOT EXISTS idx_productos_nombre ON productos (nombre);

CREATE TABLE IF NOT EXISTS ventas (
  id INTEGER PRIMARY KEY,
  numero_factura TEXT NOT NULL DEFAULT '',
  numero_control TEXT NOT NULL DEFAULT '',
  fecha_hora TEXT NOT NULL DEFAULT '',
  cliente_rif TEXT NOT NULL DEFAULT '',
  cliente_nombre TEXT NOT NULL DEFAULT '',
  metodo_pago TEXT NOT NULL DEFAULT '',
  tasa_bcv REAL NOT NULL DEFAULT 0,
  total_usd REAL NOT NULL DEFAULT 0,
  total_ves REAL NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'ACTIVA',
  raw_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ventas_fecha ON ventas (fecha_hora);
CREATE INDEX IF NOT EXISTS idx_ventas_factura ON ventas (numero_factura);

CREATE TABLE IF NOT EXISTS kardex_movimientos (
  id INTEGER PRIMARY KEY,
  producto_id INTEGER NOT NULL DEFAULT 0,
  producto_nombre TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',
  cantidad REAL NOT NULL DEFAULT 0,
  costo_unitario REAL NOT NULL DEFAULT 0,
  stock_resultante REAL NOT NULL DEFAULT 0,
  fecha_hora TEXT NOT NULL DEFAULT '',
  referencia_factura TEXT NOT NULL DEFAULT '',
  raw_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kardex_producto ON kardex_movimientos (producto_id);

CREATE TABLE IF NOT EXISTS fiados (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL DEFAULT '',
  telefono TEXT NOT NULL DEFAULT '',
  saldo_deuda_usd REAL NOT NULL DEFAULT 0,
  saldo_deuda_ves REAL NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cierres_caja (
  id TEXT PRIMARY KEY,
  fecha TEXT NOT NULL DEFAULT '',
  cajero TEXT NOT NULL DEFAULT '',
  total_general_usd REAL NOT NULL DEFAULT 0,
  total_general_ves REAL NOT NULL DEFAULT 0,
  estado_cuadre TEXT NOT NULL DEFAULT 'CUADRADA',
  raw_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  cedula_rif TEXT NOT NULL DEFAULT '',
  nombre_completo TEXT NOT NULL DEFAULT '',
  telefono TEXT NOT NULL DEFAULT '',
  saldo_deuda_usd REAL NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL
);
`;

interface LowLevelAdapter {
  readonly engine: SqliteEngineType;
  readonly walEnabled: boolean;
  exec(sql: string): void;
  run(sql: string, params?: Array<string | number | null>): void;
  get<T = Record<string, unknown>>(
    sql: string,
    params?: Array<string | number | null>
  ): T | undefined;
  all<T = Record<string, unknown>>(
    sql: string,
    params?: Array<string | number | null>
  ): T[];
  persistToDisk(): void;
  exportBinary(): Buffer;
  close(): void;
}

function getDynamicRequire(): NodeRequire {
  if (typeof require === "function") {
    return require;
  }
  return createRequire(import.meta.url);
}

function tryCreateNodeSqliteAdapter(dbFilePath: string): LowLevelAdapter | null {
  try {
    const req = getDynamicRequire();
    const nodeSqlite = req("node:sqlite") as {
      DatabaseSync: new (filename: string) => {
        exec(sql: string): void;
        prepare(sql: string): {
          run(...args: Array<string | number | null>): unknown;
          get(...args: Array<string | number | null>): Record<string, unknown> | undefined;
          all(...args: Array<string | number | null>): Array<Record<string, unknown>>;
        };
        close(): void;
      };
    };

    if (!nodeSqlite || typeof nodeSqlite.DatabaseSync !== "function") {
      return null;
    }

    const db = new nodeSqlite.DatabaseSync(dbFilePath);
    let walEnabled = false;
    try {
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA synchronous = NORMAL;");
      db.exec("PRAGMA busy_timeout = 5000;");
      db.exec("PRAGMA foreign_keys = ON;");
      const modeRow = db.prepare("PRAGMA journal_mode;").get() as
        | { journal_mode?: string }
        | undefined;
      walEnabled = String(modeRow?.journal_mode || "").toLowerCase() === "wal";
    } catch {
      walEnabled = false;
    }

    const stmtCache = new Map<
      string,
      ReturnType<typeof db.prepare>
    >();

    const getStmt = (sql: string) => {
      let s = stmtCache.get(sql);
      if (!s) {
        s = db.prepare(sql);
        stmtCache.set(sql, s);
      }
      return s;
    };

    return {
      engine: "node:sqlite",
      walEnabled,
      exec(sql: string) {
        db.exec(sql);
      },
      run(sql: string, params: Array<string | number | null> = []) {
        getStmt(sql).run(...params);
      },
      get<T = Record<string, unknown>>(
        sql: string,
        params: Array<string | number | null> = []
      ): T | undefined {
        return getStmt(sql).get(...params) as T | undefined;
      },
      all<T = Record<string, unknown>>(
        sql: string,
        params: Array<string | number | null> = []
      ): T[] {
        return getStmt(sql).all(...params) as T[];
      },
      persistToDisk() {
        // node:sqlite escribe directamente en disco vía WAL en cada COMMIT
      },
      exportBinary(): Buffer {
        try {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        } catch {}
        return fs.readFileSync(dbFilePath);
      },
      close() {
        stmtCache.clear();
        try {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        } catch {}
        db.close();
      },
    };
  } catch {
    return null;
  }
}

async function createSqlJsAdapter(dbFilePath: string): Promise<LowLevelAdapter> {
  const req = getDynamicRequire();
  const initSqlJsModule = req("sql.js");
  const initSqlJs =
    typeof initSqlJsModule === "function"
      ? initSqlJsModule
      : initSqlJsModule?.default;

  const wasmPath = req.resolve("sql.js/dist/sql-wasm.wasm");
  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });

  const existingBytes = fs.existsSync(dbFilePath)
    ? new Uint8Array(fs.readFileSync(dbFilePath))
    : undefined;
  const db = existingBytes ? new SQL.Database(existingBytes) : new SQL.Database();
  const tmpPath = `${dbFilePath}.tmp`;

  const persist = () => {
    const exported = db.export();
    const buf = Buffer.from(exported);
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, dbFilePath);
  };

  return {
    engine: "sql.js",
    walEnabled: false,
    exec(sql: string) {
      db.exec(sql);
    },
    run(sql: string, params: Array<string | number | null> = []) {
      db.run(sql, params);
    },
    get<T = Record<string, unknown>>(
      sql: string,
      params: Array<string | number | null> = []
    ): T | undefined {
      const stmt = db.prepare(sql);
      try {
        if (params.length > 0) stmt.bind(params);
        if (stmt.step()) {
          return stmt.getAsObject() as T;
        }
        return undefined;
      } finally {
        stmt.free();
      }
    },
    all<T = Record<string, unknown>>(
      sql: string,
      params: Array<string | number | null> = []
    ): T[] {
      const stmt = db.prepare(sql);
      const rows: T[] = [];
      try {
        if (params.length > 0) stmt.bind(params);
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as T);
        }
      } finally {
        stmt.free();
      }
      return rows;
    },
    persistToDisk() {
      persist();
    },
    exportBinary(): Buffer {
      return Buffer.from(db.export());
    },
    close() {
      try {
        persist();
      } catch {}
      db.close();
    },
  };
}

function safeParseJsonArray(raw: string): any[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toSafeNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export class PosSqliteDatabase {
  private readonly adapter: LowLevelAdapter;
  public readonly dbPath: string;

  constructor(adapter: LowLevelAdapter, dbPath: string) {
    this.adapter = adapter;
    this.dbPath = dbPath;
    this.adapter.exec(SCHEMA_SQL);
    this.ensureInitialMeta();
  }

  public get engine(): SqliteEngineType {
    return this.adapter.engine;
  }

  public get walEnabled(): boolean {
    return this.adapter.walEnabled;
  }

  private ensureInitialMeta(): void {
    this.adapter.run(
      "INSERT OR IGNORE INTO db_meta (key, value) VALUES (?, ?)",
      ["schema_version", "1"]
    );
    this.adapter.run(
      "INSERT OR IGNORE INTO db_meta (key, value) VALUES (?, ?)",
      ["revision", "0"]
    );
    this.adapter.persistToDisk();
  }

  private getMetaValue(key: string): string | null {
    const row = this.adapter.get<{ value?: string }>(
      "SELECT value FROM db_meta WHERE key = ?",
      [key]
    );
    return row && typeof row.value === "string" ? row.value : null;
  }

  private setMetaValue(key: string, value: string): void {
    this.adapter.run(
      "INSERT INTO db_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [key, value]
    );
  }

  private bumpRevision(updatedAt: string): number {
    const current = parseInt(this.getMetaValue("revision") || "0", 10);
    const next = (Number.isFinite(current) ? current : 0) + 1;
    this.setMetaValue("revision", String(next));
    this.setMetaValue("last_updated_at", updatedAt);
    return next;
  }

  /**
   * Mantiene sincronizadas las tablas relacionales normalizadas dentro de la misma transacción
   * para consultas SQL directas, reportes rápidos e inspección estándar de `pos.db`.
   */
  private syncRelationalProjection(key: string, serializedValue: string, updatedAt: string): void {
    if (key === "sqlite_inventario_venezuela_categorias_v2") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM categorias");
      for (let i = 0; i < rows.length; i++) {
        const c = rows[i];
        if (!c || typeof c !== "object") continue;
        const id = toSafeNumber(c.id, i + 1);
        this.adapter.run(
          "INSERT OR REPLACE INTO categorias (id, nombre, descripcion, raw_json) VALUES (?, ?, ?, ?)",
          [id, String(c.nombre || "General"), String(c.descripcion || ""), JSON.stringify(c)]
        );
      }
      return;
    }

    if (key === "sqlite_inventario_venezuela_productos_v3") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM productos");
      for (let i = 0; i < rows.length; i++) {
        const p = rows[i];
        if (!p || typeof p !== "object") continue;
        const id = toSafeNumber(p.id, i + 1);
        this.adapter.run(
          `INSERT OR REPLACE INTO productos (
            id, codigo_barras, nombre, categoria_id, stock_actual, stock_minimo,
            precio_costo, precio_venta, alicuota_iva, unidad_medida, venta_por_peso,
            raw_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            String(p.codigo_barras || ""),
            String(p.nombre || "Sin nombre"),
            toSafeNumber(p.categoria_id, 1),
            toSafeNumber(p.stock_actual, 0),
            toSafeNumber(p.stock_minimo, 0),
            toSafeNumber(p.precio_costo, 0),
            toSafeNumber(p.precio_venta, 0),
            toSafeNumber(p.alicuota_iva, 16),
            String(p.unidad_medida || "Pza"),
            p.venta_por_peso ? 1 : 0,
            JSON.stringify(p),
            updatedAt,
          ]
        );
      }
      return;
    }

    if (key === "sqlite_inventario_venezuela_ventas_v3") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM ventas");
      for (let i = 0; i < rows.length; i++) {
        const v = rows[i];
        if (!v || typeof v !== "object") continue;
        const id = toSafeNumber(v.id, i + 1);
        this.adapter.run(
          `INSERT OR REPLACE INTO ventas (
            id, numero_factura, numero_control, fecha_hora, cliente_rif, cliente_nombre,
            metodo_pago, tasa_bcv, total_usd, total_ves, estado, raw_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            String(v.numero_factura || ""),
            String(v.numero_control || ""),
            String(v.fecha_hora || v.fecha || ""),
            String(v.cliente_rif || ""),
            String(v.cliente_nombre || ""),
            String(v.metodo_pago || ""),
            toSafeNumber(v.tasa_bcv ?? v.tasa_bcv_aplicada, 0),
            toSafeNumber(v.total_usd ?? v.total, 0),
            toSafeNumber(v.total_ves, 0),
            String(v.estado || "ACTIVA"),
            JSON.stringify(v),
          ]
        );
      }
      return;
    }

    if (key === "sqlite_inventario_venezuela_kardex_v3") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM kardex_movimientos");
      for (let i = 0; i < rows.length; i++) {
        const m = rows[i];
        if (!m || typeof m !== "object") continue;
        const id = toSafeNumber(m.id, i + 1);
        this.adapter.run(
          `INSERT OR REPLACE INTO kardex_movimientos (
            id, producto_id, producto_nombre, tipo, cantidad, costo_unitario,
            stock_resultante, fecha_hora, referencia_factura, raw_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            toSafeNumber(m.producto_id, 0),
            String(m.producto_nombre || ""),
            String(m.tipo || m.tipo_movimiento || ""),
            toSafeNumber(m.cantidad, 0),
            toSafeNumber(m.costo_unitario, 0),
            toSafeNumber(m.stock_resultante, 0),
            String(m.fecha_hora || m.fecha || ""),
            String(m.referencia_factura || m.documento_ref || ""),
            JSON.stringify(m),
          ]
        );
      }
      return;
    }

    if (key === "sqlite_bodega_fiados_v3") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM fiados");
      for (let i = 0; i < rows.length; i++) {
        const f = rows[i];
        if (!f || typeof f !== "object") continue;
        const id = String(f.id || `fiado-${i + 1}`);
        this.adapter.run(
          "INSERT OR REPLACE INTO fiados (id, nombre, telefono, saldo_deuda_usd, saldo_deuda_ves, raw_json) VALUES (?, ?, ?, ?, ?, ?)",
          [
            id,
            String(f.nombre || ""),
            String(f.telefono || ""),
            toSafeNumber(f.saldo_deuda_usd, 0),
            toSafeNumber(f.saldo_deuda_ves, 0),
            JSON.stringify(f),
          ]
        );
      }
      return;
    }

    if (key === "sqlite_bodega_cierres_caja_v3") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM cierres_caja");
      for (let i = 0; i < rows.length; i++) {
        const c = rows[i];
        if (!c || typeof c !== "object") continue;
        const id = String(c.id || `cierre-${i + 1}`);
        this.adapter.run(
          "INSERT OR REPLACE INTO cierres_caja (id, fecha, cajero, total_general_usd, total_general_ves, estado_cuadre, raw_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [
            id,
            String(c.fecha || ""),
            String(c.cajero || ""),
            toSafeNumber(c.total_general_usd, 0),
            toSafeNumber(c.total_general_ves, 0),
            String(c.estado_cuadre || "CUADRADA"),
            JSON.stringify(c),
          ]
        );
      }
      return;
    }

    if (key === "sqlite_clientes_directorio_v1") {
      const rows = safeParseJsonArray(serializedValue);
      this.adapter.run("DELETE FROM clientes");
      for (let i = 0; i < rows.length; i++) {
        const cl = rows[i];
        if (!cl || typeof cl !== "object") continue;
        const id = String(cl.id || `cli-${i + 1}`);
        this.adapter.run(
          "INSERT OR REPLACE INTO clientes (id, cedula_rif, nombre_completo, telefono, saldo_deuda_usd, raw_json) VALUES (?, ?, ?, ?, ?, ?)",
          [
            id,
            String(cl.cedula_rif || ""),
            String(cl.nombre_completo || ""),
            String(cl.telefono || ""),
            toSafeNumber(cl.saldo_deuda_usd, 0),
            JSON.stringify(cl),
          ]
        );
      }
    }
  }

  public saveKeys(
    keys: Record<string, string>
  ): { revision: number; updatedAt: string; keysSaved: number } {
    const entries = Object.entries(keys).filter(
      ([k, v]) => ALLOWED_POS_KV_KEYS.has(k) && typeof v === "string"
    );

    if (entries.length === 0) {
      const rev = this.getRevision();
      return {
        revision: rev.revision,
        updatedAt: rev.updatedAt || new Date().toISOString(),
        keysSaved: 0,
      };
    }

    const updatedAt = new Date().toISOString();
    this.adapter.exec("BEGIN IMMEDIATE;");
    try {
      for (const [k, v] of entries) {
        this.adapter.run(
          "INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
          [k, v, updatedAt]
        );
        this.syncRelationalProjection(k, v, updatedAt);
      }
      const revision = this.bumpRevision(updatedAt);
      this.adapter.exec("COMMIT;");
      this.adapter.persistToDisk();
      return { revision, updatedAt, keysSaved: entries.length };
    } catch (err) {
      try {
        this.adapter.exec("ROLLBACK;");
      } catch {}
      throw err;
    }
  }

  public getAllKeys(): SqliteSnapshotReadResult {
    const rows = this.adapter.all<{ key: string; value: string }>(
      "SELECT key, value FROM kv_store"
    );
    const keys: Record<string, string> = {};
    for (const row of rows) {
      if (typeof row.key === "string" && typeof row.value === "string") {
        keys[row.key] = row.value;
      }
    }
    const rev = this.getRevision();
    return {
      found: rows.length > 0,
      keys,
      revision: rev.revision,
      updatedAt: rev.updatedAt,
      engine: this.adapter.engine,
    };
  }

  public clearAllData(): { revision: number; updatedAt: string } {
    const updatedAt = new Date().toISOString();
    this.adapter.exec("BEGIN IMMEDIATE;");
    try {
      this.adapter.run("DELETE FROM kv_store");
      this.adapter.run("DELETE FROM productos");
      this.adapter.run("DELETE FROM categorias");
      this.adapter.run("DELETE FROM ventas");
      this.adapter.run("DELETE FROM kardex_movimientos");
      this.adapter.run("DELETE FROM fiados");
      this.adapter.run("DELETE FROM cierres_caja");
      this.adapter.run("DELETE FROM clientes");
      const revision = this.bumpRevision(updatedAt);
      this.adapter.exec("COMMIT;");
      this.adapter.persistToDisk();
      return { revision, updatedAt };
    } catch (err) {
      try {
        this.adapter.exec("ROLLBACK;");
      } catch {}
      throw err;
    }
  }

  public getRevision(): {
    revision: number;
    updatedAt: string | null;
    engine: SqliteEngineType;
  } {
    const rawRev = this.getMetaValue("revision");
    const parsedRev = rawRev ? parseInt(rawRev, 10) : 0;
    return {
      revision: Number.isFinite(parsedRev) ? parsedRev : 0,
      updatedAt: this.getMetaValue("last_updated_at"),
      engine: this.adapter.engine,
    };
  }

  private countTable(tableName: string): number {
    const allowedTables = new Set([
      "productos",
      "categorias",
      "ventas",
      "kardex_movimientos",
      "fiados",
      "cierres_caja",
      "clientes",
      "kv_store",
    ]);
    if (!allowedTables.has(tableName)) return 0;
    const row = this.adapter.get<{ c?: number }>(`SELECT COUNT(*) AS c FROM ${tableName}`);
    return toSafeNumber(row?.c, 0);
  }

  public getStatus(): SqliteStatusInfo {
    const rev = this.getRevision();
    let fileSizeBytes = 0;
    try {
      if (fs.existsSync(this.dbPath)) {
        fileSizeBytes = fs.statSync(this.dbPath).size;
      }
    } catch {}

    return {
      engine: this.adapter.engine,
      walEnabled: this.adapter.walEnabled,
      dbPath: this.dbPath,
      fileSizeBytes,
      revision: rev.revision,
      updatedAt: rev.updatedAt,
      migratedFromJsonAt: this.getMetaValue("migrated_from_json_at"),
      counts: {
        productos: this.countTable("productos"),
        categorias: this.countTable("categorias"),
        ventas: this.countTable("ventas"),
        kardex_movimientos: this.countTable("kardex_movimientos"),
        fiados: this.countTable("fiados"),
        cierres_caja: this.countTable("cierres_caja"),
        clientes: this.countTable("clientes"),
        kv_entries: this.countTable("kv_store"),
      },
    };
  }

  /**
   * Migración automática y segura desde el antiguo respaldo JSON (`db_snapshot.json`)
   * la primera vez que se arranca con SQLite.
   */
  public migrateFromLegacyJsonSnapshotIfNeeded(legacySnapshotPath: string): {
    migrated: boolean;
    keysImported: number;
  } {
    if (!fs.existsSync(legacySnapshotPath)) {
      return { migrated: false, keysImported: 0 };
    }

    // Si SQLite ya tiene datos guardados, no sobrescribir
    if (this.countTable("kv_store") > 0) {
      return { migrated: false, keysImported: 0 };
    }

    try {
      const raw = fs.readFileSync(legacySnapshotPath, "utf-8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.keys !== "object" || parsed.keys === null) {
        return { migrated: false, keysImported: 0 };
      }

      const result = this.saveKeys(parsed.keys as Record<string, string>);
      if (result.keysSaved > 0) {
        this.setMetaValue("migrated_from_json_at", new Date().toISOString());
        this.adapter.persistToDisk();

        // Conservar respaldo del JSON antiguo con sufijo .migrated.bak para seguridad total
        try {
          const backupPath = `${legacySnapshotPath}.migrated.bak`;
          if (!fs.existsSync(backupPath)) {
            fs.renameSync(legacySnapshotPath, backupPath);
          }
        } catch {}

        return { migrated: true, keysImported: result.keysSaved };
      }
      return { migrated: false, keysImported: 0 };
    } catch (err: any) {
      console.warn(
        "[SQLite] No se pudo migrar db_snapshot.json heredado:",
        err?.message || err
      );
      return { migrated: false, keysImported: 0 };
    }
  }

  public exportBinaryBuffer(): Buffer {
    return this.adapter.exportBinary();
  }

  public close(): void {
    this.adapter.close();
  }
}

export async function initSqliteDatabase(options?: {
  dataDir?: string;
  dbFilename?: string;
  forceEngine?: SqliteEngineType;
}): Promise<PosSqliteDatabase> {
  const dataDir = path.resolve(options?.dataDir || path.join(process.cwd(), "datos_locales"));
  const dbFilename = path.basename(options?.dbFilename || "pos.db");
  const dbPath = path.resolve(dataDir, dbFilename);

  if (!dbPath.startsWith(dataDir + path.sep)) {
    throw new Error("Ruta de base de datos fuera de datos_locales");
  }

  fs.mkdirSync(dataDir, { recursive: true });

  let adapter: LowLevelAdapter | null = null;
  if (options?.forceEngine !== "sql.js") {
    adapter = tryCreateNodeSqliteAdapter(dbPath);
  }
  if (!adapter) {
    adapter = await createSqlJsAdapter(dbPath);
  }

  const database = new PosSqliteDatabase(adapter, dbPath);

  // Auto-migración transparente del antiguo db_snapshot.json si existe
  const legacyJsonPath = path.join(dataDir, "db_snapshot.json");
  const migration = database.migrateFromLegacyJsonSnapshotIfNeeded(legacyJsonPath);
  if (migration.migrated) {
    console.log(
      `[SQLite] Migración automática completada: ${migration.keysImported} colecciones importadas desde db_snapshot.json -> ${dbPath}`
    );
  }

  return database;
}
