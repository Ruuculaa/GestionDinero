import { crearStore } from "./store.js";

const config = window.APP_CONFIG || {};
const store = crearStore(config);

const CATEGORIAS = {
  gasto: ["Comida", "Supermercado", "Transporte", "Vivienda", "Servicios", "Salud", "Ocio", "Ropa", "Educación", "Suscripciones", "Regalos", "Otros"],
  ingreso: ["Sueldo", "Freelance", "Ventas", "Inversiones", "Regalos", "Otros"],
};

const fmt = new Intl.NumberFormat(config.LOCALE || "es-ES", {
  style: "currency",
  currency: config.CURRENCY || "EUR",
});
const fmtFecha = new Intl.DateTimeFormat(config.LOCALE || "es-ES", { day: "2-digit", month: "short" });

const $ = (sel) => document.querySelector(sel);

const state = {
  items: [],
  mes: hoyISO().slice(0, 7),
  filtroTipo: "",
  filtroTexto: "",
  editando: null,
};

// ---------- Utilidades ----------
function hoyISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function moverMes(delta) {
  const [y, m] = state.mes.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  render();
}

function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2500);
}

function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nombre });
  a.click();
  URL.revokeObjectURL(url);
}

function ordenar(items) {
  return items.sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado_en || "").localeCompare(a.creado_en || ""));
}

// ---------- Render ----------
function render() {
  $("#mes").value = state.mes;
  const delMes = state.items.filter((m) => m.fecha.startsWith(state.mes));

  // Resumen
  const ingresos = delMes.filter((m) => m.tipo === "ingreso").reduce((s, m) => s + m.importe, 0);
  const gastos = delMes.filter((m) => m.tipo === "gasto").reduce((s, m) => s + m.importe, 0);
  const balance = ingresos - gastos;
  $("#tot-ingresos").textContent = fmt.format(ingresos);
  $("#tot-gastos").textContent = fmt.format(gastos);
  const bal = $("#tot-balance");
  bal.textContent = fmt.format(balance);
  bal.className = balance < 0 ? "neg" : "pos";

  // Gastos por categoría
  const porCat = {};
  for (const m of delMes) if (m.tipo === "gasto") porCat[m.categoria] = (porCat[m.categoria] || 0) + m.importe;
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  $("#categorias").innerHTML = cats.length
    ? cats
        .map(([cat, total]) => {
          const pct = gastos ? (total / gastos) * 100 : 0;
          return `<div class="cat-row">
            <div class="cat-top"><span>${escapeHTML(cat)}</span><span>${fmt.format(total)} · ${pct.toFixed(0)}%</span></div>
            <div class="bar"><div style="width:${pct}%"></div></div>
          </div>`;
        })
        .join("")
    : `<p class="vacio">Sin gastos este mes</p>`;

  // Lista
  const texto = state.filtroTexto.toLowerCase();
  const visibles = delMes.filter(
    (m) =>
      (!state.filtroTipo || m.tipo === state.filtroTipo) &&
      (!texto || `${m.categoria} ${m.descripcion || ""}`.toLowerCase().includes(texto))
  );
  $("#lista").innerHTML = visibles.length
    ? visibles
        .map(
          (m) => `<li>
            <div class="mov-info">
              <div class="mov-cat">${escapeHTML(m.categoria)}</div>
              <div class="mov-desc">${fmtFecha.format(new Date(m.fecha + "T00:00"))}${m.descripcion ? " · " + escapeHTML(m.descripcion) : ""}</div>
            </div>
            <div class="mov-importe ${m.tipo === "gasto" ? "neg" : "pos"}">${m.tipo === "gasto" ? "−" : "+"}${fmt.format(m.importe)}</div>
            <div class="mov-acc">
              <button data-edit="${m.id}" title="Editar" aria-label="Editar">✏️</button>
              <button data-del="${m.id}" title="Eliminar" aria-label="Eliminar">🗑️</button>
            </div>
          </li>`
        )
        .join("")
    : `<li class="vacio">No hay movimientos</li>`;

  actualizarCategorias();
}

function tipoSeleccionado() {
  return $("#form-mov").tipo.value;
}

function actualizarCategorias() {
  const tipo = tipoSeleccionado();
  const usadas = state.items.filter((m) => m.tipo === tipo).map((m) => m.categoria);
  const todas = [...new Set([...CATEGORIAS[tipo], ...usadas])];
  $("#lista-categorias").innerHTML = todas.map((c) => `<option value="${escapeHTML(c)}">`).join("");
}

// ---------- Formulario ----------
function resetForm() {
  const f = $("#form-mov");
  f.reset();
  f.fecha.value = state.mes === hoyISO().slice(0, 7) ? hoyISO() : `${state.mes}-01`;
  state.editando = null;
  $("#form-titulo").textContent = "Nuevo movimiento";
  $("#btn-guardar").textContent = "Añadir";
  $("#btn-cancelar").hidden = true;
  actualizarCategorias();
}

function editar(id) {
  const m = state.items.find((x) => x.id === id);
  if (!m) return;
  const f = $("#form-mov");
  f.tipo.value = m.tipo;
  f.importe.value = m.importe;
  f.categoria.value = m.categoria;
  f.fecha.value = m.fecha;
  f.descripcion.value = m.descripcion || "";
  state.editando = id;
  $("#form-titulo").textContent = "Editar movimiento";
  $("#btn-guardar").textContent = "Guardar";
  $("#btn-cancelar").hidden = false;
  actualizarCategorias();
  f.scrollIntoView({ behavior: "smooth", block: "center" });
  f.importe.focus();
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const mov = {
    tipo: f.tipo.value,
    importe: Math.round(parseFloat(f.importe.value) * 100) / 100,
    categoria: f.categoria.value.trim(),
    fecha: f.fecha.value,
    descripcion: f.descripcion.value.trim() || null,
  };
  if (!(mov.importe > 0) || !mov.categoria || !mov.fecha) return;
  const btn = $("#btn-guardar");
  btn.disabled = true;
  try {
    if (state.editando) {
      const act = await store.update(state.editando, mov);
      state.items = state.items.map((x) => (x.id === act.id ? act : x));
      toast("Movimiento actualizado");
    } else {
      state.items.push(await store.add(mov));
      toast("Movimiento añadido");
    }
    ordenar(state.items);
    state.mes = mov.fecha.slice(0, 7);
    resetForm();
    render();
  } catch (err) {
    toast("Error: " + err.message);
  } finally {
    btn.disabled = false;
  }
}

async function eliminar(id) {
  const m = state.items.find((x) => x.id === id);
  if (!m || !confirm(`¿Eliminar "${m.categoria}" de ${fmt.format(m.importe)}?`)) return;
  try {
    await store.remove(id);
    state.items = state.items.filter((x) => x.id !== id);
    if (state.editando === id) resetForm();
    render();
    toast("Movimiento eliminado");
  } catch (err) {
    toast("Error: " + err.message);
  }
}

// ---------- Exportar / importar ----------
function exportarCSV() {
  const filas = [["fecha", "tipo", "categoria", "descripcion", "importe"]];
  for (const m of [...state.items].reverse()) filas.push([m.fecha, m.tipo, m.categoria, m.descripcion || "", m.importe]);
  const csv = filas.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
  descargar(`movimientos-${hoyISO()}.csv`, "﻿" + csv, "text/csv;charset=utf-8");
}

function exportarJSON() {
  descargar(`copia-gestiondinero-${hoyISO()}.json`, JSON.stringify(state.items, null, 2), "application/json");
}

async function importarJSON(file) {
  try {
    const datos = JSON.parse(await file.text());
    if (!Array.isArray(datos)) throw new Error("Formato no válido");
    const validos = datos
      .filter((m) => ["gasto", "ingreso"].includes(m.tipo) && Number(m.importe) > 0 && m.categoria && /^\d{4}-\d{2}-\d{2}$/.test(m.fecha))
      .map((m) => ({ ...m, importe: Number(m.importe) }));
    if (!validos.length) throw new Error("No hay movimientos válidos");
    if (!confirm(`¿Importar ${validos.length} movimientos? Se añadirán a los existentes.`)) return;
    await store.bulkAdd(validos);
    await cargar();
    toast(`${validos.length} movimientos importados`);
  } catch (err) {
    toast("Error al importar: " + err.message);
  }
}

// ---------- Arranque ----------
async function cargar() {
  state.items = ordenar(await store.list());
  render();
}

function mostrarApp() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#btn-logout").hidden = store.mode !== "supabase";
  resetForm();
  return cargar();
}

function enlazarEventos() {
  $("#form-mov").addEventListener("submit", onSubmit);
  $("#btn-cancelar").addEventListener("click", resetForm);
  $("#form-mov").addEventListener("change", (e) => e.target.name === "tipo" && actualizarCategorias());
  $("#mes-prev").addEventListener("click", () => moverMes(-1));
  $("#mes-next").addEventListener("click", () => moverMes(1));
  $("#mes").addEventListener("change", (e) => {
    if (e.target.value) {
      state.mes = e.target.value;
      render();
    }
  });
  $("#filtro-tipo").addEventListener("change", (e) => {
    state.filtroTipo = e.target.value;
    render();
  });
  $("#filtro-texto").addEventListener("input", (e) => {
    state.filtroTexto = e.target.value;
    render();
  });
  $("#lista").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.edit) editar(b.dataset.edit);
    if (b.dataset.del) eliminar(b.dataset.del);
  });
  $("#btn-csv").addEventListener("click", exportarCSV);
  $("#btn-backup").addEventListener("click", exportarJSON);
  $("#input-import").addEventListener("change", (e) => {
    if (e.target.files[0]) importarJSON(e.target.files[0]);
    e.target.value = "";
  });
  $("#form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    $("#login-error").textContent = "";
    try {
      await store.login(f.email.value, f.password.value);
      f.reset();
      await mostrarApp();
    } catch (err) {
      $("#login-error").textContent = "No se pudo iniciar sesión: " + err.message;
    }
  });
  $("#btn-logout").addEventListener("click", async () => {
    await store.logout();
    state.items = [];
    $("#app").hidden = true;
    $("#btn-logout").hidden = true;
    $("#login").hidden = false;
  });
}

async function iniciar() {
  enlazarEventos();
  $("#modo").textContent = store.mode === "supabase" ? "☁️ Nube (Supabase)" : "💾 Local";
  try {
    const { needsLogin } = await store.init();
    if (needsLogin) $("#login").hidden = false;
    else await mostrarApp();
  } catch (err) {
    document.body.insertAdjacentHTML("beforeend", `<p class="error card login">Error al iniciar: ${escapeHTML(err.message)}</p>`);
  }
}

iniciar();
