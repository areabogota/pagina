const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const codigo = fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8");
const columnas = ["Fecha inicio", "Fecha fin", "Hora inicio", "Hora fin", "Nombre", "Mensaje", "Flyer", "Direccion", "Contacto", "Grupo", "Estado", "Calendario id", "Id", "Tipo"];

function entorno(eventos = []) {
  const filas = [columnas.slice(), ...eventos.map(e => columnas.map(c => e[c.toLowerCase()] || ""))];
  const hoja = {
    getLastColumn: () => filas[0].length,
    getLastRow: () => filas.length,
    getDataRange: () => ({ getDisplayValues: () => filas.map(f => f.slice()) }),
    getRange(fila, columna, alto, ancho) {
      
      return {
        getDisplayValues: () => filas.slice(fila - 1, fila - 1 + alto).map(f => f.slice(columna - 1, columna - 1 + ancho)),
        setNumberFormat() { return this; },
        setValue(valor) {
          while (filas.length < fila) filas.push(Array(columnas.length).fill(""));
          filas[fila - 1][columna - 1] = valor;
          return this;
        }
      };
    }
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => hoja }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => "2026-01-01", getUuid: () => "id-nuevo" }
  });
  vm.runInContext(codigo, ctx);
  ctx.verificar_ = () => ({ ok: true });
  ctx.verificarAdmin_ = () => ({ ok: true });
  ctx.guardarFlyer_ = () => "flyer";
  ctx.sincronizarCalendario_ = () => ({ id: "calendario" });
  return { ctx, filas };
}

function evento(tipo, inicio = "10/02/2099", fin = inicio, estado = "Activo") {
  return { "fecha inicio": inicio, "fecha fin": fin, nombre: "Existente", grupo: "Grupo A", estado, tipo };
}

function solicitud(tipo, inicio = "2099-02-10", fin = inicio) {
  return {
    grupo: "Grupo B", modo: "crear",
    datos: { tipo, "fecha inicio": inicio, "fecha fin": fin, "hora inicio": "10:00", "hora fin": "12:00", nombre: "Nuevo", mensaje: "Mensaje", direccion: "Dirección", contacto: "1234567", flyer: "imagen" }
  };
}

test("los tipos especiales pueden coincidir con un grupo y se guardan en Tipo", () => {
  for (const tipo of ["Buscador de servidores", "Otros"]) {
    const { ctx, filas } = entorno([evento("Evento de grupo")]);
    assert.equal(ctx.evento_(solicitud(tipo)).ok, true);
    assert.equal(filas[2][13], tipo);
  }
});

test("los grupos solo chocan con otros grupos, incluidos los antiguos sin tipo", () => {
  for (const tipo of ["Buscador de servidores", "Otros"]) {
    const { ctx } = entorno([evento(tipo)]);
    assert.equal(ctx.evento_(solicitud("Evento de grupo")).ok, true);
  }
  for (const tipo of ["Evento de grupo", ""]) {
    const { ctx } = entorno([evento(tipo, "09/02/2099", "11/02/2099", "Pendiente")]);
    assert.equal(ctx.evento_(solicitud("Evento de grupo")).cruce.nombre, "Existente");
  }
  const { ctx } = entorno([evento("Evento de grupo", "10/02/2099", "10/02/2099", "Archivado")]);
  assert.equal(ctx.evento_(solicitud("Evento de grupo")).ok, true);
});

test("al editar se conserva el tipo aprobado y se vuelve a comprobar el cruce", () => {
  const { ctx, filas } = entorno([
    evento("Evento de grupo"),
    { ...evento("Evento de grupo", "12/02/2099"), grupo: "Grupo B" },
    { ...evento("Otros", "12/02/2099"), grupo: "Grupo C" }
  ]);
  const datos = solicitud("Otros").datos;
  assert.equal(ctx.evento_({ grupo: "Grupo B", modo: "editar", fila: 3, datos }).cruce.nombre, "Existente");
  assert.equal(ctx.evento_({ grupo: "Grupo C", modo: "editar", fila: 4, datos }).ok, true);
  assert.equal(filas[3][13], "Otros");
});

test("aprobar exige tipo, verifica cruces de grupo y permite cambiar a un tipo especial", () => {
  const { ctx, filas } = entorno([evento("Evento de grupo"), { ...evento("Otros", "10/02/2099", "10/02/2099", "Pendiente"), nombre: "Pendiente" }]);
  assert.equal(ctx.admin_({ modo: "aprobar", fila: 3 }).ok, false);
  assert.equal(ctx.admin_({ modo: "aprobar", fila: 3, tipo: "Evento de grupo" }).ok, false);
  assert.equal(filas[2][10], "Pendiente");
  assert.equal(ctx.admin_({ modo: "aprobar", fila: 3, tipo: "Buscador de servidores" }).ok, true);
  assert.equal(filas[2][10], "Activo");
  assert.equal(filas[2][13], "Buscador de servidores");
});

test("al aprobar un grupo se ignoran los eventos especiales y se guarda el tipo elegido", () => {
  const { ctx, filas } = entorno([evento("Otros"), { ...evento("Buscador de servidores", "10/02/2099", "10/02/2099", "Pendiente"), nombre: "Pendiente" }]);
  assert.equal(ctx.admin_({ modo: "aprobar", fila: 3, tipo: "Evento de grupo" }).ok, true);
  assert.equal(filas[2][10], "Activo");
  assert.equal(filas[2][13], "Evento de grupo");
  assert.equal(ctx.evento_(solicitud("Evento de grupo")).cruce.nombre, "Pendiente");
});

test("el servidor anuncia compatibilidad con los tipos en ambos listados", () => {
  const { ctx } = entorno();
  assert.equal(ctx.admin_({ modo: "listar" }).tiposEvento.length, 3);
  assert.equal(ctx.evento_({ grupo: "Grupo B", modo: "listar" }).tiposEvento.length, 3);
  assert.equal(ctx.evento_(solicitud("tipo inválido")).ok, false);
});

test("no se crean ni aprueban eventos sin la columna Tipo", () => {
  const { ctx, filas } = entorno([evento("Otros", "10/02/2099", "10/02/2099", "Pendiente")]);
  filas.forEach(f => f.pop());
  assert.match(ctx.evento_(solicitud("Otros")).error, /Tipo/);
  assert.match(ctx.admin_({ modo: "aprobar", fila: 2, tipo: "Otros" }).error, /Tipo/);
  assert.equal(filas[1][10], "Pendiente");
});

test("el carrusel incluye todos los tipos activos con fechas coincidentes", async () => {
  const codigoEventos = fs.readFileSync(path.join(__dirname, "..", "js", "eventos.js"), "utf8");
  const slides = Array.from({ length: 3 }, () => ({ classList: { toggle() {} } }));
  const detalle = {};
  const frame = { addEventListener() {} };
  const box = {
    innerHTML: "",
    querySelectorAll: selector => selector === ".car-slide" ? slides : [],
    querySelector: selector => selector === ".ev-detalle" ? detalle : selector === ".car-frame" ? frame : null
  };
  const ctx = vm.createContext({
    window: {}, CONFIG: { TAB_EVENTOS: "Eventos" },
    document: { getElementById: id => id === "lista" ? box : null, documentElement: { style: { setProperty() {} } } },
    fetchSheet: async () => ["Evento de grupo", "Buscador de servidores", "Otros"].map((tipo, i) => ({ nombre: `Evento ${i}`, tipo, estado: "Activo", "fecha inicio": "10/02/2099", "fecha fin": "10/02/2099" })),
    esc: s => String(s || ""), safeUrl: s => s, ICO: {}, setInterval: () => 1, clearInterval() {}
  });
  vm.runInContext(codigoEventos, ctx);
  await ctx.window.cargarEventos();
  for (let i = 0; i < 3; i++) assert.match(box.innerHTML, new RegExp(`Evento ${i}`));
});
