const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const codigoTiempo = fs.readFileSync(path.join(__dirname, "..", "js", "reuniones-tiempo.js"), "utf8");
const codigo = fs.readFileSync(path.join(__dirname, "..", "js", "reuniones.js"), "utf8")
  .split("\nlet todos = [];")[0];

function helpers() {
  const ctx = vm.createContext({
    URL,
    norm: s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(),
    esc: s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    safeUrl: u => /^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim().replace(/&/g, "&amp;").replace(/"/g, "&quot;") : "",
    ICO: { link: "", pin: "" }
  });
  ctx.window = ctx;
  vm.runInContext(codigoTiempo, ctx);
  vm.runInContext(codigo, ctx);
  return ctx;
}

test("la tarjeta muestra un control y no carga el video hasta que se solicita", () => {
  const ctx = helpers();
  const columnas = Array.from({ length: 14 }, (_, i) => `columna ${i + 1}`);
  columnas.push("video para llegar");
  const fila = Object.fromEntries(columnas.map((col, i) => [col, i === 14 ? "https://drive.google.com/file/d/abc123/view" : ""]));
  const video = ctx.videoEnlace(fila);
  const html = ctx.cardGrupo({
    nombre: "Grupo de prueba", sector: "Centro", direccion: "", barrio: "", localidad: "",
    virtual: false, maps: "", horarios: [], video
  });

  assert.match(html, /Video para llegar/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /<iframe|<video/);
});

test("al tocar el control carga el reproductor y al tocarlo de nuevo lo cierra", () => {
  const ctx = helpers();
  let abierto = "false";
  const player = { hidden: true, innerHTML: "" };
  const button = {
    dataset: { videoUrl: "https://drive.google.com/file/d/abc123/view", videoTitle: "Grupo de prueba" },
    parentElement: { querySelector: () => player },
    getAttribute: () => abierto,
    setAttribute: (_name, value) => { abierto = value; }
  };
  ctx.toggleVideo(button);

  assert.equal(player.hidden, false);
  assert.match(player.innerHTML, /https:\/\/drive\.google\.com\/file\/d\/abc123\/preview/);
  assert.match(player.innerHTML, /Abrir video/);

  ctx.toggleVideo(button);
  assert.equal(player.hidden, true);
  assert.equal(player.innerHTML, "");
});

test("los enlaces directos usan controles de reproducción al abrir el video", () => {
  const ctx = helpers();
  const html = ctx.videoContenido("https://ejemplo.org/recorrido.mp4?token=abc", "Grupo de prueba");

  assert.match(html, /<video controls playsinline/);
  assert.match(html, /recorrido\.mp4\?token=abc/);
});

test("solo conserva filas con STATUS ACTIVO en la columna P", () => {
  const ctx = helpers();
  const fila = (nombre, status) => ({
    id: "grupo-1",
    nombre,
    sector: "",
    direccion: "",
    barrio: "",
    localidad: "",
    virtual: "",
    "link maps": "",
    dia: "",
    "hora inicio": "",
    "hora fin": "",
    tipo: "",
    "intereses comunes": "",
    formato: "",
    instrucciones: "",
    status
  });

  const rows = [
    fila("Grupo mixto", "ACTIVO"),
    fila("Grupo mixto", "INACTIVO"),
    fila("Grupo inactivo", "INACTIVO")
  ];

  assert.deepEqual(
    Array.from(ctx.filasActivas(rows), r => r.nombre),
    ["Grupo mixto"]
  );
});
