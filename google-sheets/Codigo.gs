/**
 * Mi Tambo — sincronización con Google Sheets.
 *
 * Este código va pegado en la planilla de Google (Extensiones → Apps Script)
 * y se publica como "Aplicación web". La app del celular le manda los datos
 * cuando hay internet; acá se juntan y se escriben las hojas "Vacas" e "Historial".
 *
 * La hoja oculta "_datos" guarda todos los registros completos. NO la borres ni la edites.
 */

const APP_URL = 'https://aaguscabral.github.io/mi-tambo/';

// Cuando abrís el link de la aplicación web en el navegador, muestra el link para el celular.
function doGet() {
  const urlScript = ScriptApp.getService().getUrl();
  const link = APP_URL + '#/conectar/' + encodeURIComponent(urlScript);
  const html =
    '<div style="font-family:sans-serif;font-size:20px;max-width:640px;margin:20px auto;padding:0 12px">' +
    '<h1 style="color:#1b5e20">✔ La planilla está lista</h1>' +
    '<p>Mandá este link por WhatsApp al celular donde está instalada la app <b>Mi Tambo</b>. ' +
    'En ese celular, abrilo y tocá <b>Conectar</b>.</p>' +
    '<p><a href="' + link + '" target="_blank">Abrir Mi Tambo y conectar</a></p>' +
    '<p>Link para copiar:</p>' +
    '<textarea readonly onclick="this.select()" style="width:100%;height:130px;font-size:16px">' + link + '</textarea>' +
    '<p style="color:#555;font-size:16px">No compartas este link con otras personas: con él se pueden ver y cargar datos de la planilla.</p>' +
    '</div>';
  return HtmlService.createHtmlOutput(html)
    .setTitle('Mi Tambo – Google Sheets')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const pedido = JSON.parse(e.postData.contents);
    let r;
    if (pedido.accion === 'probar') r = { planilla: SpreadsheetApp.getActiveSpreadsheet().getName() };
    else if (pedido.accion === 'sincronizar') r = sincronizar(pedido);
    else if (pedido.accion === 'planilla') r = escribirPlanilla(pedido);
    else throw new Error('Pedido desconocido');
    return salida(Object.assign({ ok: true }, r));
  } catch (err) {
    return salida({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function hoja(nombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

// Junta lo que manda el celular con lo guardado (gana el cambio más nuevo)
// y le devuelve al celular lo que llegó desde otros celulares.
function sincronizar(p) {
  hoja('Vacas');
  const h = hoja('_datos');
  const ahora = Date.now();
  const n = h.getLastRow() - 1;
  const filas = n > 0 ? h.getRange(2, 1, n, 5).getValues() : [];
  const mapa = {};
  filas.forEach(function (f) { mapa[f[0] + '|' + f[1]] = f; });
  const escritos = {};
  let cambios = 0;
  function guardar(clase, lista) {
    (lista || []).forEach(function (r) {
      if (!r || !r.id) return;
      const k = clase + '|' + r.id;
      const prev = mapa[k];
      if (!prev || String(r.modificado || '') > String(prev[2] || '')) {
        mapa[k] = [clase, r.id, String(r.modificado || ''), JSON.stringify(r), ahora];
        escritos[k] = true;
        cambios++;
      }
    });
  }
  guardar('vaca', p.vacas);
  guardar('evento', p.eventos);
  const todas = Object.keys(mapa).map(function (k) { return mapa[k]; });
  if (cambios) {
    h.clearContents();
    h.getRange(1, 1, 1, 5).setValues([['clase', 'id', 'modificado', 'datos', 'recibido']]);
    if (todas.length) {
      h.getRange(2, 1, todas.length, 4).setNumberFormat('@');
      h.getRange(2, 1, todas.length, 5).setValues(todas);
    }
  }
  if (!h.isSheetHidden()) h.hideSheet();
  const desde = Number(p.desde) || 0;
  const vacas = [], eventos = [];
  Object.keys(mapa).forEach(function (k) {
    const f = mapa[k];
    if (escritos[k] || Number(f[4]) <= desde) return;
    (f[0] === 'vaca' ? vacas : eventos).push(JSON.parse(f[3]));
  });
  return { ahora: ahora, vacas: vacas, eventos: eventos, cambios: cambios };
}

// Reescribe las hojas que se leen: "Vacas" e "Historial".
function escribirPlanilla(p) {
  escribirTabla('Vacas', p.vacas);
  escribirTabla('Historial', p.historial);
  if (p.campos) escribirTabla('Campos', p.campos);
  const info = hoja('Info');
  info.clear();
  info.getRange(1, 1, 3, 2).setValues([
    ['Última actualización desde el celular', new Date()],
    ['Vacas', p.vacas.filas.length],
    ['Registros', p.historial.filas.length],
  ]);
  info.getRange(1, 2).setNumberFormat('dd/mm/yyyy hh:mm');
  // Borra la hoja vacía que trae la planilla nueva
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Hoja 1', 'Hoja1', 'Sheet1'].forEach(function (nom) {
    const s = ss.getSheetByName(nom);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  return { filas: p.vacas.filas.length + p.historial.filas.length };
}

function escribirTabla(nombre, t) {
  const h = hoja(nombre);
  const c = t.titulos.length, n = t.filas.length;
  if (h.getFilter()) h.getFilter().remove();
  h.clear();
  h.getRange(1, 1, 1, c).setValues([t.titulos])
    .setFontWeight('bold').setBackground('#1b5e20').setFontColor('#ffffff').setWrap(true);
  if (n) {
    for (let i = 0; i < c; i++) {
      const col = h.getRange(2, i + 1, n, 1);
      if (t.fechas.indexOf(i) >= 0) col.setNumberFormat('dd/mm/yyyy');
      else if (t.numeros.indexOf(i) < 0) col.setNumberFormat('@');
    }
    h.getRange(2, 1, n, c).setValues(t.filas.map(function (f) {
      return f.map(function (v) { return v === null || v === undefined ? '' : v; });
    }));
  }
  h.setFrozenRows(1);
  h.getRange(1, 1, n + 1, c).createFilter();
  (t.anchos || []).forEach(function (w, i) { h.setColumnWidth(i + 1, Math.max(60, w * 8)); });
}
