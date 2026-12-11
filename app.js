import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig } from './config.js';

const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ---------- Dinero (se guarda en céntimos) y fechas ----------
const euros = c => (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const aTexto = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',');
function aCentimos(texto) {
  let t = texto.replace(/[\s€]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Math.round(Number(t) * 100) : null;
}
const dos = n => String(n).padStart(2, '0');
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`; };
const numMes = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const deNumMes = n => `${Math.floor(n / 12)}-${dos(n % 12 + 1)}`;
const nombreMes = m => new Date(`${m}-15T12:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
const nombreDia = f => new Date(`${f}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

// ---------- Estado ----------
const FRECUENCIAS = { 1: 'Cada mes', 2: 'Cada 2 meses', 3: 'Cada 3 meses', 6: 'Cada 6 meses', 12: 'Cada año' };
const EMOJIS = {
  'Supermercado': '🛒', 'Gasolina': '⛽', 'Ocio': '🎉', 'Bares y restaurantes': '🍻', 'Ropa': '👕', 'Salud': '💊',
  'Casa': '🏠', 'Coche': '🚗', 'Viajes': '✈️', 'Regalos': '🎁', 'Impuestos (IVA, IRPF)': '🧾', 'Otros': '📦'
};
const ajustesIniciales = () => ({
  saldoInicial: 0,
  inicio: hoy().slice(0, 7),
  categorias: ['Supermercado', 'Gasolina', 'Ocio', 'Bares y restaurantes', 'Ropa', 'Salud', 'Casa', 'Coche', 'Viajes', 'Regalos', 'Impuestos (IVA, IRPF)', 'Otros']
    .map(nombre => ({ nombre, tope: null }))
});
let mes = hoy().slice(0, 7), vista = 'resumen', apuntes = [], ajustes = ajustesIniciales(), cargado = false, hayAjustes = false;
let auth, bd, usuario, parar = [], busqueda = '', plantillas = [];
const emojiDe = nombre => ajustes.categorias.find(c => c.nombre === nombre)?.emoji || EMOJIS[nombre] || '🏷️';
function primerEmoji(t) {
  t = t.trim();
  try { return [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(t)][0]?.segment; }
  catch { return [...t][0]; }
}
const normal = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- Cálculos ----------
// Tu mes empieza el día que elijas (por ejemplo, el 25). El mes de diciembre va del 25 de noviembre al 24 de diciembre.
const diaInicio = () => Math.min(28, Math.max(1, Number(ajustes.diaInicio) || 1));
const periodoDe = f => deNumMes(numMes(f.slice(0, 7)) + (diaInicio() > 1 && Number(f.slice(8, 10)) >= diaInicio() ? 1 : 0));
const inicioPeriodo = m => `${deNumMes(numMes(m) - (diaInicio() > 1 ? 1 : 0))}-${dos(diaInicio())}`;
const diaCorto = f => new Date(`${f}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const finPeriodo = m => diaInicio() > 1
  ? `${m}-${dos(diaInicio() - 1)}`
  : `${m}-${dos(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate())}`;
const rango = m => `Del ${diaCorto(inicioPeriodo(m))} al ${diaCorto(finPeriodo(m))}`;
function tocaFijo(f, m) {
  const d = numMes(m) - numMes(periodoDe(f.desde));
  return d >= 0 && d % f.cada === 0 && (!f.hasta || m <= periodoDe(f.hasta));
}
// Siguiente fecha en que toca pagar un gasto fijo (o null si ya terminó)
function proximoPago(f) {
  const dia = Number(f.desde.slice(8, 10)), h = hoy();
  const fecha = n => {
    const m = deNumMes(n), ultimo = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
    return `${m}-${dos(Math.min(dia, ultimo))}`;
  };
  let n = numMes(f.desde);
  while (fecha(n) < h) n += f.cada;
  const r = fecha(n);
  return f.hasta && r > f.hasta ? null : r;
}
const diasHasta = f => Math.round((new Date(`${f}T12:00`) - new Date(`${hoy()}T12:00`)) / 864e5);
const cuando = d => d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : `En ${d} días`;
function cuentas(m) {
  const suma = l => l.reduce((t, a) => t + a.importe, 0);
  const delMes = apuntes.filter(a => a.tipo !== 'fijo' && periodoDe(a.fecha) === m);
  const gastos = delMes.filter(a => a.tipo === 'gasto');
  const cobrado = suma(delMes.filter(a => a.tipo === 'ingreso'));
  const fijos = suma(apuntes.filter(a => a.tipo === 'fijo' && tocaFijo(a, m)));
  const dia = suma(gastos);
  return { delMes, gastos, cobrado, fijos, dia, queda: cobrado - fijos - dia };
}
function saldo(m) {
  let total = ajustes.saldoInicial;
  for (let n = numMes(ajustes.inicio); n <= numMes(m); n++) total += cuentas(deNumMes(n)).queda;
  return total;
}

// ---------- Pantallas ----------
function verResumen() {
  const c = cuentas(mes), base = Math.max(c.cobrado, c.fijos + c.dia);
  const ancho = n => base ? n / base * 100 : 0;
  const porCat = new Map(ajustes.categorias.map(k => [k.nombre, { tope: k.tope, total: 0 }]));
  for (const g of c.gastos) {
    if (!porCat.has(g.categoria)) porCat.set(g.categoria, { tope: null, total: 0 });
    porCat.get(g.categoria).total += g.importe;
  }
  const cats = [...porCat].filter(([, k]) => k.total || k.tope).sort((a, b) => b[1].total - a[1].total);
  const mayor = Math.max(1, ...cats.map(([, k]) => k.total));
  return `
  <section class="queda">
    <p>${c.queda >= 0 ? 'Te queda este mes' : c.cobrado ? 'Has gastado de más' : 'Aún no has cobrado este mes'}</p>
    <p class="grande num">${euros(c.queda)}</p>
    <div class="barra ${base ? '' : 'vacia'}"><i style="width:${ancho(c.fijos)}%"></i><i style="width:${ancho(c.dia)}%"></i></div>
    <div class="leyenda">
      <span style="--c:#5cc2a5">Cobrado<b class="num">${euros(c.cobrado)}</b></span>
      <span style="--c:#f0a35e">Fijos<b class="num">${euros(c.fijos)}</b></span>
      <span style="--c:#74b4da">Día a día<b class="num">${euros(c.dia)}</b></span>
    </div>
  </section>
  ${verAhorro(c)}
  ${verProximos()}
  <h2>En qué se va el día a día</h2>
  <div class="carta">${cats.map(([nombre, k]) => {
    const pasado = k.tope && k.total > k.tope;
    return `<div class="fila cat"><div><span>${esc(emojiDe(nombre))} ${esc(nombre)}</span><b class="num">${euros(k.total)}</b></div>
      <div class="medidor"><i class="${pasado ? 'pasado' : ''}" style="width:${Math.min(100, k.total / (k.tope || mayor) * 100)}%"></i></div>
      ${k.tope ? `<small class="${pasado ? 'mal' : ''}">${pasado ? `Te has pasado ${euros(k.total - k.tope)}` : `Quedan ${euros(k.tope - k.total)} de ${euros(k.tope)}`}</small>` : ''}</div>`;
  }).join('') || '<p class="vacio">Aún no hay gastos este mes. Pulsa + para apuntar el primero.</p>'}</div>
  ${mes >= ajustes.inicio ? `<h2>En tu cuenta</h2>
  <div class="carta"><div class="fila"><span>Saldo a fin de mes<small>Contando todo lo apuntado y los gastos fijos</small></span><b class="num">${euros(saldo(mes))}</b></div></div>` : ''}`;
}

// Lo que puedes gastar en el día a día para apartar tu ahorro: cobrado − fijos − ahorro
function verAhorro(c) {
  const meta = ajustes.ahorro || 0;
  if (!meta) return `<h2>Ahorro</h2><div class="carta"><button class="fila" data-ir="ajustes"><span>Ponte una meta de ahorro<small>Te diré cuánto puedes gastar cada mes para conseguirla</small></span><b>›</b></button></div>`;
  const titulo = `<h2>Para ahorrar ${euros(meta)}</h2>`;
  if (!c.cobrado) return `${titulo}<div class="carta"><p class="vacio">Cuando apuntes lo que cobras este mes, te diré cuánto puedes gastar.</p></div>`;
  const puedes = c.cobrado - c.fijos - meta;
  if (puedes <= 0) {
    const maximo = c.cobrado - c.fijos;
    return `${titulo}<div class="carta ahorro"><p class="ahorro-dia mal" style="margin:0">Con lo que has cobrado y tus gastos fijos, este mes no llegas. ${maximo > 0 ? `Como mucho podrías ahorrar ${euros(maximo)}, sin gastar nada más.` : 'Los fijos ya se comen todo lo cobrado.'}</p></div>`;
  }
  const quedan = puedes - c.dia, pasado = quedan < 0;
  const actual = periodoDe(hoy()) === mes;
  const dias = actual ? Math.round((new Date(`${finPeriodo(mes)}T12:00`) - new Date(`${hoy()}T12:00`)) / 864e5) + 1 : 0;
  const ahorraras = meta + quedan;
  return `${titulo}<div class="carta ahorro">
    <div class="ahorro-cabeza"><span>Puedes gastar este mes</span><b class="num">${euros(puedes)}</b></div>
    <div class="medidor"><i class="${pasado ? 'pasado' : ''}" style="width:${Math.min(100, c.dia / puedes * 100)}%"></i></div>
    <div class="ahorro-datos"><span>Llevas <b class="num">${euros(c.dia)}</b></span>
      <span class="${pasado ? 'mal' : ''}">${pasado ? `Te has pasado <b class="num">${euros(-quedan)}</b>` : `Te quedan <b class="num">${euros(quedan)}</b>`}</span></div>
    ${!pasado && dias > 0 ? `<p class="ahorro-dia">Unos <b class="num">${euros(Math.floor(quedan / dias))}</b> al día ${dias === 1 ? 'hoy, que es el último día' : `durante los ${dias} días que quedan`}.</p>` : ''}
    ${pasado ? `<p class="ahorro-dia">${ahorraras > 0 ? `Si no gastas más, este mes ahorrarás ${euros(ahorraras)} en vez de ${euros(meta)}.` : 'Si sigues así, este mes no ahorrarás nada.'}</p>` : ''}
  </div>`;
}

// Recordatorio: pagos fijos que llegan pronto (los no mensuales, 45 días antes; los mensuales, 3 días antes)
function verProximos() {
  if (periodoDe(hoy()) !== mes) return '';
  const lista = apuntes.filter(a => a.tipo === 'fijo')
    .map(f => ({ f, fecha: proximoPago(f) }))
    .filter(p => p.fecha)
    .map(p => ({ ...p, dias: diasHasta(p.fecha) }))
    .filter(p => p.dias <= (p.f.cada > 1 ? 45 : 3))
    .sort((a, b) => a.dias - b.dias);
  if (!lista.length) return '';
  return `<h2>Próximos pagos</h2><div class="carta">${lista.map(({ f, fecha, dias }) =>
    `<button class="fila" data-editar="${f.id}"><span class="con-icono"><i class="burbuja">🔔</i><span>${esc(f.concepto)}<small>${nombreDia(fecha)} · ${FRECUENCIAS[f.cada].toLowerCase()}</small></span></span>
    <span class="derecha"><b class="num">${euros(f.importe)}</b><small class="${dias <= 7 ? 'mal' : 'pronto'}">${cuando(dias)}</small></span></button>`).join('')}</div>`;
}

const ordenar = l => l.sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));
function listaPorDia(lista, conAnio) {
  let html = '', dia = '';
  for (const a of lista) {
    if (a.fecha !== dia) {
      const titulo = new Date(`${a.fecha}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', ...(conAnio ? { year: 'numeric' } : {}) });
      html += `${dia ? '</div>' : ''}<h2>${titulo}</h2><div class="carta">`; dia = a.fecha;
    }
    const ing = a.tipo === 'ingreso', cat = ing ? 'Cobro' : a.categoria;
    html += `<button class="fila" data-editar="${a.id}"><span class="con-icono"><i class="burbuja">${ing ? '💶' : esc(emojiDe(cat))}</i><span>${esc(a.concepto || cat)}<small>${esc(cat)}</small></span></span><b class="num ${ing ? 'entra' : ''}">${ing ? '+' : '−'}${euros(a.importe)}</b></button>`;
  }
  return html + '</div>';
}
function resultados() {
  const q = normal(busqueda.trim());
  if (q) {
    const l = ordenar(apuntes.filter(a => a.tipo !== 'fijo'
      && [a.concepto, a.tipo === 'ingreso' ? 'cobro' : a.categoria, aTexto(a.importe)].some(t => normal(t).includes(q))));
    if (!l.length) return '<div class="carta"><p class="vacio">No hay nada que coincida.</p></div>';
    const gastado = l.filter(a => a.tipo === 'gasto').reduce((t, a) => t + a.importe, 0);
    return `<p class="contador">${l.length} ${l.length === 1 ? 'resultado' : 'resultados'}${gastado ? ` · ${euros(gastado)} gastados` : ''}</p>${listaPorDia(l.slice(0, 150), true)}`;
  }
  const lista = ordenar(cuentas(mes).delMes);
  return lista.length ? listaPorDia(lista) : '<div class="carta"><p class="vacio">No hay nada apuntado este mes.</p></div>';
}
function verApuntes() {
  return `<div class="buscador"><input id="buscar" type="search" enterkeyhint="search" placeholder="Buscar en todos tus apuntes" autocomplete="off" aria-label="Buscar" value="${esc(busqueda)}"></div>
  <div id="resultados">${resultados()}</div>`;
}

function verFijos() {
  const fijos = apuntes.filter(a => a.tipo === 'fijo').sort((a, b) => a.concepto.localeCompare(b.concepto, 'es'));
  const bloque = (titulo, l) => l.length ? `<h2>${titulo}</h2><div class="carta">${l.map(f =>
    `<button class="fila" data-editar="${f.id}"><span class="con-icono"><i class="burbuja">🔁</i><span>${esc(f.concepto)}<small>${FRECUENCIAS[f.cada]}${proximoPago(f) ? ` · próximo: ${diaCorto(proximoPago(f))}` : ' · terminado'}</small></span></span><b class="num">${euros(f.importe)}</b></button>`).join('')}</div>` : '';
  return (bloque(`Este mes: ${euros(cuentas(mes).fijos)}`, fijos.filter(f => tocaFijo(f, mes)))
    + bloque('Este mes no tocan', fijos.filter(f => !tocaFijo(f, mes)))
    || '<h2>Gastos fijos</h2><div class="carta"><p class="vacio">Añade aquí el alquiler, la luz, la cuota de autónomos… Los apuntas una vez y cuentan solos cada mes.</p></div>')
    + '<button class="boton gris" data-nuevo="fijo">Añadir gasto fijo</button>';
}

function verAjustes() {
  if (!hayAjustes) return '<p class="vacio">Cargando… La primera vez hace falta conexión.</p>';
  return `
  <h2>Punto de partida</h2>
  <div class="carta relleno">
    <label for="diaInicio">Día en que empieza tu mes</label>
    <select id="diaInicio">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === diaInicio() ? 'selected' : ''}>${i === 0 ? 'Día 1 (mes normal)' : `Día ${i + 1}`}</option>`).join('')}</select>
    <p class="suave">${diaInicio() > 1 ? `Ahora, el mes de ${nombreMes(mes).split(' ')[0]} va ${rango(mes).toLowerCase()}.` : 'Si cobras siempre el mismo día, pon ese día.'}</p>
    <label for="inicio">Primer mes que controlas</label><input id="inicio" type="month" value="${ajustes.inicio}">
    <label for="ahorro">Quiero ahorrar cada mes</label><input id="ahorro" inputmode="decimal" placeholder="Por ejemplo, 300,00" value="${ajustes.ahorro ? aTexto(ajustes.ahorro) : ''}">
    <label for="saldoInicial">Dinero que tenías al empezar ese mes</label><input id="saldoInicial" inputmode="text" value="${aTexto(ajustes.saldoInicial)}">
  </div>
  <h2>Categorías y tope al mes</h2>
  <p class="contador" style="margin-top:-4px">Toca el emoji o el nombre para cambiarlos.</p>
  <div class="carta">${ajustes.categorias.map((c, i) => `<div class="ajuste"><span class="nombre">
    <button class="icono" data-emoji="${i}" aria-label="Cambiar el emoji de ${esc(c.nombre)}">${esc(emojiDe(c.nombre))}</button>
    <button class="renombrar" data-renombrar="${i}" aria-label="Cambiar el nombre de ${esc(c.nombre)}">${esc(c.nombre)} <span class="lapiz">✎</span></button></span>
    <input data-tope="${i}" inputmode="decimal" placeholder="Sin tope" aria-label="Tope de ${esc(c.nombre)}" value="${aTexto(c.tope)}">
    <button data-quitar="${i}" aria-label="Quitar ${esc(c.nombre)}">×</button></div>`).join('')}</div>
  <button class="boton gris" id="otraCategoria">Añadir categoría</button>
  <h2>Copia de seguridad</h2>
  <button class="boton gris" id="exportar" style="margin-top:0">Descargar apuntes para Excel</button>
  <button class="boton rojo" id="salir">Cerrar sesión</button>
  <p class="suave">${esc(usuario?.email)}</p>`;
}

function pintar() {
  if (!usuario) return;
  const titulo = nombreMes(mes);
  $('#nombreMes').innerHTML = `<span style="display:block;text-align:center">${titulo[0].toUpperCase() + titulo.slice(1)}</span>`
    + (diaInicio() > 1 ? `<small style="display:block;text-align:center;font-weight:400;font-size:.8125rem;opacity:.75">${rango(mes)}</small>` : '');
  const buscando = document.activeElement?.id === 'buscar';
  $('#vista').innerHTML = cargado
    ? { resumen: verResumen, apuntes: verApuntes, fijos: verFijos, ajustes: verAjustes }[vista]()
    : '<p class="vacio">Cargando…</p>';
  if (buscando && $('#buscar')) { const b = $('#buscar'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
  document.querySelectorAll('nav [data-vista]').forEach(b =>
    b.dataset.vista === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

let reloj;
function avisar(texto) {
  $('#aviso').textContent = texto; $('#aviso').hidden = false;
  clearTimeout(reloj); reloj = setTimeout(() => $('#aviso').hidden = true, 4000);
}

// ---------- Guardar ----------
// Sin cobertura, Firebase guarda el cambio en el móvil y lo sube después: por eso no se espera.
const fallo = e => { console.error(e); avisar(e.code === 'permission-denied' ? 'Firebase no da permiso: revisa las reglas de Firestore.' : `No se ha podido guardar (${e.code || e.message}).`); };
const refAjustes = () => doc(bd, 'usuarios', usuario.uid);
const refApuntes = () => collection(bd, 'usuarios', usuario.uid, 'apuntes');
const guardarAjustes = cambios => setDoc(refAjustes(), { ...ajustes, ...cambios }).catch(fallo);

// ---------- Ficha para añadir o editar ----------
let ficha = null;
function abrirFicha(a) {
  ficha = a;
  const op = (nombre, valor, texto, marcado) => `<label><input type="radio" name="${nombre}" value="${esc(valor)}" ${marcado ? 'checked' : ''}><span>${esc(texto)}</span></label>`;
  const cats = ajustes.categorias.map(c => c.nombre);
  if (a.categoria && !cats.includes(a.categoria)) cats.push(a.categoria);
  const fijo = a.tipo === 'fijo';
  const vistos = new Set();
  plantillas = a.id || a.tipo !== 'gasto' ? [] : [...apuntes].filter(g => g.tipo === 'gasto')
    .sort((x, y) => (y.creado || 0) - (x.creado || 0))
    .filter(g => { const k = `${g.categoria}|${g.concepto}|${g.importe}`; return !vistos.has(k) && vistos.add(k); })
    .slice(0, 6);
  $('#ficha').innerHTML = `
    ${a.id ? '' : `<div class="opciones tipo">${op('tipo', 'gasto', 'Gasto', a.tipo === 'gasto')}${op('tipo', 'ingreso', 'Cobro', a.tipo === 'ingreso')}${op('tipo', 'fijo', 'Fijo', fijo)}</div>`}
    ${plantillas.length ? `<p class="etiqueta">Repetir uno reciente</p><div class="recientes">${plantillas.map((g, i) =>
      `<button type="button" data-plantilla="${i}">${esc(emojiDe(g.categoria))} ${esc(g.concepto || g.categoria)} · ${euros(g.importe)}</button>`).join('')}</div>` : ''}
    <label for="fImporte">Importe en euros</label>
    <input id="fImporte" class="importe" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(a.texto ?? aTexto(a.importe))}">
    ${a.tipo === 'gasto' ? `<p class="etiqueta">Categoría</p><div class="opciones">${cats.map(c => op('categoria', c, `${emojiDe(c)} ${c}`, c === a.categoria)).join('')}</div>` : ''}
    <label for="fConcepto">${fijo ? 'Concepto' : 'Concepto (opcional)'}</label>
    <input id="fConcepto" autocomplete="off" maxlength="80" value="${esc(a.concepto)}">
    ${fijo ? `<label for="fCada">Se paga</label><select id="fCada">${Object.entries(FRECUENCIAS).map(([n, t]) => `<option value="${n}" ${Number(n) === a.cada ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <div class="dos"><div><label for="fDesde">Primer pago</label><input id="fDesde" type="date" value="${a.desde}"></div>
    <div><label for="fHasta">Último (opcional)</label><input id="fHasta" type="date" value="${a.hasta || ''}"></div></div>
    ${a.id ? '<p class="suave">Si ha cambiado el precio, pon aquí el último pago antiguo y añade otro fijo con el precio nuevo. Así no cambian los meses pasados.</p>' : ''}`
    : `<label for="fFecha">Fecha</label><input id="fFecha" type="date" value="${a.fecha}">`}
    <p id="fError" class="mal" role="alert"></p>
    <button class="boton">Guardar</button>
    ${a.id && !fijo ? '<button type="button" class="boton gris" id="repetir" style="margin-top:8px">Repetir con fecha de hoy</button>' : ''}
    <button type="button" class="boton gris" id="cancelar" style="margin-top:8px">Cancelar</button>
    ${a.id ? '<button type="button" class="boton rojo" id="borrar">Borrar</button>' : ''}`;
  if (!$('#hoja').open) $('#hoja').showModal();
  if (!a.id) $('#fImporte').focus();
}
function nueva(tipo) {
  const f = periodoDe(hoy()) === mes ? hoy() : inicioPeriodo(mes);
  abrirFicha({ tipo, concepto: '', fecha: f, desde: f, cada: 1 });
}

$('#ficha').addEventListener('change', e => {
  if (e.target.name === 'tipo') abrirFicha({ ...ficha, tipo: e.target.value, texto: $('#fImporte').value, concepto: $('#fConcepto').value });
});
$('#ficha').addEventListener('click', e => {
  const pl = e.target.closest('[data-plantilla]');
  if (pl) {
    const g = plantillas[Number(pl.dataset.plantilla)];
    $('#fImporte').value = aTexto(g.importe);
    $('#fConcepto').value = g.concepto || '';
    const radio = [...document.querySelectorAll('#ficha [name=categoria]')].find(x => x.value === g.categoria);
    if (radio) radio.checked = true;
    return;
  }
  if (e.target.id === 'repetir') {
    const copia = { tipo: ficha.tipo, importe: ficha.importe, concepto: ficha.concepto || '', fecha: hoy(), creado: Date.now() };
    if (ficha.categoria) copia.categoria = ficha.categoria;
    setDoc(doc(refApuntes()), copia).catch(fallo);
    $('#hoja').close();
    mes = periodoDe(hoy());
    pintar();
    return avisar('Repetido con fecha de hoy');
  }
  if (e.target.id === 'cancelar') $('#hoja').close();
  if (e.target.id === 'borrar' && confirm('¿Borrar este apunte? No se puede deshacer.')) {
    deleteDoc(doc(refApuntes(), ficha.id)).catch(fallo);
    $('#hoja').close();
  }
});
$('#ficha').addEventListener('submit', e => {
  e.preventDefault();
  const error = t => { $('#fError').textContent = t; };
  const importe = aCentimos($('#fImporte').value), concepto = $('#fConcepto').value.trim();
  if (!importe || importe < 0) return error('Escribe un importe mayor que cero, por ejemplo 12,50.');
  const dato = { tipo: ficha.tipo, importe, concepto, creado: ficha.creado || Date.now() };
  if (ficha.tipo === 'fijo') {
    const desde = $('#fDesde').value, hasta = $('#fHasta').value || null;
    if (!concepto) return error('Escribe un concepto, por ejemplo Alquiler.');
    if (!desde) return error('Elige la fecha del primer pago.');
    if (hasta && hasta < desde) return error('El último pago no puede ser anterior al primero.');
    Object.assign(dato, { cada: Number($('#fCada').value), desde, hasta });
  } else {
    dato.fecha = $('#fFecha').value;
    if (!dato.fecha) return error('Elige una fecha.');
    if (ficha.tipo === 'gasto') {
      dato.categoria = $('#ficha [name=categoria]:checked')?.value;
      if (!dato.categoria) return error('Elige una categoría.');
    }
  }
  setDoc(ficha.id ? doc(refApuntes(), ficha.id) : doc(refApuntes()), dato).catch(fallo);
  if (dato.fecha) mes = periodoDe(dato.fecha);
  $('#hoja').close();
  pintar();
  avisar('Guardado');
});

// ---------- Cambiar el nombre de una categoría ----------
// También pasa al nombre nuevo los gastos que ya tenías en ella.
async function renombrarCategoria(i) {
  const viejo = ajustes.categorias[i].nombre;
  const nuevo = prompt('Nuevo nombre de la categoría', viejo)?.trim().slice(0, 40);
  if (!nuevo || nuevo === viejo) return;
  if (ajustes.categorias.some((c, n) => n !== i && c.nombre.toLowerCase() === nuevo.toLowerCase())) return avisar('Ya hay una categoría con ese nombre.');
  guardarAjustes({ categorias: ajustes.categorias.map((c, n) => n === i ? { ...c, nombre: nuevo, emoji: c.emoji || EMOJIS[viejo] || '🏷️' } : c) });
  const afectados = apuntes.filter(a => a.tipo === 'gasto' && a.categoria === viejo);
  try {
    for (let n = 0; n < afectados.length; n += 400) {
      const lote = writeBatch(bd);
      for (const { id, ...dato } of afectados.slice(n, n + 400)) lote.set(doc(refApuntes(), id), { ...dato, categoria: nuevo });
      lote.commit().catch(fallo);
    }
    avisar(afectados.length ? `Cambiado. ${afectados.length} ${afectados.length === 1 ? 'gasto pasa' : 'gastos pasan'} a «${nuevo}».` : 'Nombre cambiado.');
  } catch (e) { fallo(e); }
}

// ---------- Copia para Excel ----------
async function exportar() {
  const celda = t => `"${String(t ?? '').replace(/"/g, '""')}"`;
  const filas = [...apuntes].sort((a, b) => (a.fecha || a.desde).localeCompare(b.fecha || b.desde))
    .map(a => [a.tipo, a.fecha || a.desde, a.concepto, a.categoria, aTexto(a.importe), FRECUENCIAS[a.cada], a.hasta]);
  const texto = '\ufeff' + [['Tipo', 'Fecha', 'Concepto', 'Categoría', 'Importe', 'Frecuencia', 'Último pago'], ...filas].map(f => f.map(celda).join(';')).join('\r\n');
  const archivo = new File([texto], `mi-dinero-${hoy()}.csv`, { type: 'text/csv' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(archivo); a.download = archivo.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------- Botones ----------
$('#antes').onclick = () => { mes = deNumMes(numMes(mes) - 1); pintar(); };
$('#despues').onclick = () => { mes = deNumMes(numMes(mes) + 1); pintar(); };
$('#nuevo').onclick = () => nueva(vista === 'fijos' ? 'fijo' : 'gasto');
$('nav').addEventListener('click', e => {
  if (e.target.dataset.vista) { vista = e.target.dataset.vista; pintar(); scrollTo(0, 0); }
});
$('#vista').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.editar) abrirFicha({ ...apuntes.find(a => a.id === b.dataset.editar) });
  if (b.dataset.nuevo) nueva(b.dataset.nuevo);
  if (b.dataset.ir) { vista = b.dataset.ir; pintar(); scrollTo(0, 0); }
  if (b.dataset.quitar) {
    const i = Number(b.dataset.quitar);
    if (confirm(`¿Quitar «${ajustes.categorias[i].nombre}»? Los gastos que ya tiene se conservan.`))
      guardarAjustes({ categorias: ajustes.categorias.filter((_, n) => n !== i) });
  }
  if (b.dataset.renombrar) renombrarCategoria(Number(b.dataset.renombrar));
  if (b.dataset.emoji) {
    const i = Number(b.dataset.emoji), c = ajustes.categorias[i];
    const texto = prompt(`Emoji para «${c.nombre}» (usa el teclado de emojis)`, emojiDe(c.nombre));
    const emoji = texto && primerEmoji(texto);
    if (emoji) guardarAjustes({ categorias: ajustes.categorias.map((k, n) => n === i ? { ...k, emoji } : k) });
  }
  if (b.id === 'otraCategoria') {
    const nombre = prompt('Nombre de la categoría')?.trim().slice(0, 40);
    if (!nombre) return;
    if (ajustes.categorias.some(c => c.nombre.toLowerCase() === nombre.toLowerCase())) return avisar('Esa categoría ya existe.');
    guardarAjustes({ categorias: [...ajustes.categorias, { nombre, tope: null }] });
  }
  if (b.id === 'exportar') exportar();
  if (b.id === 'salir') signOut(auth);
});
$('#vista').addEventListener('input', e => {
  if (e.target.id === 'buscar') { busqueda = e.target.value; $('#resultados').innerHTML = resultados(); }
});
$('#vista').addEventListener('change', e => {
  const { id, value, dataset } = e.target;
  if (id === 'inicio' && value) guardarAjustes({ inicio: value });
  if (id === 'diaInicio') {
    ajustes.diaInicio = Number(value);
    mes = periodoDe(hoy());
    guardarAjustes({});
    pintar();
  }
  if (id === 'saldoInicial' || id === 'ahorro' || dataset.tope) {
    const c = value.trim() ? aCentimos(value) : null;
    if (value.trim() && c === null) { avisar('Escribe un número, por ejemplo 150,00.'); return pintar(); }
    if (id === 'saldoInicial') guardarAjustes({ saldoInicial: c || 0 });
    else if (id === 'ahorro') guardarAjustes({ ahorro: c > 0 ? c : 0 });
    else guardarAjustes({ categorias: ajustes.categorias.map((k, i) => i === Number(dataset.tope) ? { ...k, tope: c > 0 ? c : null } : k) });
  }
});

// ---------- Entrar con Google ----------
function errorEntrar(err) {
  $('#error').textContent = {
    'auth/unauthorized-domain': 'Añade esta dirección en Firebase > Authentication > Configuración > Dominios autorizados.',
    'auth/operation-not-allowed': 'Activa Google en Firebase > Authentication > Método de inicio de sesión.',
    'auth/network-request-failed': 'No hay conexión a internet.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.'
  }[err.code] || `No se ha podido entrar (${err.code || err.message}).`;
}
$('#google').addEventListener('click', async () => {
  $('#error').textContent = '';
  const proveedor = new GoogleAuthProvider();
  proveedor.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, proveedor);
  } catch (err) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err.code)) return;
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(err.code)) return signInWithRedirect(auth, proveedor).catch(errorEntrar);
    errorEntrar(err);
  }
});

function alCambiarUsuario(u) {
  parar.forEach(p => p()); parar = [];
  usuario = u; cargado = hayAjustes = false; apuntes = []; ajustes = ajustesIniciales();
  $('#entrar').hidden = !!u; $('#app').hidden = !u;
  if (!u) return;
  pintar();
  parar.push(onSnapshot(refAjustes(), s => {
    if (s.exists()) {
      ajustes = s.data();
      if (!hayAjustes) mes = periodoDe(hoy());
      hayAjustes = true;
    }
    else if (!s.metadata.fromCache) { hayAjustes = true; guardarAjustes({}); }
    pintar();
  }, fallo));
  parar.push(onSnapshot(refApuntes(), s => {
    apuntes = s.docs.map(d => ({ ...d.data(), id: d.id }));
    cargado = true;
    pintar();
  }, fallo));
}

if (firebaseConfig.apiKey === 'PEGA_AQUI') {
  document.body.innerHTML = '<p class="vacio">Falta poner los datos de Firebase en el archivo config.js.</p>';
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  bd = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  onAuthStateChanged(auth, alCambiarUsuario);
  getRedirectResult(auth).catch(errorEntrar);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');