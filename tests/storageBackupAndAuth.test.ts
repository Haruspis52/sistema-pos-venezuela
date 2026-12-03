import { describe, it, expect } from "vitest";
import {
  authenticateUserByPin,
  verifyAdminPin,
  getStoredUsers,
  saveStoredUsers,
  advanceCorrelativosFiscales,
  getCorrelativosFiscales,
  saveProducts,
  getStoredProducts,
  saveSales,
  getStoredSales,
  saveBcvRate,
  getStoredBcvRate,
  generateFullDatabaseBackup,
  restoreDatabaseFromBackup,
  saveRemoteLicense,
  getStoredAppEdition,
  saveAppEdition,
  DEFAULT_REMOTE_LICENSE,
  resetEntireApplication,
} from "../src/mockDb";
import type { Producto, Venta } from "../src/types";

const sampleProduct = (id: number, nombre: string, stock: number): Producto => ({
  id,
  codigo_barras: `7590000000${id}`,
  nombre,
  categoria_id: 1,
  categoria_nombre: "Víveres",
  precio_costo: 1.5,
  precio_venta: 2.5,
  stock_actual: stock,
  stock_minimo: 5,
  unidad_medida: "Unidad",
  alicuota_iva: 0,
});

const sampleSale = (id: number, totalUsd: number): Venta => ({
  id,
  numero_factura: `0000000${id}`,
  numero_control: `00-0000000${id}`,
  fecha_hora: new Date().toISOString(),
  fecha: new Date().toISOString(),
  cliente_nombre: "CONSUMIDOR FINAL",
  cliente_rif: "V-00000000",
  metodo_pago: "Pago Móvil",
  moneda_pago: "VES",
  tasa_bcv: 50,
  base_exenta_usd: totalUsd,
  base_exenta_ves: totalUsd * 50,
  base_imponible_usd: 0,
  base_imponible_ves: 0,
  iva_usd: 0,
  iva_ves: 0,
  aplica_igtf: false,
  igtf_usd: 0,
  igtf_ves: 0,
  total_usd: totalUsd,
  total_ves: totalUsd * 50,
  total: totalUsd,
  monto_pagado: totalUsd,
  cambio: 0,
  items: [],
  usuario: "admin",
});

describe("Autenticación por PIN, Correlativos, Respaldos y Ediciones", () => {
  describe("Autenticación de usuarios y verificación de Administrador", () => {
    it("autentica usuarios activos por PIN y rechaza PIN incorrecto o usuario inactivo", () => {
      const okAdmin = authenticateUserByPin("1234");
      expect(okAdmin.success).toBe(true);
      expect(okAdmin.user?.rol).toBe("ADMIN");

      const okCajero = authenticateUserByPin("0000");
      expect(okCajero.success).toBe(true);
      expect(okCajero.user?.rol).toBe("CAJERO");

      const badPin = authenticateUserByPin("9999");
      expect(badPin.success).toBe(false);

      // Desactivar cajero1 y verificar que ya no puede acceder
      const users = getStoredUsers().map((u) =>
        u.username === "cajero1" ? { ...u, activo: false } : u
      );
      saveStoredUsers(users);
      expect(authenticateUserByPin("0000").success).toBe(false);
    });

    it("valida PIN de administrador y rechaza PIN de cajero", () => {
      expect(verifyAdminPin("1234")).toBe(true);
      expect(verifyAdminPin("0000")).toBe(false);
      expect(verifyAdminPin("9999")).toBe(false);
    });
  });

  describe("Correlativos Fiscales SENIAT", () => {
    it("avanza secuencialmente factura y número de control sin retroceder", () => {
      const initial = getCorrelativosFiscales();
      const first = advanceCorrelativosFiscales();
      const second = advanceCorrelativosFiscales();

      expect(first.facturaNum).toBe(initial.facturaNum + 1);
      expect(first.controlNum).toBe(initial.controlNum + 1);
      expect(second.facturaNum).toBe(first.facturaNum + 1);
      expect(second.controlNum).toBe(first.controlNum + 1);
    });
  });

  describe("Respaldo y Restauración de Base de Datos (COMPLETA / FUSIONAR / PARCIAL)", () => {
    it("respalda y restaura productos, ventas y tasa BCV en modo REEMPLAZAR", () => {
      saveProducts([sampleProduct(101, "Harina PAN 1kg", 40)]);
      saveSales([sampleSale(501, 12.5)]);
      saveBcvRate(52.35);

      const backup = generateFullDatabaseBackup("COMPLETA");
      expect(backup.data.productos).toHaveLength(1);
      expect(backup.data.ventas).toHaveLength(1);
      expect(backup.data.tasa_bcv).toBe(52.35);

      // Limpiar todo y restaurar desde el respaldo
      resetEntireApplication();
      const result = restoreDatabaseFromBackup(backup, "REEMPLAZAR");

      expect(result.success).toBe(true);
      expect(result.detalles.productos).toBe(1);
      expect(result.detalles.ventas).toBe(1);
      expect(getStoredProducts()[0].nombre).toBe("Harina PAN 1kg");
      expect(getStoredSales()[0].total_usd).toBe(12.5);
      expect(getStoredBcvRate()).toBe(52.35);
    });

    it("fusiona productos y ventas en modo FUSIONAR sin borrar los registros existentes", () => {
      saveProducts([sampleProduct(1, "Arroz Mary 1kg", 20)]);
      saveSales([sampleSale(1, 5)]);

      const incomingBackup = generateFullDatabaseBackup("COMPLETA");
      incomingBackup.data.productos = [sampleProduct(2, "Pasta Primor 1kg", 15)];
      incomingBackup.data.ventas = [sampleSale(2, 9.75)];

      const mergeResult = restoreDatabaseFromBackup(incomingBackup, "FUSIONAR");
      expect(mergeResult.success).toBe(true);

      const prods = getStoredProducts();
      const sales = getStoredSales();
      expect(prods.map((p) => p.id).sort()).toEqual([1, 2]);
      expect(sales.map((s) => s.id).sort()).toEqual([1, 2]);
    });

    it("respeta filtros SOLO_INVENTARIO y rechaza respaldos dañados", () => {
      saveProducts([sampleProduct(10, "Aceite 1L", 12)]);
      saveSales([sampleSale(10, 8)]);

      const invOnly = generateFullDatabaseBackup("SOLO_INVENTARIO");
      expect(invOnly.data.productos).toHaveLength(1);
      expect(invOnly.data.ventas).toHaveLength(0);

      const badRestore = restoreDatabaseFromBackup({} as any, "REEMPLAZAR");
      expect(badRestore.success).toBe(false);
    });
  });

  describe("Restricción de Edición Contratada (Bodega vs Fiscal vs Ambas)", () => {
    it("fuerza la edición autorizada por la licencia y permite alternar solo en 'ambas'", () => {
      saveRemoteLicense({ ...DEFAULT_REMOTE_LICENSE, edicion_contratada: "bodega" });
      saveAppEdition("fiscal");
      expect(getStoredAppEdition().edition).toBe("bodega");

      saveRemoteLicense({ ...DEFAULT_REMOTE_LICENSE, edicion_contratada: "fiscal" });
      saveAppEdition("bodega");
      expect(getStoredAppEdition().edition).toBe("fiscal");

      saveRemoteLicense({ ...DEFAULT_REMOTE_LICENSE, edicion_contratada: "ambas" });
      saveAppEdition("fiscal");
      expect(getStoredAppEdition().edition).toBe("fiscal");
      saveAppEdition("bodega");
      expect(getStoredAppEdition().edition).toBe("bodega");
    });
  });
});
