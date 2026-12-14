const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const codigo = fs.readFileSync(path.join(__dirname, "..", "js", "main.js"), "utf8");

function entorno() {
  const almacen = new Map();
  const solicitudes = [];
  const respuesta = {
    status: "ok",
    table: {
      cols: [{ label: "NOMBRE" }],
      rows: [{ c: [{ v: "Grupo actualizado" }] }]
    }
  };
  const ctx = vm.createContext({
    CONFIG: { SHEET_ID: "sheet-id", TAB_REUNIONES: "GRUPOS", TAB_EVENTOS: "Eventos", API_URL: "" },
    localStorage: {
      getItem: clave => almacen.get(clave) || null,
      setItem: (clave, valor) => almacen.set(clave, valor),
      removeItem: clave => almacen.delete(clave)
    },
    document: { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; } },
    window: { addEventListener() {} },
    setTimeout() {},
    console: { warn() {} },
    fetch: async (url, opciones) => {
      solicitudes.push({ url, opciones });
      return { ok: true, text: async () => JSON.stringify(respuesta) };
    }
  });
  vm.runInContext(`${codigo}\nglobalThis.testFetchSheet = fetchSheet;`, ctx);
  return { ctx, almacen, solicitudes };
}

test("GRUPOS siempre consulta la hoja sin caché ni persistir filas", async () => {
  const { ctx, almacen, solicitudes } = entorno();
  const key = "na_sheet_sheet-id_GRUPOS";
  almacen.set(key, JSON.stringify({ t: Date.now(), datos: [{ nombre: "Grupo anterior" }] }));

  const rows = await ctx.testFetchSheet("GRUPOS", true);
  await ctx.testFetchSheet("GRUPOS", true);

  assert.equal(Array.from(rows, row => row.nombre)[0], "Grupo actualizado");
  assert.equal(solicitudes.length, 2);
  assert.ok(solicitudes.every(solicitud => solicitud.opciones.cache === "no-store"));
  assert.equal(almacen.has(key), false);
});

test("las otras hojas conservan la caché local", async () => {
  const { ctx, almacen, solicitudes } = entorno();
  const key = "na_sheet_sheet-id_Eventos";

  await ctx.testFetchSheet("Eventos", true);
  await ctx.testFetchSheet("Eventos", true);

  assert.equal(solicitudes.length, 1);
  assert.equal(almacen.has(key), true);
});
