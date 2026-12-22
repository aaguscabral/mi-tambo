/* Mi Tambo — aplicación sin servidor. Los datos quedan guardados en el celular. */
'use strict';
(function () {

  // ================== Configuración ==================
  const CLAVE_DATOS = 'tambo.datos.v1';
  const CLAVE_TECLADO = 'tambo.teclado';
  const DIAS_GESTACION = 283;          // duración promedio de la preñez en vacas lecheras
  const DIAS_AVISO_SECADO = 60;        // avisar que hay que secar cuando faltan estos días para el parto
  const DIAS_AVISO_PARTO = 15;         // avisar "por parir" cuando faltan estos días
  const DIAS_SIN_COPIA = 7;            // avisar si pasaron más de estos días sin exportar
  const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  const TIPOS = {
    gestacion: { nombre: 'Gestación', titulo: 'Tacto / Gestación', icono: '🩺', color: 'azul' },
    secado:    { nombre: 'Secado',    titulo: 'Secado',            icono: '🥛', color: 'naranja' },
    paricion:  { nombre: 'Parición',  titulo: 'Parición',          icono: '🐮', color: 'verde' },
    aborto:    { nombre: 'Mal parto', titulo: 'Mal parto',         icono: '⚠️', color: 'rojo' },
    muerte:    { nombre: 'Muerte',    titulo: 'Muerte',            icono: '✝️', color: 'gris' },
    venta:     { nombre: 'Venta',     titulo: 'Venta',             icono: '💲', color: 'violeta' },
  };
  const INICIAL = { vaquillona: 'Vaquillona', ordene: 'Vaca en ordeñe', seca: 'Vaca seca' };
  const ORDENIO = { vaquillona: 'Vaquillona', ordene: 'En ordeñe', seca: 'Seca', nd: 'Sin datos' };
  // "nd" = cargada solo con la caravana (por ejemplo, pasada del cuaderno), sin decir si está en ordeñe o seca
  const INICIAL_TXT = Object.assign({ nd: 'Sin datos' }, INICIAL);

  // Campos de cría aparte del tambo: solo se anotan cantidades
  const CAMPOS = {
    el73: { nombre: 'El 73', cats: [['vacas', 'Vacas'], ['terneros', 'Terneros'], ['toros', 'Toros']] },
    melo: { nombre: 'Melo', cats: [['vacas', 'Vacas'], ['terneros', 'Terneros'], ['toros', 'Toros']], aparte: [['vaquillonas', 'Vaquillonas', 'Son del tambo']] },
  };
  const catsDe = k => CAMPOS[k].cats.concat(CAMPOS[k].aparte || []);

  // ================== Fechas ==================
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hoy = () => ymd(new Date());
  function aFecha(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function diasEntre(a, b) { return Math.round((aFecha(b) - aFecha(a)) / 86400000); }
  function sumarDias(s, n) { const d = aFecha(s); d.setDate(d.getDate() + n); return ymd(d); }
  function sumarMeses(s, n) {
    const entero = Math.trunc(n), resto = n - entero;
    const d = aFecha(s), dia = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + entero);
    const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(dia, ultimo));
    return resto ? sumarDias(ymd(d), Math.round(resto * 30.44)) : ymd(d);
  }
  function mesesEntre(a, b) {
    const A = aFecha(a), B = aFecha(b);
    let m = (B.getFullYear() - A.getFullYear()) * 12 + (B.getMonth() - A.getMonth());
    if (B.getDate() < A.getDate()) m--;
    return m;
  }
  function fmt(s) { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; }
  function haceTexto(dias) {
    if (dias === 0) return 'hoy';
    if (dias === 1) return 'ayer';
    if (dias > 0) return 'hace ' + dias + ' días';
    if (dias === -1) return 'mañana';
    return 'en ' + (-dias) + ' días';
  }
  const nMeses = m => m + (m === 1 ? ' mes' : ' meses');
  const fmtPlata = n => '$ ' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });

  // ================== Utilidades ==================
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const normCar = c => String(c || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const compararCar = (a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  const $ = sel => document.querySelector(sel);

  // ================== Datos (guardados en el celular) ==================
  function datosVacios() { return { version: 1, vacas: [], eventos: [], campos: {}, ultimaExportacion: null }; }
  function cargarDatos() {
    try {
      const t = localStorage.getItem(CLAVE_DATOS);
      if (t) {
        const d = JSON.parse(t);
        if (d && Array.isArray(d.vacas) && Array.isArray(d.eventos)) {
          if (!d.campos || typeof d.campos !== 'object') d.campos = {};
          return d;
        }
      }
    } catch (e) { console.error(e); }
    return datosVacios();
  }
  let datos = cargarDatos();
  let indice = null;

  function persistir() {
    indice = null;
    try {
      localStorage.setItem(CLAVE_DATOS, JSON.stringify(datos));
      programarSync();
      return true;
    } catch (e) {
      console.error(e);
      alerta('⚠️ No se pudo guardar', 'El celular no dejó guardar los datos (puede estar sin espacio). Exportá a Excel y avisá.');
      return false;
    }
  }
  function eventosDe(vacaId) {
    if (!indice) {
      indice = new Map();
      for (const e of datos.eventos) {
        if (e.borrado) continue;
        if (!indice.has(e.vacaId)) indice.set(e.vacaId, []);
        indice.get(e.vacaId).push(e);
      }
      for (const lista of indice.values()) lista.sort(ordenEventos);
    }
    return indice.get(vacaId) || [];
  }
  function ordenEventos(a, b) {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
    return a.creado < b.creado ? -1 : a.creado > b.creado ? 1 : 0;
  }
  const vacasVigentes = () => datos.vacas.filter(v => !v.borrado);
  const vacaPorId = id => datos.vacas.find(v => v.id === id && !v.borrado);
  const vacaPorCaravana = c => { const n = normCar(c); return datos.vacas.find(v => !v.borrado && v.caravana === n); };
  const eventoPorId = id => datos.eventos.find(e => e.id === id && !e.borrado);

  // ================== Estado de cada vaca ==================
  function estadoVaca(v, ref) {
    ref = ref || hoy();
    const evs = eventosDe(v.id);
    let parto = null, secado = null, tacto = null, baja = null, aborto = null, partos = 0;
    for (const e of evs) {
      if (e.tipo === 'paricion') { parto = e; partos++; }
      else if (e.tipo === 'aborto') aborto = e;
      else if (e.tipo === 'secado') secado = e;
      else if (e.tipo === 'gestacion') tacto = e;
      else if ((e.tipo === 'muerte' || e.tipo === 'venta') && !baja) baja = e;
    }
    // Ordeñe: manda el último entre parto y secado
    let ordenio = v.inicial || 'ordene';
    if (parto || secado) {
      const ult = !secado ? parto : !parto ? secado : (ordenEventos(parto, secado) > 0 ? parto : secado);
      ordenio = ult.tipo === 'paricion' ? 'ordene' : 'seca';
    }
    if (partos === 0 && v.inicial === 'vaquillona') ordenio = 'vaquillona';

    // Preñez: el último tacto, si no hubo un parto después
    let pre = null;
    if (tacto && !(parto && parto.fecha >= tacto.fecha) && !(aborto && ordenEventos(aborto, tacto) > 0)) {
      if (!(tacto.meses > 0)) pre = { vacia: true, fechaTacto: tacto.fecha };
      else {
        const concepcion = sumarMeses(tacto.fecha, -tacto.meses);
        const fpp = sumarDias(concepcion, DIAS_GESTACION);
        pre = {
          vacia: false, fechaTacto: tacto.fecha, mesesTacto: tacto.meses,
          meses: Math.min(9, Math.max(0, mesesEntre(concepcion, ref))),
          fpp, faltan: diasEntre(ref, fpp),
        };
      }
    }

    // Mal parto pendiente: hubo un mal parto y después no parió ni volvió a quedar preñada
    const malParto = aborto && !(parto && ordenEventos(parto, aborto) > 0) &&
      !(tacto && tacto.meses > 0 && ordenEventos(tacto, aborto) > 0) ? aborto : null;
    const r = { ordenio, pre, parto, secado, tacto, baja, malParto, partos, categoria: partos > 0 || v.inicial !== 'vaquillona' ? 'Vaca' : 'Vaquillona' };
    if (baja) {
      r.principal = baja.tipo === 'muerte' ? 'Muerta' : 'Vendida';
      r.secundario = 'Dada de baja el ' + fmt(baja.fecha);
      r.tono = 'baja';
    } else if (malParto) {
      r.principal = 'Mal parto';
      r.secundario = ORDENIO[ordenio];
      r.tono = 'malparto';
    } else if (pre && !pre.vacia) {
      r.principal = 'Preñada de ' + nMeses(pre.meses);
      r.secundario = ORDENIO[ordenio];
      r.tono = 'prenada';
    } else if (pre && pre.vacia) {
      r.principal = 'Vacía';
      r.secundario = ORDENIO[ordenio];
      r.tono = 'vacia';
    } else {
      r.principal = ORDENIO[ordenio];
      r.secundario = '';
      r.tono = ordenio;
    }
    return r;
  }

  function detalleEvento(e) {
    const p = [];
    if (e.tipo === 'gestacion') p.push(e.meses > 0 ? nMeses(e.meses) + ' de gestación (tacto)' : 'Vacía (tacto negativo)');
    if (e.tipo === 'paricion') {
      if (e.sexo) p.push(e.sexo === 'Hembra' ? 'Ternera (hembra)' : 'Ternero (macho)');
      if (e.caravanaTernero) p.push('caravana ' + e.caravanaTernero);
    }
    if (e.tipo === 'muerte' && e.causa) p.push('Causa: ' + e.causa);
    if (e.tipo === 'venta') {
      if (e.precio != null && e.precio !== '') p.push(fmtPlata(e.precio));
      if (e.comprador) p.push('Comprador: ' + e.comprador);
    }
    return p.join(' · ');
  }

  // ================== Navegación (funciona con el botón "atrás" del celular) ==================
  let acciones = {};
  const profundidad = () => (history.state && history.state.d) || 0;
  function ir(ruta) { history.pushState({ d: profundidad() + 1 }, '', '#' + ruta); mostrar(); }
  function reemplazar(ruta) { history.replaceState({ d: profundidad() }, '', '#' + ruta); mostrar(); }
  function volver() { if (profundidad() > 0) history.back(); else reemplazar('/'); }
  function alInicio() { const d = profundidad(); if (d > 0) history.go(-d); else reemplazar('/'); }
  window.addEventListener('popstate', mostrar);

  let scrollInicio = 0;
  let rutaActual = '';
  function mostrar() {
    cerrarModal();
    if (rutaActual === '/' || rutaActual === '') scrollInicio = window.scrollY;
    const ruta = (location.hash.replace(/^#/, '') || '/');
    const p = ruta.split('/').filter(Boolean).map(decodeURIComponent);
    rutaActual = ruta;
    acciones = {};
    let html;
    if (p.length === 0) html = pantallaInicio();
    else if (p[0] === 'agregar') html = pantallaAgregar(p[1] || '');
    else if (p[0] === 'bajas') html = pantallaBajas();
    else if (p[0] === 'mas') html = pantallaMas();
    else if (p[0] === 'avisos') html = pantallaAvisos();
    else if (p[0] === 'conectar') html = pantallaConectar(p[1] || '');
    else if (p[0] === 'campo' && CAMPOS[p[1]]) html = pantallaCampo(p[1]);
    else if (p[0] === 'vaca') {
      const v = vacaPorId(p[1]);
      if (!v) html = pantallaNoEncontrada();
      else if (p[2] === 'nuevo' && TIPOS[p[3]]) html = pantallaEvento(v, p[3], null);
      else if (p[2] === 'evento') {
        const e = eventoPorId(p[3]);
        html = e && e.vacaId === v.id ? pantallaEvento(v, e.tipo, e) : pantallaNoEncontrada();
      }
      else if (p[2] === 'editar') html = pantallaEditarVaca(v);
      else html = pantallaFicha(v);
    }
    else html = pantallaNoEncontrada();
    $('#app').innerHTML = html;
    if (acciones.alMostrar) acciones.alMostrar();
    window.scrollTo(0, ruta === '/' ? scrollInicio : 0);
  }

  document.addEventListener('click', ev => {
    const t = ev.target.closest('[data-ir],[data-accion]');
    if (!t) return;
    if (t.dataset.ir) { ev.preventDefault(); ir(t.dataset.ir); return; }
    const a = t.dataset.accion;
    if (a === 'volver') return volver();
    if (a === 'teclado') return cambiarTeclado(t);
    if (acciones[a]) { ev.preventDefault(); acciones[a](t, ev); }
  });

  function barra(titulo, conVolver) {
    return '<header class="barra">' +
      (conVolver ? '<button class="volver" data-accion="volver">← Volver</button>' : '<h1>' + titulo + '</h1>') +
      (conVolver ? '<span></span>' : '<button class="btn-chico" data-ir="/mas">Más…</button>') +
      '</header>';
  }

  // ================== Teclado numérico / letras ==================
  const modoTeclado = () => localStorage.getItem(CLAVE_TECLADO) === 'text' ? 'text' : 'numeric';
  function botonTeclado(idInput) {
    return '<button type="button" class="tecla" data-accion="teclado" data-para="' + idInput + '">' +
      (modoTeclado() === 'numeric' ? 'ABC' : '123') + '</button>';
  }
  function cambiarTeclado(boton) {
    const nuevo = modoTeclado() === 'numeric' ? 'text' : 'numeric';
    localStorage.setItem(CLAVE_TECLADO, nuevo);
    document.querySelectorAll('[data-accion=teclado]').forEach(b => { b.textContent = nuevo === 'numeric' ? 'ABC' : '123'; });
    document.querySelectorAll('input[data-caravana]').forEach(i => i.setAttribute('inputmode', nuevo));
    const inp = document.getElementById(boton.dataset.para);
    if (inp) { inp.blur(); setTimeout(() => inp.focus(), 60); }
  }
  const inputCaravana = (id, valor, extra) =>
    '<input id="' + id + '" data-caravana type="text" inputmode="' + modoTeclado() + '" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" value="' + esc(valor || '') + '" ' + (extra || '') + '>';

  // ================== Pantalla: Inicio ==================
  let busqueda = '';
  function pantallaInicio() {
    const ult = datos.ultimaExportacion;
    let copia = '', banner = '';
    if (vacasVigentes().length) {
      const dias = ult ? diasEntre(ymd(new Date(ult)), hoy()) : null;
      copia = '<p class="ultima-copia">Última copia en Excel: ' + (ult ? haceTexto(dias) : 'nunca') + '</p>';
      const cs = confSheets();
      const sheetsAlDia = cs && cs.ultimoExito && diasEntre(ymd(new Date(cs.ultimoExito)), hoy()) <= DIAS_SIN_COPIA;
      if (cs) copia += '<p class="ultima-copia" id="estadoSheets">' + textoSheets() + '</p>';
      if ((!ult || dias > DIAS_SIN_COPIA) && !sheetsAlDia) {
        banner = '<div class="banner-copia"><b>⚠️ ' + (ult ? 'Hace ' + dias + ' días que no hacés la copia en Excel.' : 'Todavía no hiciste ninguna copia en Excel.') + '</b>' +
          '<br>Así no se pierden los datos si le pasa algo al celular.' +
          '<button class="btn grande azul" data-accion="exportar"><span class="ico">📤</span> Exportar ahora</button></div>';
      }
    }
    const av = calcularAvisos();
    const nAvisos = new Set(av.secar.concat(av.parir, av.vender).map(x => x.v.id)).size;
    const botonAvisos = !vacasVigentes().length ? '' : nAvisos
      ? '<button class="btn grande naranja" data-ir="/avisos"><span class="ico">🔔</span> Avisos (' + nAvisos + ')</button>'
      : '<button class="btn" data-ir="/avisos"><span class="ico">🔔</span> Avisos: no hay</button>';
    acciones = {
      alMostrar() {
        const inp = $('#busca');
        inp.addEventListener('input', () => { busqueda = inp.value; dibujarLista(); });
        inp.addEventListener('focus', () => setTimeout(() => inp.select(), 0));
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            const v = vacaPorCaravana(inp.value);
            inp.blur();
            if (v) ir('/vaca/' + v.id);
          }
        });
        dibujarLista();
        precargarExcel();
      },
      limpiar() { busqueda = ''; $('#busca').value = ''; dibujarLista(); $('#busca').focus(); },
      exportar: exportarExcel,
      ejemplo: cargarEjemploConAviso,
      importar: elegirArchivoImportar,
    };
    return barra('🐄 Mi Tambo') + '<main>' + banner +
      '<label class="sr" for="busca">Buscar vaca por caravana</label>' +
      '<div class="buscador">' + inputCaravana('busca', busqueda, 'placeholder="🔍 Buscar caravana"') +
      '<button class="limpiar" data-accion="limpiar" aria-label="Borrar búsqueda">✕</button>' +
      botonTeclado('busca') + '</div>' +
      '<button class="btn grande verde" data-accion="agregarDesdeBusqueda" id="btnAgregar"><span class="ico">＋</span> Agregar vaca</button>' + botonAvisos +
      '<div id="lista"></div>' +
      '<button class="btn grande azul" data-accion="exportar"><span class="ico">📤</span> Exportar a Excel</button>' + copia +
      '<button class="link" data-ir="/bajas">Ver vacas dadas de baja (' + vacasVigentes().filter(v => estadoVaca(v).baja).length + ')</button>' +
      '</main>';
  }
  let filtro = null;   // cuadro del resumen que se tocó (por ejemplo "seca"), para mostrar solo esas vacas
  const FILTROS = {
    ordene: { nombre: 'En ordeñe', tono: 'ordene', cumple: x => x.e.ordenio === 'ordene' },
    seca: { nombre: 'Secas', tono: 'seca', cumple: x => x.e.ordenio === 'seca' },
    vaquillona: { nombre: 'Vaquillonas', tono: 'vaquillona', cumple: x => x.e.ordenio === 'vaquillona' },
    nd: { nombre: 'Sin datos', tono: 'nd', cumple: x => x.e.ordenio === 'nd' },
  };
  function resumen(activas, todas) {
    const anio = hoy().slice(0, 4);
    let terneros = 0, hembras = 0, machos = 0;
    for (const x of todas) for (const e of eventosDe(x.v.id)) {
      if (e.tipo === 'paricion' && e.fecha.slice(0, 4) === anio) {
        terneros++;
        if (e.sexo === 'Hembra') hembras++; else if (e.sexo === 'Macho') machos++;
      }
    }
    const visibles = Object.keys(FILTROS).map(k => ({ k, n: activas.filter(FILTROS[k].cumple).length })).filter(x => x.k !== 'nd' || x.n);
    const cuadros = visibles.map((x, i) => {
      const ancho = visibles.length % 2 === 1 && i === visibles.length - 1 ? ' ancho' : '';   // si quedan impares, el último ocupa todo el ancho
      return '<button class="cuadro' + ancho + ' tono-' + FILTROS[x.k].tono + (filtro === x.k ? ' activo' : '') + '" data-accion="filtrar" data-v="' + x.k + '">' +
        '<span class="num">' + x.n + '</span><span class="nom">' + FILTROS[x.k].nombre + '</span></button>';
    }).join('');
    const detalleTerneros = hembras || machos ? '<span class="nom">' + hembras + ' ♀ hembras · ' + machos + ' ♂ machos</span>' : '';
    return '<div class="resumen">' + cuadros +
      '<div class="cuadro ancho tono-ordene"><span class="num">' + terneros + '</span><span class="nom">Terneros nacidos en ' + anio + '</span>' + detalleTerneros + '</div>' +
      '<p class="subtitulo-resumen">Campos de cría</p>' +
      Object.keys(CAMPOS).map(k => '<button class="cuadro campo" data-ir="/campo/' + k + '">' +
        '<span class="nom-campo">🌾 ' + CAMPOS[k].nombre + '</span><span class="nom">' + totalCampo(k) + ' animales</span></button>').join('') +
      '</div>';
  }
  function dibujarLista() {
    acciones.filtrar = b => { filtro = filtro === b.dataset.v ? null : b.dataset.v; dibujarLista(); };
    acciones.verTodas = () => { filtro = null; dibujarLista(); };
    acciones.agregarDesdeBusqueda = () => ir('/agregar' + (vacaPorCaravana(busqueda) ? '' : (normCar(busqueda) ? '/' + encodeURIComponent(normCar(busqueda)) : '')));
    const q = normCar(busqueda);
    const todas = vacasVigentes().map(v => ({ v, e: estadoVaca(v) }));
    const activas = todas.filter(x => !x.e.baja);
    let html = '';
    if (!todas.length) {
      html = '<div class="vacio">Todavía no hay vacas cargadas.<br>Tocá <b>＋ Agregar vaca</b>.' +
        '<button class="btn" data-accion="ejemplo">🧪 Cargar vacas de ejemplo para probar</button>' +
        '<button class="btn" data-accion="importar">📥 ¿Cambiaste de celular? Importar Excel</button></div>';
    } else {
      let lista;
      if (q) {
        lista = todas.filter(x => x.v.caravana.includes(q));
        lista.sort((a, b) => (a.e.baja ? 1 : 0) - (b.e.baja ? 1 : 0) ||
          (a.v.caravana === q ? -1 : b.v.caravana === q ? 1 : 0) || compararCar(a.v.caravana, b.v.caravana));
        html += '<p class="contador">' + (lista.length ? lista.length + ' encontrada' + (lista.length === 1 ? '' : 's') : '') + '</p>';
        if (!lista.length) {
          html += '<div class="vacio">No hay ninguna vaca con la caravana <b>' + esc(q) + '</b>.' +
            '<button class="btn verde" data-ir="/agregar/' + encodeURIComponent(q) + '">＋ Agregar la vaca ' + esc(q) + '</button></div>';
        }
      } else {
        html += resumen(activas, todas);
        lista = activas.sort((a, b) => compararCar(a.v.caravana, b.v.caravana));
        if (filtro && FILTROS[filtro]) {
          lista = lista.filter(FILTROS[filtro].cumple);
          html += '<p class="contador">' + lista.length + ' de ' + activas.length + ' vacas: ' + FILTROS[filtro].nombre.toLowerCase() +
            ' <button class="chip" data-accion="verTodas">✕ Ver todas</button></p>';
        } else {
          html += '<p class="contador">' + activas.length + ' vacas activas</p>';
        }
      }
      html += '<ul class="lista">' + lista.map(x =>
        '<li><button class="fila tono-' + x.e.tono + (x.e.baja ? ' baja' : '') + '" data-ir="/vaca/' + x.v.id + '">' +
        '<span class="car">' + esc(x.v.caravana) + '</span>' +
        '<span class="est">' + esc(x.e.principal) + (x.e.secundario ? '<small>' + esc(x.e.secundario) + '</small>' : '') + '</span>' +
        '<span class="flecha">›</span></button></li>').join('') + '</ul>';
    }
    $('#lista').innerHTML = html;
  }

  // ================== Pantalla: Agregar vaca ==================
  function pantallaAgregar(caravana) {
    let inicial = null;
    acciones = {
      alMostrar() { if (!caravana) setTimeout(() => { const c = $('#car'); if (c) c.focus(); }, 100); },
      inicial(b) {
        inicial = b.dataset.v;
        document.querySelectorAll('[data-accion=inicial]').forEach(x => x.classList.toggle('elegida', x === b));
      },
      async guardar() {
        const car = normCar($('#car').value);
        if (!car) return alerta('Falta la caravana', 'Escribí el número de caravana de la vaca.', () => $('#car').focus());
        const existe = vacaPorCaravana(car);
        if (existe) {
          const ok = await confirmar('Esa caravana ya existe', 'Ya hay una vaca con la caravana <b>' + esc(car) + '</b>. ¿Querés abrir su ficha?', 'Abrir su ficha', 'No');
          if (ok) reemplazar('/vaca/' + existe.id);
          return;
        }
        if (!inicial) return alerta('Falta un dato', 'Tocá si es <b>Vaquillona</b>, <b>Vaca en ordeñe</b> o <b>Vaca seca</b>.');
        const ahora = new Date().toISOString();
        const v = { id: uid(), caravana: car, inicial, obs: $('#obs').value.trim(), creado: ahora, modificado: ahora };
        datos.vacas.push(v);
        if (!persistir()) return;
        busqueda = '';
        aviso('Guardado ✔');
        reemplazar('/vaca/' + v.id);
      },
    };
    return barra('', true) + '<main><h1 class="titulo">Agregar vaca</h1>' +
      '<div class="campo"><label for="car">Caravana</label><div class="campo-car">' + inputCaravana('car', caravana) + botonTeclado('car') + '</div></div>' +
      '<div class="campo"><span class="etq">¿Qué es?</span><div class="opciones">' +
      Object.keys(INICIAL).map(k => '<button type="button" class="opcion" data-accion="inicial" data-v="' + k + '">' + INICIAL[k] +
        (k === 'vaquillona' ? '<small>todavía no parió</small>' : '') + '</button>').join('') +
      '</div></div>' +
      '<div class="campo"><label for="obs">Observaciones <span class="opc">(opcional)</span></label><textarea id="obs"></textarea></div>' +
      '<div class="pie-form"><button class="btn grande verde" data-accion="guardar">✔ Guardar</button></div></main>';
  }

  // ================== Pantalla: Ficha de la vaca ==================
  function pantallaFicha(v) {
    const e = estadoVaca(v);
    const evs = eventosDe(v.id).slice().reverse();
    let detalle = '';
    if (!e.baja && e.pre && !e.pre.vacia) {
      detalle = '<div class="detalle">Parto probable: <b>' + fmt(e.pre.fpp) + '</b> (' +
        (e.pre.faltan >= 0 ? 'faltan ' + e.pre.faltan + ' días' : 'hace ' + (-e.pre.faltan) + ' días') + ')</div>' +
        '<div class="detalle">Tacto del ' + fmt(e.pre.fechaTacto) + ': ' + nMeses(e.pre.mesesTacto) + '</div>';
      if (e.pre.faltan < 0) detalle += '<div class="alerta">Ya pasó la fecha probable de parto. Si parió, cargá la Parición.</div>';
      else if (e.pre.faltan <= DIAS_AVISO_SECADO && (e.ordenio === 'ordene' || e.ordenio === 'nd')) detalle += '<div class="alerta">Faltan ' + e.pre.faltan + ' días para el parto: hay que secarla.</div>';
    } else if (!e.baja && e.pre && e.pre.vacia) {
      detalle = '<div class="detalle">Tacto del ' + fmt(e.pre.fechaTacto) + ': vacía</div>';
    }
    if (!e.baja && e.malParto) {
      const d = diasEntre(e.malParto.fecha, hoy());
      detalle += '<div class="detalle">Mal parió el ' + fmt(e.malParto.fecha) + ' (' + haceTexto(d) + ')</div>' +
        '<div class="alerta">Seguramente haya que venderla. Cuando la vendas, tocá <b>Venta</b>. Si vuelve a quedar preñada, cargá el tacto y sale de los avisos.</div>';
    }
    if (!e.baja && e.parto) detalle += '<div class="detalle">Último parto: ' + fmt(e.parto.fecha) + '</div>';
    if (e.baja) {
      const d = detalleEvento(e.baja);
      if (d) detalle += '<div class="detalle">' + esc(d) + '</div>';
    }

    const botones = e.baja
      ? '<div class="aviso-baja">Esta vaca está dada de baja. Sus datos quedan guardados. Si fue un error, tocá el registro de ' +
        TIPOS[e.baja.tipo].nombre.toLowerCase() + ' en el historial y borralo.</div>'
      : '<div class="grilla-ev">' +
        ['gestacion', 'secado', 'paricion', 'aborto', 'muerte', 'venta'].map(t =>
          '<button class="btn ' + TIPOS[t].color + (t === 'gestacion' || t === 'aborto' ? ' ancho' : '') + '" data-ir="/vaca/' + v.id + '/nuevo/' + t + '">' +
          '<span class="ico">' + TIPOS[t].icono + '</span>' + TIPOS[t].titulo + '</button>').join('') + '</div>';

    const hist = evs.map(ev =>
      '<li><button class="ev" data-ir="/vaca/' + v.id + '/evento/' + ev.id + '">' +
      '<span class="ico">' + TIPOS[ev.tipo].icono + '</span><span class="txt">' +
      '<span class="tit">' + TIPOS[ev.tipo].nombre + '</span> — <span class="fec">' + fmt(ev.fecha) + '</span>' +
      (detalleEvento(ev) ? '<div class="dat">' + esc(detalleEvento(ev)) + '</div>' : '') +
      (ev.obs ? '<div class="obs">“' + esc(ev.obs) + '”</div>' : '') +
      '</span><span class="lapiz">✏️ Corregir</span></button></li>').join('');
    const alta = '<li><button class="ev alta" data-ir="/vaca/' + v.id + '/editar"><span class="ico">📋</span><span class="txt">' +
      '<span class="tit">Se cargó en la app</span> — <span class="fec">' + fmt(v.creado.slice(0, 10)) + '</span>' +
      '<div class="dat">Como: ' + (INICIAL_TXT[v.inicial] || '') + '</div>' +
      (v.obs ? '<div class="obs">“' + esc(v.obs) + '”</div>' : '') +
      '</span><span class="lapiz">✏️ Corregir</span></button></li>';

    return barra('', true) + '<main>' +
      '<div class="ficha-cab"><div class="rotulo">Caravana</div><div class="car-grande">' + esc(v.caravana) + '</div>' +
      '<div class="cat">' + e.categoria + (e.partos ? ' · ' + e.partos + (e.partos === 1 ? ' parto' : ' partos') : '') + '</div></div>' +
      '<section class="estado tono-' + e.tono + '"><div class="principal">' + esc(e.principal) + '</div>' +
      (e.secundario ? '<div class="secundario">' + esc(e.secundario) + '</div>' : '') + detalle + '</section>' +
      (e.baja ? '' : '<h2>Registrar</h2>') + botones +
      '<h2>Historial</h2><p class="ayuda">Si cargaste algo mal, tocalo para corregirlo.</p>' +
      '<ul class="historial">' + hist + alta + '</ul>' +
      '<button class="btn" data-ir="/vaca/' + v.id + '/editar">✏️ Corregir caravana o datos de la vaca</button>' +
      '</main>';
  }

  // ================== Pantalla: Registrar / corregir un evento ==================
  function pantallaEvento(v, tipo, evento) {
    const T = TIPOS[tipo];
    const editando = !!evento;
    const ev = evento || {};
    const sel = { meses: editando && tipo === 'gestacion' ? Number(ev.meses) || 0 : null, sexo: ev.sexo || null };

    function prevista() {
      const fecha = $('#fecha').value;
      const ft = $('#fechaTexto');
      if (ft) ft.textContent = fecha ? aFecha(fecha).toLocaleDateString('es-AR', { weekday: 'long' }).replace(/^./, c => c.toUpperCase()) + ' ' + fmt(fecha) + ' (' + haceTexto(diasEntre(fecha, hoy())) + ')' : '';
      const caja = $('#prevista');
      if (!caja) return;
      if (sel.meses == null || !fecha) { caja.textContent = ''; return; }
      if (sel.meses === 0) { caja.textContent = 'Queda registrada como vacía.'; return; }
      const fpp = sumarDias(sumarMeses(fecha, -sel.meses), DIAS_GESTACION);
      caja.textContent = 'Parto probable: ' + fmt(fpp);
    }

    acciones = {
      alMostrar() { const f = $('#fecha'); f.addEventListener('change', prevista); f.addEventListener('input', prevista); prevista(); },
      hoy() { $('#fecha').value = hoy(); prevista(); },
      ayer() { $('#fecha').value = sumarDias(hoy(), -1); prevista(); },
      meses(b) {
        sel.meses = Number(b.dataset.v);
        document.querySelectorAll('[data-accion=meses]').forEach(x => x.classList.toggle('elegida', x === b));
        prevista();
      },
      sexo(b) {
        sel.sexo = sel.sexo === b.dataset.v ? null : b.dataset.v;
        document.querySelectorAll('[data-accion=sexo]').forEach(x => x.classList.toggle('elegida', x.dataset.v === sel.sexo));
      },
      async guardar() {
        const fecha = $('#fecha').value;
        if (!fecha) return alerta('Falta la fecha', 'Elegí la fecha.');
        if (tipo === 'gestacion' && sel.meses == null) return alerta('Falta un dato', 'Tocá cuántos meses de gestación tiene, o <b>Vacía</b>.');
        if (fecha > hoy() && !(await confirmar('¿La fecha es correcta?', 'Pusiste <b>' + fmt(fecha) + '</b>, que es una fecha futura.', 'Sí, está bien', 'No, corregir'))) return;
        const nuevo = { fecha, obs: $('#obs').value.trim() };
        if (tipo === 'gestacion') nuevo.meses = sel.meses;
        if (tipo === 'paricion') { nuevo.sexo = sel.sexo || ''; nuevo.caravanaTernero = normCar($('#carTernero').value); }
        if (tipo === 'muerte') nuevo.causa = $('#causa').value.trim();
        if (tipo === 'venta') {
          const txt = $('#precio').value.trim();
          let precio = '';
          if (txt) {
            precio = Number(txt.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
            if (!isFinite(precio)) return alerta('Precio no válido', 'Escribí el precio solo con números, por ejemplo 850000.');
          }
          nuevo.precio = precio;
          nuevo.comprador = $('#comprador').value.trim();
        }
        if (!editando && (tipo === 'muerte' || tipo === 'venta')) {
          const ok = await confirmar('¿Dar de baja la vaca ' + esc(v.caravana) + '?',
            'Se registra la <b>' + T.nombre.toLowerCase() + '</b> del ' + fmt(fecha) + ' y la vaca sale de la lista principal.<br><br>Sus datos <b>no se borran</b>.',
            'Sí, dar de baja', 'No, volver');
          if (!ok) return;
        }
        const ahora = new Date().toISOString();
        if (editando) {
          const original = eventoPorId(ev.id);
          Object.assign(original, nuevo, { modificado: ahora });
        } else {
          datos.eventos.push(Object.assign({ id: uid(), vacaId: v.id, tipo }, nuevo, { creado: ahora, modificado: ahora }));
        }
        if (!persistir()) return;
        aviso(editando ? 'Corregido ✔' : 'Guardado ✔');
        volver();
      },
      async borrar() {
        const ok = await confirmar('¿Borrar este registro?',
          'Se borra el registro de <b>' + T.nombre + '</b> del ' + fmt(ev.fecha) + ' de la vaca ' + esc(v.caravana) + '.' +
          (tipo === 'muerte' || tipo === 'venta' ? '<br><br>La vaca vuelve a la lista de vacas activas.' : ''),
          'Sí, borrar', 'No');
        if (!ok) return;
        const original = eventoPorId(ev.id);
        original.borrado = true;
        original.modificado = new Date().toISOString();
        if (!persistir()) return;
        aviso('Borrado ✔');
        volver();
      },
    };

    let campos = '';
    if (tipo === 'gestacion') {
      campos += '<div class="campo"><span class="etq">¿De cuántos meses está?</span><div class="opciones meses">' +
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map(m => '<button type="button" class="opcion' + (sel.meses === m ? ' elegida' : '') + '" data-accion="meses" data-v="' + m + '">' + m + '</button>').join('') +
        '<button type="button" class="opcion vacia' + (sel.meses === 0 ? ' elegida' : '') + '" data-accion="meses" data-v="0">Vacía <small>(tacto negativo)</small></button></div>' +
        '<div id="prevista" class="prevista"></div></div>';
    }
    campos += '<div class="campo"><label for="fecha">' + (tipo === 'gestacion' ? 'Fecha del tacto' : 'Fecha') + '</label>' +
      '<input type="date" id="fecha" value="' + (ev.fecha || hoy()) + '"><div id="fechaTexto" class="ayuda"></div>' +
      '<div class="atajos"><button type="button" data-accion="hoy">Hoy</button><button type="button" data-accion="ayer">Ayer</button></div></div>';
    if (tipo === 'paricion') {
      campos += '<div class="campo"><span class="etq">Ternero <span class="opc">(opcional)</span></span><div class="opciones dos">' +
        ['Hembra', 'Macho'].map(s => '<button type="button" class="opcion' + (sel.sexo === s ? ' elegida' : '') + '" data-accion="sexo" data-v="' + s + '">' + (s === 'Hembra' ? '♀ Hembra' : '♂ Macho') + '</button>').join('') + '</div></div>' +
        '<div class="campo"><label for="carTernero">Caravana del ternero <span class="opc">(opcional)</span></label><div class="campo-car">' +
        inputCaravana('carTernero', ev.caravanaTernero) + botonTeclado('carTernero') + '</div></div>';
    }
    if (tipo === 'muerte') {
      campos += '<div class="campo"><label for="causa">Causa <span class="opc">(opcional)</span></label><input type="text" id="causa" value="' + esc(ev.causa) + '"></div>';
    }
    if (tipo === 'venta') {
      campos += '<div class="campo"><label for="precio">Precio <span class="opc">(opcional)</span></label><input type="text" inputmode="decimal" id="precio" value="' + esc(ev.precio) + '" placeholder="$"></div>' +
        '<div class="campo"><label for="comprador">Comprador <span class="opc">(opcional)</span></label><input type="text" id="comprador" value="' + esc(ev.comprador) + '"></div>';
    }
    campos += '<div class="campo"><label for="obs">Observaciones <span class="opc">(opcional)</span></label><textarea id="obs">' + esc(ev.obs) + '</textarea></div>';

    return barra('', true) + '<main><h1 class="titulo">' + T.icono + ' ' + (editando ? 'Corregir ' + T.nombre.toLowerCase() : T.titulo) +
      '<br><small>Vaca ' + esc(v.caravana) + '</small></h1>' + campos +
      (editando ? '<button class="btn borde-rojo" data-accion="borrar">🗑 Borrar este registro</button>' : '') +
      '<div class="pie-form"><button class="btn grande verde" data-accion="guardar">✔ ' + (editando ? 'Guardar cambios' : 'Guardar') + '</button></div></main>';
  }

  // ================== Pantalla: Corregir datos de la vaca ==================
  function pantallaEditarVaca(v) {
    let inicial = v.inicial;
    acciones = {
      inicial(b) {
        inicial = b.dataset.v;
        document.querySelectorAll('[data-accion=inicial]').forEach(x => x.classList.toggle('elegida', x === b));
      },
      async guardar() {
        const car = normCar($('#car').value);
        if (!car) return alerta('Falta la caravana', 'Escribí el número de caravana.');
        const otra = vacaPorCaravana(car);
        if (otra && otra.id !== v.id) return alerta('Esa caravana ya existe', 'Ya hay otra vaca con la caravana <b>' + esc(car) + '</b>.');
        if (car !== v.caravana && !(await confirmar('¿Cambiar la caravana?', 'Pasa de <b>' + esc(v.caravana) + '</b> a <b>' + esc(car) + '</b>.', 'Sí, cambiar', 'No'))) return;
        Object.assign(v, { caravana: car, inicial, obs: $('#obs').value.trim(), modificado: new Date().toISOString() });
        if (!persistir()) return;
        aviso('Corregido ✔');
        volver();
      },
      async borrarVaca() {
        const ok = await confirmar('¿Borrar la vaca ' + esc(v.caravana) + '?',
          'Usá esto <b>solo si la cargaste por error</b>.<br><br>Si se murió o se vendió, no la borres: usá los botones <b>Muerte</b> o <b>Venta</b>.',
          'Sí, borrarla', 'No');
        if (!ok) return;
        v.borrado = true;
        v.modificado = new Date().toISOString();
        if (!persistir()) return;
        aviso('Borrada ✔');
        alInicio();
      },
    };
    return barra('', true) + '<main><h1 class="titulo">✏️ Corregir datos de la vaca</h1>' +
      '<div class="campo"><label for="car">Caravana</label><div class="campo-car">' + inputCaravana('car', v.caravana) + botonTeclado('car') + '</div></div>' +
      '<div class="campo"><span class="etq">Cuando se cargó era:</span><div class="opciones">' +
      Object.keys(INICIAL).map(k => '<button type="button" class="opcion' + (k === v.inicial ? ' elegida' : '') + '" data-accion="inicial" data-v="' + k + '">' + INICIAL[k] + '</button>').join('') +
      '</div></div>' +
      '<div class="campo"><label for="obs">Observaciones <span class="opc">(opcional)</span></label><textarea id="obs">' + esc(v.obs) + '</textarea></div>' +
      '<button class="btn borde-rojo" data-accion="borrarVaca">🗑 Borrar esta vaca (cargada por error)</button>' +
      '<div class="pie-form"><button class="btn grande verde" data-accion="guardar">✔ Guardar cambios</button></div></main>';
  }

  // ================== Pantalla: Dadas de baja ==================
  function pantallaBajas() {
    const lista = vacasVigentes().map(v => ({ v, e: estadoVaca(v) })).filter(x => x.e.baja)
      .sort((a, b) => a.e.baja.fecha < b.e.baja.fecha ? 1 : -1);
    return barra('', true) + '<main><h1 class="titulo">Vacas dadas de baja</h1>' +
      '<p class="ayuda">Vendidas o muertas. Sus datos quedan guardados y salen en el Excel.</p>' +
      (lista.length ? '<ul class="lista">' + lista.map(x =>
        '<li><button class="fila baja tono-baja" data-ir="/vaca/' + x.v.id + '"><span class="car">' + esc(x.v.caravana) + '</span>' +
        '<span class="est">' + x.e.principal + '<small>el ' + fmt(x.e.baja.fecha) + '</small></span><span class="flecha">›</span></button></li>').join('') + '</ul>'
        : '<div class="vacio">No hay vacas dadas de baja.</div>') + '</main>';
  }

  // ================== Pantalla: Más opciones ==================
  function pantallaMas() {
    const hayEjemplo = datos.vacas.some(v => v.ejemplo && !v.borrado);
    acciones = {
      exportar: exportarExcel,
      importar: elegirArchivoImportar,
      ejemplo: cargarEjemploConAviso,
      async conectarPegado() {
        const url = ($('#urlSheets').value || '').trim();
        if (await conectarSheets(url)) mostrar();
      },
      async sincronizarAhora() {
        aviso('Copiando…');
        const ok = await sincronizarSheets(true);
        if (ok) aviso('Copiado ✔');
        else alerta('No se pudo copiar', 'Puede ser que no haya internet. Se va a copiar solo cuando vuelva la señal.');
        if (rutaActual === '/mas') mostrar();
      },
      async desconectar() {
        const ok = await confirmar('¿Desconectar Google Sheets?', 'La app deja de copiar los datos a la planilla. Lo que ya está en la planilla no se borra.', 'Sí, desconectar', 'No');
        if (!ok) return;
        guardarConfSheets(null);
        aviso('Desconectado ✔');
        mostrar();
      },
      async borrarEjemplo() {
        const ok = await confirmar('¿Borrar las vacas de ejemplo?', 'Se borran solo las vacas de prueba. Las vacas que cargaste vos no se tocan.', 'Sí, borrarlas', 'No');
        if (!ok) return;
        const ids = new Set(datos.vacas.filter(v => v.ejemplo).map(v => v.id));
        datos.vacas = datos.vacas.filter(v => !ids.has(v.id));
        datos.eventos = datos.eventos.filter(e => !ids.has(e.vacaId));
        if (!persistir()) return;
        aviso('Borradas ✔');
        mostrar();
      },
    };
    return barra('', true) + '<main><h1 class="titulo">Más opciones</h1>' +
      '<button class="btn azul" data-accion="exportar">📤 Exportar a Excel</button>' +
      '<button class="btn" data-accion="importar">📥 Importar Excel</button>' +
      '<p class="ayuda">Importar sirve para recuperar los datos si se pierde o se cambia el celular: elegí el último Excel que exportaste. ' +
      'Solo agrega lo que falta; no borra ni cambia nada de lo que ya está cargado.</p>' +
      seccionSheets() +
      '<h2>Para probar la aplicación</h2>' +
      (hayEjemplo
        ? '<button class="btn borde-rojo" data-accion="borrarEjemplo">🧹 Borrar las vacas de ejemplo</button>' +
          '<p class="ayuda">Hacelo antes de empezar a cargar las vacas de verdad.</p>'
        : '<button class="btn" data-accion="ejemplo">🧪 Cargar vacas de ejemplo</button>') +
      '<h2>Sobre los datos</h2>' +
      '<p class="ayuda">Todo se guarda en este celular, aunque no haya internet. Para no perder nada, exportá a Excel una vez por semana y mandate el archivo por WhatsApp o mail.</p>' +
      '<p class="ayuda">Vacas cargadas: ' + vacasVigentes().length + ' · Registros: ' + datos.eventos.filter(e => !e.borrado).length + '</p>' +
      '<p class="ayuda">Versión 8</p></main>';
  }

  // ================== Campos de cría (El 73, Melo) ==================
  function totalCampo(k) {
    const c = datos.campos[k] || {};
    return catsDe(k).reduce((t, [cat]) => t + (Number(c[cat]) || 0), 0);
  }
  function guardarCantidad(k, cat, n) {
    const ahora = new Date().toISOString();
    const c = Object.assign({}, datos.campos[k] || {}, { id: 'campo-' + k, tipo: 'campo', campo: k, modificado: ahora });
    c[cat] = n;
    datos.campos[k] = c;
    return persistir();
  }
  function pantallaCampo(k) {
    const C = CAMPOS[k];
    const valor = cat => Number((datos.campos[k] || {})[cat]) || 0;
    function refrescar(msg) {
      const tot = $('#totalCampo');
      if (tot) tot.textContent = totalCampo(k);
      const est = $('#estadoCampo');
      if (est) est.textContent = msg || '';
    }
    function cambiar(cat, n) {
      n = Math.max(0, Math.min(100000, Math.round(n)));
      const inp = document.getElementById('c-' + cat);
      if (inp) inp.value = n;
      if (n === valor(cat)) return;
      if (guardarCantidad(k, cat, n)) refrescar('✔ Guardado');
    }
    acciones = {
      alMostrar() {
        document.querySelectorAll('.num-campo').forEach(inp => {
          inp.addEventListener('focus', () => setTimeout(() => inp.select(), 0));
          inp.addEventListener('change', () => {
            const n = parseInt(inp.value.replace(/\D/g, ''), 10);
            if (isNaN(n)) { inp.value = valor(inp.dataset.cat); return; }
            cambiar(inp.dataset.cat, n);
          });
          inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
        });
      },
      sumar(b) { cambiar(b.dataset.cat, valor(b.dataset.cat) + 1); },
      restar(b) { cambiar(b.dataset.cat, valor(b.dataset.cat) - 1); },
    };
    const tarjeta = ([cat, nombre, nota]) =>
      '<div class="tarjeta-campo"><div class="cat-nombre">' + nombre + (nota ? ' <small>(' + nota + ')</small>' : '') + '</div>' +
      '<div class="cat-control">' +
      '<button class="mas-menos" data-accion="restar" data-cat="' + cat + '" aria-label="Uno menos">−</button>' +
      '<input class="num-campo" id="c-' + cat + '" data-cat="' + cat + '" type="text" inputmode="numeric" autocomplete="off" value="' + valor(cat) + '" aria-label="Cantidad de ' + nombre + '">' +
      '<button class="mas-menos" data-accion="sumar" data-cat="' + cat + '" aria-label="Uno más">+</button>' +
      '</div></div>';
    const act = (datos.campos[k] || {}).modificado;
    return barra('', true) + '<main><h1 class="titulo">🌾 ' + C.nombre + '</h1>' +
      '<p class="ayuda">Campo de cría. Acá se anotan solo las cantidades. Tocá <b>+</b> o <b>−</b>, o tocá el número y escribilo. Se guarda solo.</p>' +
      C.cats.map(tarjeta).join('') +
      (C.aparte ? C.aparte.map(a => '<h2>Aparte <small>(' + a[2].toLowerCase() + ')</small></h2>' + tarjeta([a[0], a[1]])).join('') : '') +
      '<div class="total-campo">Total: <b id="totalCampo">' + totalCampo(k) + '</b> animales</div>' +
      '<p class="ayuda" id="estadoCampo">' + (act ? 'Última vez que se cambió: ' + fmt(act.slice(0, 10)) : '') + '</p>' +
      '</main>';
  }
  function tablaCampos() {
    const filas = [];
    for (const k of Object.keys(CAMPOS)) {
      const c = datos.campos[k] || {};
      for (const [cat, nombre] of catsDe(k)) filas.push([CAMPOS[k].nombre, nombre, Number(c[cat]) || 0, c.modificado ? ymd(new Date(c.modificado)) : '']);
    }
    const cols = [{ t: 'Campo', w: 10 }, { t: 'Categoría', w: 14 }, { t: 'Cantidad', w: 10, num: true }, { t: 'Actualizado', w: 13, fecha: true }];
    return { cols, filas };
  }

  // ================== Google Sheets ==================
  const CLAVE_SHEETS = 'tambo.sheets';
  function confSheets() { try { return JSON.parse(localStorage.getItem(CLAVE_SHEETS)) || null; } catch (e) { return null; } }
  function guardarConfSheets(c) { if (c) localStorage.setItem(CLAVE_SHEETS, JSON.stringify(c)); else localStorage.removeItem(CLAVE_SHEETS); }
  const urlSheetsValida = u => /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/.test(u);
  async function llamarSheets(url, cuerpo) {
    const ctrl = window.AbortController ? new AbortController() : null;
    const t = setTimeout(() => ctrl && ctrl.abort(), 90000);
    try {
      // Se manda como texto plano para que Google lo acepte sin pasos extra
      const r = await fetch(url, { method: 'POST', body: JSON.stringify(cuerpo), redirect: 'follow', signal: ctrl ? ctrl.signal : undefined });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || 'La planilla respondió con un error');
      return j;
    } finally { clearTimeout(t); }
  }
  function haceRato(iso) {
    const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'recién';
    if (min < 60) return 'hace ' + min + ' min';
    const h = Math.floor(min / 60);
    if (h < 24) return 'hace ' + h + (h === 1 ? ' hora' : ' horas');
    return haceTexto(diasEntre(ymd(new Date(iso)), hoy()));
  }
  function pendientesSheets(c) {
    const ej = new Set(datos.vacas.filter(v => v.ejemplo).map(v => v.id));
    const nuevo = r => !c.ultimoEnvio || (r.modificado || '') > c.ultimoEnvio;
    return {
      vacas: datos.vacas.filter(v => !v.ejemplo && nuevo(v)),
      eventos: datos.eventos.filter(e => !ej.has(e.vacaId) && nuevo(e)),
      campos: Object.values(datos.campos || {}).filter(nuevo),
    };
  }
  function textoSheets() {
    const c = confSheets();
    if (!c) return '';
    if (sincronizando) return '☁️ Copiando a Google Sheets…';
    const p = pendientesSheets(c);
    const hay = p.vacas.length + p.eventos.length + p.campos.length;
    if (hay && c.ultimoError) return '☁️ Google Sheets: ' + hay + ' cambio(s) sin copiar. Se copian solos cuando haya internet.';
    if (c.ultimoExito) return '☁️ Copiado en Google Sheets ' + haceRato(c.ultimoExito);
    return '☁️ Google Sheets: todavía no se copió';
  }
  function actualizarIndicadorSync() {
    const el = document.getElementById('estadoSheets');
    if (el) el.textContent = textoSheets();
  }
  // Junta lo que llega de la planilla (por si hay otro celular cargando). Gana el cambio más nuevo.
  function fusionar(remVacas, remEventos) {
    let cambios = 0;
    function mezclar(lista, remotos) {
      const pos = new Map(lista.map((r, i) => [r.id, i]));
      for (const r of remotos) {
        if (!r || !r.id) continue;
        const i = pos.get(r.id);
        if (i === undefined) { lista.push(r); pos.set(r.id, lista.length - 1); cambios++; }
        else if ((r.modificado || '') > (lista[i].modificado || '')) { lista[i] = r; cambios++; }
      }
    }
    mezclar(datos.vacas, remVacas);
    for (const r of remEventos) {
      if (!r || r.tipo !== 'campo' || !CAMPOS[r.campo]) continue;
      const loc = datos.campos[r.campo];
      if (!loc || (r.modificado || '') > (loc.modificado || '')) { datos.campos[r.campo] = r; cambios++; }
    }
    mezclar(datos.eventos, remEventos.filter(r => r && r.tipo !== 'campo'));
    cambios += unificarCaravanasRepetidas();
    if (cambios) persistir();
    return cambios;
  }
  // Si dos celulares cargaron la misma caravana por separado, queda una sola vaca con todo el historial.
  function unificarCaravanasRepetidas() {
    const grupos = new Map();
    for (const v of datos.vacas) {
      if (v.borrado) continue;
      if (!grupos.has(v.caravana)) grupos.set(v.caravana, []);
      grupos.get(v.caravana).push(v);
    }
    let cambios = 0;
    const ahora = new Date().toISOString();
    for (const lista of grupos.values()) {
      if (lista.length < 2) continue;
      lista.sort((a, b) => a.creado < b.creado ? -1 : a.creado > b.creado ? 1 : (a.id < b.id ? -1 : 1));
      const queda = lista[0];
      for (const otra of lista.slice(1)) {
        for (const e of datos.eventos) if (e.vacaId === otra.id) { e.vacaId = queda.id; e.modificado = ahora; }
        if (otra.obs && !queda.obs) { queda.obs = otra.obs; queda.modificado = ahora; }
        otra.borrado = true; otra.unificadaCon = queda.id; otra.modificado = ahora;
        cambios++;
      }
    }
    return cambios;
  }
  function tablasParaSheets() {
    const { colVacas, filasVacas, colHist, filasHist } = tablas(true);
    const conv = (cols, filas) => ({
      titulos: cols.map(c => c.t), anchos: cols.map(c => c.w), filas,
      fechas: cols.map((c, i) => c.fecha ? i : -1).filter(i => i >= 0),
      numeros: cols.map((c, i) => c.num ? i : -1).filter(i => i >= 0),
    });
    const tc = tablaCampos();
    return { vacas: conv(colVacas, filasVacas), historial: conv(colHist, filasHist), campos: conv(tc.cols, tc.filas) };
  }
  let sincronizando = false, otraVez = false, timerSync = null;
  function programarSync(ms) {
    if (!confSheets()) return;
    clearTimeout(timerSync);
    timerSync = setTimeout(() => sincronizarSheets(false), ms || 4000);
  }
  async function sincronizarSheets(manual) {
    const c = confSheets();
    if (!c) return false;
    if (sincronizando) { otraVez = true; return false; }
    if (!manual && navigator.onLine === false) return false;
    sincronizando = true;
    actualizarIndicadorSync();
    let recibidos = 0;
    try {
      const marca = new Date().toISOString();
      const env = pendientesSheets(c);
      const r = await llamarSheets(c.url, { accion: 'sincronizar', desde: c.desde || 0, vacas: env.vacas, eventos: env.eventos.concat(env.campos) });
      if (!confSheets() || confSheets().url !== c.url) return false;   // se desconectó mientras tanto
      recibidos = fusionar(r.vacas || [], r.eventos || []);
      if (env.vacas.length || env.eventos.length || env.campos.length || recibidos || !c.planillaOk) {
        await llamarSheets(c.url, Object.assign({ accion: 'planilla' }, tablasParaSheets()));
      }
      const c2 = confSheets();
      if (c2 && c2.url === c.url) {
        Object.assign(c2, { ultimoEnvio: marca, desde: r.ahora, planillaOk: true, ultimoExito: new Date().toISOString(), ultimoError: null });
        guardarConfSheets(c2);
      }
      return true;
    } catch (e) {
      console.warn('Google Sheets:', e);
      const c3 = confSheets();
      if (c3) { c3.ultimoError = String(e && e.message || e); guardarConfSheets(c3); }
      return false;
    } finally {
      sincronizando = false;
      actualizarIndicadorSync();
      if (recibidos) refrescarSiConviene();
      if (otraVez) { otraVez = false; programarSync(1000); }
    }
  }
  // Redibuja la pantalla si llegaron datos nuevos, pero nunca en medio de un formulario.
  function refrescarSiConviene() {
    const enListado = rutaActual === '/' || rutaActual === '/avisos' || rutaActual === '/bajas' || /^\/vaca\/[^/]+$/.test(rutaActual);
    const escribiendo = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (enListado && !escribiendo && $('#modal').hidden) { const y = window.scrollY; mostrar(); window.scrollTo(0, y); }
  }
  async function conectarSheets(url) {
    url = (url || '').trim();
    if (!urlSheetsValida(url)) {
      alerta('Ese link no sirve', 'Tiene que ser el link de la "aplicación web" de la planilla. Empieza con <b>https://script.google.com/</b> y termina en <b>/exec</b>.');
      return false;
    }
    aviso('Conectando…');
    try {
      await llamarSheets(url, { accion: 'probar' });
    } catch (e) {
      alerta('No se pudo conectar', 'Revisá que haya internet y que el link sea el correcto.');
      return false;
    }
    guardarConfSheets({ url, desde: 0, ultimoEnvio: '', planillaOk: false, ultimoExito: null, ultimoError: null });
    aviso('Conectado ✔');
    sincronizarSheets(true);
    return true;
  }
  function seccionSheets() {
    const c = confSheets();
    if (c) {
      return '<h2>☁️ Google Sheets</h2>' +
        '<p class="ayuda" id="estadoSheets">' + textoSheets() + '</p>' +
        '<p class="ayuda">Cada vez que hay internet, la app copia sola los datos a la planilla de Google. Si otro celular está conectado a la misma planilla, los datos se juntan.</p>' +
        '<button class="btn" data-accion="sincronizarAhora">🔄 Copiar ahora</button>' +
        '<button class="link" data-accion="desconectar">Desconectar Google Sheets</button>';
    }
    return '<h2>☁️ Google Sheets</h2>' +
      '<p class="ayuda">Para que los datos se copien solos a una planilla de Google cuando haya internet. ' +
      'Lo más fácil es abrir en este celular el link de conexión que te mandaron por WhatsApp. También podés pegar acá el link de la planilla:</p>' +
      '<div class="campo"><input type="text" id="urlSheets" inputmode="url" autocomplete="off" placeholder="https://script.google.com/…/exec"></div>' +
      '<button class="btn" data-accion="conectarPegado">🔗 Conectar</button>';
  }
  function pantallaConectar(url) {
    acciones = {
      async conectar() { if (await conectarSheets(url)) alInicio(); },
    };
    const ok = urlSheetsValida(url);
    return barra('', true) + '<main><h1 class="titulo">☁️ Conectar con Google Sheets</h1>' +
      (ok
        ? '<p class="ayuda">Desde ahora, cada vez que haya internet, la app va a copiar sola las vacas y su historial a la planilla de Google.</p>' +
          (confSheets() ? '<p class="ayuda"><b>Ojo:</b> ya hay una planilla conectada. Si seguís, se cambia por esta.</p>' : '') +
          '<div class="pie-form"><button class="btn grande verde" data-accion="conectar">✔ Conectar</button></div>'
        : '<div class="vacio">El link de conexión no es válido. Pedí que te lo manden de nuevo.</div>') +
      '</main>';
  }

  // ================== Avisos ==================
  function calcularAvisos() {
    const secar = [], parir = [], vender = [];
    for (const v of vacasVigentes()) {
      const e = estadoVaca(v);
      if (!e.baja && e.malParto) vender.push({ v, e });
      if (e.baja || !e.pre || e.pre.vacia) continue;
      if (e.pre.faltan <= DIAS_AVISO_PARTO) parir.push({ v, e });
      if ((e.ordenio === 'ordene' || e.ordenio === 'nd') && e.pre.faltan <= DIAS_AVISO_SECADO) secar.push({ v, e });
    }
    const orden = (a, b) => a.e.pre.faltan - b.e.pre.faltan || compararCar(a.v.caravana, b.v.caravana);
    vender.sort((a, b) => a.e.malParto.fecha.localeCompare(b.e.malParto.fecha) || compararCar(a.v.caravana, b.v.caravana));
    return { secar: secar.sort(orden), parir: parir.sort(orden), vender };
  }
  function filaAviso(x) {
    const f = x.e.pre.faltan;
    const cuando = f > 0 ? 'faltan ' + f + (f === 1 ? ' día' : ' días') : f === 0 ? '¡es hoy!' : 'ya pasó hace ' + (-f) + (f === -1 ? ' día' : ' días') + ' (revisar)';
    return '<li><button class="fila tono-' + x.e.tono + '" data-ir="/vaca/' + x.v.id + '">' +
      '<span class="car">' + esc(x.v.caravana) + '</span>' +
      '<span class="est">Parto: ' + fmt(x.e.pre.fpp) + '<small>' + cuando + ' · ' + esc(x.e.principal) + '</small></span>' +
      '<span class="flecha">›</span></button></li>';
  }
  function filaMalParto(x) {
    const d = diasEntre(x.e.malParto.fecha, hoy());
    return '<li><button class="fila tono-malparto" data-ir="/vaca/' + x.v.id + '">' +
      '<span class="car">' + esc(x.v.caravana) + '</span>' +
      '<span class="est">Mal parto: ' + fmt(x.e.malParto.fecha) + '<small>' + haceTexto(d) + ' · ' + esc(ORDENIO[x.e.ordenio]) + '</small></span>' +
      '<span class="flecha">›</span></button></li>';
  }
  function pantallaAvisos() {
    const av = calcularAvisos();
    const seccion = (titulo, ayuda, lista, vacio, fila) => '<h2>' + titulo + ' (' + lista.length + ')</h2><p class="ayuda">' + ayuda + '</p>' +
      (lista.length ? '<ul class="lista">' + lista.map(fila || filaAviso).join('') + '</ul>' : '<div class="vacio">' + vacio + '</div>');
    return barra('', true) + '<main><h1 class="titulo">🔔 Avisos</h1>' +
      (av.vender.length ? seccion('⚠️ Mal parto: para vender', 'Vacas que mal parieron. Cuando la vendas, entrá y tocá Venta. Si vuelve a quedar preñada, cargá el tacto y sale de la lista.', av.vender, '', filaMalParto) : '') +
      seccion('🐮 Por parir', 'Vacas a las que les faltan ' + DIAS_AVISO_PARTO + ' días o menos para el parto.', av.parir, 'Ninguna vaca por parir.') +
      seccion('🥛 Hay que secar', 'Vacas en ordeñe a las que les faltan ' + DIAS_AVISO_SECADO + ' días o menos para el parto. Cuando la seques, entrá y tocá Secado.', av.secar, 'No hay vacas para secar.') +
      '<p class="ayuda">Las fechas de parto se calculan con el último tacto. Si una ya parió, cargá la Parición y sale de la lista.</p>' +
      '</main>';
  }

  // ================== Importar Excel ==================
  function elegirArchivoImportar() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsx,.xls,' + MIME_XLSX + ',application/vnd.ms-excel';
    inp.onchange = () => { if (inp.files && inp.files[0]) importarArchivo(inp.files[0]); };
    inp.click();
  }
  const normTxt = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  function leerFecha(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    const t = String(v).trim();
    let m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    let y, mes, dia;
    if (m) { dia = +m[1]; mes = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    else if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +m[1]; mes = +m[2]; dia = +m[3]; }
    else return null;
    const d = new Date(y, mes - 1, dia);
    if (d.getFullYear() !== y || d.getMonth() !== mes - 1 || d.getDate() !== dia) return null;
    return ymd(d);
  }
  function leerNumero(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') return v;
    const n = Number(String(v).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    return isFinite(n) ? n : '';
  }
  // Devuelve las filas de una hoja como objetos, usando los títulos (sin acentos ni mayúsculas) como claves
  function filasDeHoja(ws) {
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const iTit = aoa.slice(0, 10).findIndex(f => f.some(c => normTxt(c) === 'caravana'));
    if (iTit < 0) return null;
    const tit = aoa[iTit].map(normTxt);
    return aoa.slice(iTit + 1).map((f, i) => {
      const o = { _fila: iTit + i + 2 };
      tit.forEach((t, j) => { if (t) o[t] = f[j]; });
      return o;
    }).filter(o => normCar(o.caravana));
  }
  function tipoDeTexto(t) {
    t = normTxt(t);
    if (t.startsWith('gest') || t.startsWith('tacto')) return 'gestacion';
    if (t.startsWith('mal') || t.startsWith('abort')) return 'aborto';
    if (t.startsWith('sec')) return 'secado';
    if (t.startsWith('pari') || t.startsWith('parto')) return 'paricion';
    if (t.startsWith('muer') || t.startsWith('muri')) return 'muerte';
    if (t.startsWith('vent') || t.startsWith('vend')) return 'venta';
    return null;
  }
  function planImportacion(libro) {
    const hoja = nombre => { const n = libro.SheetNames.find(x => normTxt(x) === nombre); return n ? libro.Sheets[n] : null; };
    const wsVacas = hoja('vacas') || (hoja('historial') ? null : libro.Sheets[libro.SheetNames[0]]);
    const wsHist = hoja('historial');
    const filasV = wsVacas ? filasDeHoja(wsVacas) : [];
    const filasH = wsHist ? filasDeHoja(wsHist) : [];
    if (!filasV && !filasH) return null;
    const ahora = new Date().toISOString();
    const plan = { vacasNuevas: [], eventosNuevos: [], vacasEnArchivo: 0, eventosEnArchivo: 0, repetidos: 0, errores: [] };
    const porCaravana = new Map(vacasVigentes().map(v => [v.caravana, v]));
    const vistas = new Set();
    function vacaDe(car, fila) {
      if (porCaravana.has(car)) return porCaravana.get(car);
      let inicial = 'nd';
      const al = normTxt(fila && fila['al cargarla era']);
      if (al.includes('vaquillona') || normTxt(fila && fila['categoria']) === 'vaquillona') inicial = 'vaquillona';
      else if (al.includes('seca') || (!al && normTxt(fila && fila['ordene']) === 'seca')) inicial = 'seca';
      else if (al.includes('ordene') || (!al && normTxt(fila && fila['ordene']) === 'en ordene')) inicial = 'ordene';
      const v = { id: uid(), caravana: car, inicial, obs: String((fila && fila['observaciones']) || '').trim(), creado: ahora, modificado: ahora, importada: true };
      porCaravana.set(car, v);
      plan.vacasNuevas.push(v);
      return v;
    }
    const existentes = new Set(datos.eventos.filter(e => !e.borrado).map(e => e.vacaId + '|' + e.tipo + '|' + e.fecha));
    for (const f of filasV || []) { plan.vacasEnArchivo++; vacaDe(normCar(f.caravana), f); }
    let n = 0;
    for (const f of filasH || []) {
      plan.eventosEnArchivo++;
      const err = msg => plan.errores.push('Historial, fila ' + f._fila + ': ' + msg);
      const tipo = tipoDeTexto(f.evento);
      if (!tipo) { err('no se entiende el evento "' + (f.evento || '') + '"'); continue; }
      const fecha = leerFecha(f.fecha);
      if (!fecha) { err('falta la fecha o no es válida'); continue; }
      const ev = { tipo, fecha, obs: String(f.observaciones || '').trim() };
      if (tipo === 'gestacion') {
        let meses = leerNumero(f['meses (tacto)'] !== undefined ? f['meses (tacto)'] : f.meses);
        if (meses === '') {
          const d = normTxt(f.datos);
          const m = d.match(/(\d+(?:[.,]\d+)?)\s*mes/);
          meses = d.includes('vacia') ? 0 : m ? Number(m[1].replace(',', '.')) : '';
        }
        if (meses === '' || meses < 0 || meses > 10) { err('faltan los meses del tacto'); continue; }
        ev.meses = meses;
      }
      if (tipo === 'paricion') {
        const sx = normTxt(f['sexo ternero']);
        ev.sexo = sx.startsWith('h') ? 'Hembra' : sx.startsWith('m') ? 'Macho' : '';
        ev.caravanaTernero = normCar(f['caravana ternero']);
      }
      if (tipo === 'muerte') ev.causa = String(f.causa || '').trim();
      if (tipo === 'venta') { ev.precio = leerNumero(f.precio); ev.comprador = String(f.comprador || '').trim(); }
      const v = vacaDe(normCar(f.caravana), null);
      const clave = v.id + '|' + tipo + '|' + fecha;
      if (existentes.has(clave) || vistas.has(clave)) { plan.repetidos++; continue; }
      vistas.add(clave);
      n++;
      plan.eventosNuevos.push(Object.assign({ id: uid(), vacaId: v.id }, ev, { creado: ahora.replace('Z', String(n).padStart(5, '0') + 'Z'), modificado: ahora }));
    }
    plan.campos = {};
    const wsCampos = hoja('campos');
    if (wsCampos) {
      for (const f of XLSX.utils.sheet_to_json(wsCampos, { raw: true, defval: '' })) {
        const o = {}; Object.keys(f).forEach(t => { o[normTxt(t)] = f[t]; });
        const k = Object.keys(CAMPOS).find(x => normTxt(CAMPOS[x].nombre) === normTxt(o.campo));
        const cat = k && catsDe(k).find(c => normTxt(c[1]) === normTxt(o.categoria));
        const n = leerNumero(o.cantidad);
        if (!cat || n === '' || (datos.campos[k] && datos.campos[k].modificado)) continue;
        plan.campos[k] = plan.campos[k] || {};
        plan.campos[k][cat[0]] = Math.max(0, Math.round(n));
      }
      // Si el archivo trae un campo todo en cero, no hay nada que importar
      for (const k of Object.keys(plan.campos)) if (!Object.values(plan.campos[k]).some(n => n > 0)) delete plan.campos[k];
    }
    return plan;
  }
  async function importarArchivo(archivo) {
    let plan;
    try {
      await cargarLibreriaExcel();
      const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
      plan = planImportacion(libro);
    } catch (e) {
      console.error(e);
      return alerta('No se pudo leer el archivo', 'Elegí un archivo de Excel (.xlsx), por ejemplo uno que hayas exportado desde esta aplicación.');
    }
    if (!plan) return alerta('Este archivo no sirve', 'No encontré una columna "Caravana". Elegí un Excel exportado desde esta aplicación.');
    const errores = plan.errores.length
      ? '<p><b>⚠️ ' + plan.errores.length + ' fila(s) no se pudieron leer</b> y no se van a cargar:</p><ul>' +
        plan.errores.slice(0, 5).map(t => '<li>' + esc(t) + '</li>').join('') + (plan.errores.length > 5 ? '<li>…</li>' : '') + '</ul>'
      : '';
    const hayCampos = Object.keys(plan.campos || {}).length > 0;
    if (!plan.vacasNuevas.length && !plan.eventosNuevos.length && !hayCampos) {
      return alerta('No hay nada nuevo', 'Todo lo que tiene el archivo ya estaba cargado en este celular.' + errores);
    }
    const ok = await confirmar('¿Importar este Excel?',
      'En el archivo hay ' + plan.vacasEnArchivo + ' vacas y ' + plan.eventosEnArchivo + ' registros.<br><br>' +
      'Se van a agregar <b>' + plan.vacasNuevas.length + ' vacas</b> y <b>' + plan.eventosNuevos.length + ' registros</b>.' +
      (plan.repetidos ? '<br>' + plan.repetidos + ' registros ya estaban y se saltean.' : '') +
      (hayCampos ? '<br>También las cantidades de ' + Object.keys(plan.campos).map(k => CAMPOS[k].nombre).join(' y ') + '.' : '') +
      '<br><br>No se borra ni se cambia nada de lo que ya está cargado.' + errores,
      'Sí, importar', 'No');
    if (!ok) return;
    datos.vacas.push(...plan.vacasNuevas);
    datos.eventos.push(...plan.eventosNuevos);
    const ahoraImp = new Date().toISOString();
    for (const k of Object.keys(plan.campos || {})) {
      datos.campos[k] = Object.assign({ id: 'campo-' + k, tipo: 'campo', campo: k }, plan.campos[k], { modificado: ahoraImp });
    }
    if (!persistir()) return;
    aviso('Importado ✔');
    alInicio();
    setTimeout(mostrar, 50);
  }

  function pantallaNoEncontrada() {
    return barra('', true) + '<main><div class="vacio">No se encontró lo que buscabas.<button class="btn verde" data-accion="inicio">Ir al inicio</button></div></main>' +
      (acciones.inicio = () => alInicio(), '');
  }

  // ================== Avisos y confirmaciones ==================
  let timerAviso = null;
  function aviso(texto) {
    const t = $('#toast');
    t.textContent = texto;
    t.classList.add('ver');
    if (navigator.vibrate) navigator.vibrate(60);
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => t.classList.remove('ver'), 1700);
  }
  let resolverModal = null;
  function abrirModal(html) {
    const m = $('#modal');
    m.innerHTML = '<div class="caja" role="dialog" aria-modal="true">' + html + '</div>';
    m.hidden = false;
    const b = m.querySelector('button');
    if (b) b.focus();
  }
  function cerrarModal(valor) {
    const m = $('#modal');
    if (m) { m.hidden = true; m.innerHTML = ''; }
    if (resolverModal) { const r = resolverModal; resolverModal = null; r(!!valor); }
  }
  function confirmar(titulo, texto, si, no) {
    return new Promise(res => {
      cerrarModal();
      resolverModal = res;
      abrirModal('<h3>' + titulo + '</h3><p>' + texto + '</p>' +
        '<button class="btn grande verde" data-modal="si">' + (si || 'Sí') + '</button>' +
        '<button class="btn" data-modal="no">' + (no || 'No') + '</button>');
    });
  }
  function alerta(titulo, texto, luego) {
    confirmar(titulo, texto, 'Entendido', '').then(() => { if (luego) luego(); });
    const no = document.querySelector('[data-modal=no]');
    if (no) no.remove();
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-modal]');
    if (b) { ev.stopPropagation(); cerrarModal(b.dataset.modal === 'si'); }
    else if (ev.target.id === 'modal') cerrarModal(false);
  }, true);

  // ================== Exportar a Excel ==================
  function cargarLibreriaExcel() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/xlsx.full.min.js';
      s.onload = () => res();
      s.onerror = () => rej(new Error('No se pudo cargar la librería de Excel'));
      document.head.appendChild(s);
    });
  }
  function precargarExcel() { setTimeout(() => cargarLibreriaExcel().catch(() => {}), 800); }

  function serialExcel(s) {
    const [y, m, d] = s.split('-').map(Number);
    return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
  }
  function armarHoja(columnas, filas) {
    const U = XLSX.utils, ws = {};
    columnas.forEach((c, i) => { ws[U.encode_cell({ r: 0, c: i })] = { t: 's', v: c.t }; });
    filas.forEach((fila, r) => fila.forEach((v, i) => {
      if (v === null || v === undefined || v === '') return;
      const ref = U.encode_cell({ r: r + 1, c: i });
      if (columnas[i].fecha) ws[ref] = { t: 'n', v: serialExcel(v), z: 'dd/mm/yyyy' };
      else if (typeof v === 'number') ws[ref] = { t: 'n', v };
      else ws[ref] = { t: 's', v: String(v) };
    }));
    const rango = { s: { r: 0, c: 0 }, e: { r: Math.max(filas.length, 1), c: columnas.length - 1 } };
    ws['!ref'] = U.encode_range(rango);
    ws['!cols'] = columnas.map(c => ({ wch: c.w }));
    ws['!autofilter'] = { ref: U.encode_range(rango) };
    return ws;
  }
  function tablas(sinEjemplo) {
    const vacas = vacasVigentes().filter(v => !(sinEjemplo && v.ejemplo)).map(v => ({ v, e: estadoVaca(v) }))
      .sort((a, b) => (a.e.baja ? 1 : 0) - (b.e.baja ? 1 : 0) || compararCar(a.v.caravana, b.v.caravana));
    const colVacas = [
      { t: 'Caravana', w: 12 }, { t: 'Estado', w: 34 }, { t: 'Categoría', w: 12 }, { t: 'Ordeñe', w: 12 },
      { t: 'Meses de gestación', w: 11, num: true }, { t: 'Fecha probable de parto', w: 14, fecha: true },
      { t: 'Último tacto', w: 13, fecha: true }, { t: 'Último secado', w: 13, fecha: true }, { t: 'Último parto', w: 13, fecha: true },
      { t: 'Cantidad de partos', w: 10, num: true }, { t: 'Dada de baja', w: 8 }, { t: 'Motivo de baja', w: 12 }, { t: 'Fecha de baja', w: 13, fecha: true },
      { t: 'Al cargarla era', w: 16 }, { t: 'Observaciones', w: 40 },
    ];
    const filasVacas = vacas.map(({ v, e }) => {
      const prenada = !e.baja && e.pre && !e.pre.vacia;
      return [
        v.caravana,
        e.principal + (e.secundario && !e.baja ? ' - ' + e.secundario : ''),
        e.categoria,
        e.baja ? '' : (e.ordenio === 'vaquillona' ? '' : ORDENIO[e.ordenio]),
        prenada ? e.pre.meses : '',
        prenada ? e.pre.fpp : '',
        e.tacto ? e.tacto.fecha : '', e.secado ? e.secado.fecha : '', e.parto ? e.parto.fecha : '',
        e.partos,
        e.baja ? 'Sí' : 'No', e.baja ? TIPOS[e.baja.tipo].nombre : '', e.baja ? e.baja.fecha : '',
        INICIAL_TXT[v.inicial] || '', v.obs || '',
      ];
    });
    const colHist = [
      { t: 'Caravana', w: 12 }, { t: 'Evento', w: 12 }, { t: 'Fecha', w: 13, fecha: true }, { t: 'Datos', w: 38 }, { t: 'Observaciones', w: 40 },
      { t: 'Meses (tacto)', w: 9, num: true }, { t: 'Sexo ternero', w: 10 }, { t: 'Caravana ternero', w: 12 },
      { t: 'Causa', w: 20 }, { t: 'Precio', w: 12, num: true }, { t: 'Comprador', w: 20 },
    ];
    const filasHist = [];
    for (const { v } of vacas) {
      for (const ev of eventosDe(v.id)) {
        filasHist.push([
          v.caravana, TIPOS[ev.tipo].nombre, ev.fecha, detalleEvento(ev), ev.obs || '',
          ev.tipo === 'gestacion' ? Number(ev.meses) || 0 : '',
          ev.sexo || '', ev.caravanaTernero || '', ev.causa || '',
          ev.precio === '' || ev.precio == null ? '' : Number(ev.precio), ev.comprador || '',
        ]);
      }
    }
    return { colVacas, filasVacas, colHist, filasHist };
  }
  function armarLibro() {
    const { colVacas, filasVacas, colHist, filasHist } = tablas(false);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, armarHoja(colVacas, filasVacas), 'Vacas');
    XLSX.utils.book_append_sheet(wb, armarHoja(colHist, filasHist), 'Historial');
    const tc = tablaCampos();
    XLSX.utils.book_append_sheet(wb, armarHoja(tc.cols, tc.filas), 'Campos');
    wb.Props = { Title: 'Tambo', CreatedDate: new Date() };
    return wb;
  }

  async function exportarExcel() {
    if (!vacasVigentes().length) return alerta('No hay vacas', 'Todavía no cargaste ninguna vaca.');
    try {
      await cargarLibreriaExcel();
    } catch (e) {
      return alerta('No se pudo exportar', 'Cerrá la aplicación, volvé a abrirla y probá de nuevo.');
    }
    const nombre = 'Tambo_' + hoy() + '.xlsx';
    const datosArchivo = XLSX.write(armarLibro(), { bookType: 'xlsx', type: 'array', compression: true });
    const blob = new Blob([datosArchivo], { type: MIME_XLSX });
    let archivo = null;
    try { archivo = new File([blob], nombre, { type: MIME_XLSX }); } catch (e) { /* navegadores viejos */ }

    if (archivo && navigator.canShare && navigator.canShare({ files: [archivo] })) {
      try {
        await navigator.share({ files: [archivo], title: nombre });
        marcarExportado();
        aviso('Compartido ✔');
        return;
      } catch (e) {
        if (e.name === 'AbortError') {
          const ok = await confirmar('No se compartió', '¿Querés guardar el Excel en el celular?', 'Sí, guardarlo', 'No');
          if (!ok) return;
        }
      }
    }
    descargar(blob, nombre);
    marcarExportado();
    abrirModal('<h3>✔ Excel listo</h3><p>Se guardó en la carpeta <b>Descargas</b> del celular con el nombre:<br><b>' + nombre + '</b></p>' +
      '<p><b>Para mandarlo por WhatsApp:</b></p><ol><li>Abrí WhatsApp y entrá al chat.</li><li>Tocá el 📎 (clip) y después <b>Documento</b>.</li><li>Elegí <b>' + nombre + '</b>.</li></ol>' +
      '<button class="btn grande verde" data-modal="si">Entendido</button>');
  }
  function marcarExportado() {
    datos.ultimaExportacion = new Date().toISOString();
    persistir();
    if (rutaActual === '/') { const y = window.scrollY; mostrar(); window.scrollTo(0, y); }
  }
  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ================== Vacas de ejemplo ==================
  function cargarEjemploConAviso() {
    if (datos.vacas.some(v => v.ejemplo && !v.borrado)) return alerta('Ya están cargadas', 'Las vacas de ejemplo ya están en la lista.');
    cargarEjemplo();
    aviso('Vacas de ejemplo cargadas ✔');
    alInicio();
    setTimeout(mostrar, 50);
  }
  function cargarEjemplo() {
    let semilla = 12345;
    const azar = () => { semilla = (semilla * 16807) % 2147483647; return (semilla - 1) / 2147483646; };
    const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
    const H = hoy();
    const ahora = new Date().toISOString();
    const vacas = [], eventos = [];
    let n = 0;
    const evento = (vacaId, tipo, fecha, extra) => {
      if (fecha > H) return;
      n++;
      eventos.push(Object.assign({ id: uid(), vacaId, tipo, fecha, obs: '', creado: ahora.replace('Z', String(n).padStart(4, '0') + 'Z'), modificado: ahora }, extra || {}));
    };
    const ternero = () => {
      const sexo = azar() < 0.5 ? 'Hembra' : 'Macho';
      return { sexo, caravanaTernero: sexo === 'Hembra' && azar() < 0.6 ? 'T' + entre(100, 999) : '' };
    };
    // Cada vaca: caravana, cómo se cargó, partos anteriores, días que faltan para el parto (null = no preñada)
    const plantillas = [
      ['101', 'ordene', 2, 5, { seca: true }], ['102', 'ordene', 3, 12, { seca: true }], ['103', 'ordene', 1, 25, { seca: true }],
      ['104', 'ordene', 2, 40], ['105', 'ordene', 4, 55], ['106', 'ordene', 1, 70], ['107', 'ordene', 2, 95],
      ['108', 'ordene', 3, 120], ['109', 'ordene', 1, 150], ['110', 'ordene', 2, 180], ['111', 'ordene', 5, 205],
      ['112', 'ordene', 2, 230], ['113', 'ordene', 1, null, { dpp: 30 }], ['114', 'ordene', 2, null, { dpp: 65 }],
      ['115', 'ordene', 3, null, { dpp: 160, vacia: true }], ['116', 'ordene', 1, 160], ['117', 'seca', 0, 30, { seca: true }],
      ['118', 'ordene', 2, 8, { obs: 'Pezón trasero izquierdo ciego' }], ['119', 'ordene', 1, 45], ['120', 'ordene', 2, null, { dpp: 12 }],
      ['121', 'vaquillona', 0, 100], ['122', 'vaquillona', 0, 20], ['123', 'vaquillona', 0, null], ['124', 'vaquillona', 0, 190],
      ['A12', 'ordene', 3, 135], ['B7', 'ordene', 2, null, { dpp: 210, vacia: true }], ['1305', 'ordene', 1, 58],
      ['1306', 'ordene', 0, null], ['127', 'ordene', 2, null, { dpp: 200, malparto: 6 }], ['125', 'ordene', 2, null, { venta: true }], ['126', 'ordene', 4, null, { muerte: true }],
    ];
    for (const [car, inicial, partosPrevios, faltan, op] of plantillas) {
      const o = op || {};
      const v = { id: uid(), caravana: car, inicial, obs: o.obs || '', creado: ahora, modificado: ahora, ejemplo: true };
      vacas.push(v);
      // Fecha del último parto
      let ultimoParto = null, concepcion = null;
      if (faltan != null) {
        concepcion = sumarDias(H, faltan - DIAS_GESTACION);
        if (partosPrevios > 0) ultimoParto = sumarDias(concepcion, -entre(60, 110));
      } else if (partosPrevios > 0) {
        ultimoParto = sumarDias(H, -(o.dpp || entre(60, 200)));
      }
      // Historia de partos anteriores (cada uno con tacto y secado)
      if (ultimoParto) {
        for (let k = partosPrevios - 1; k >= 0; k--) {
          const p = sumarDias(ultimoParto, -k * entre(365, 395));
          evento(v.id, 'gestacion', sumarDias(p, -entre(180, 200)), { meses: 3 });
          if (k < partosPrevios - 1 || inicial !== 'vaquillona') evento(v.id, 'secado', sumarDias(p, -entre(55, 65)));
          evento(v.id, 'paricion', p, ternero());
        }
      }
      // Preñez actual
      if (concepcion) {
        // Tacto en una fecha que dé meses justos, así el parto calculado coincide con el buscado
        const meses = mesesEntre(concepcion, sumarDias(H, -entre(3, 25)));
        if (meses >= 1) {
          evento(v.id, 'gestacion', sumarMeses(concepcion, meses), { meses });
          if (o.seca) evento(v.id, 'secado', sumarDias(H, -Math.max(1, 60 - faltan - entre(0, 5))));
        }
      }
      if (o.vacia) evento(v.id, 'gestacion', sumarDias(H, -entre(5, 20)), { meses: 0, obs: 'Revisar con el veterinario' });
      if (o.malparto) {
        evento(v.id, 'gestacion', sumarDias(H, -(o.malparto + 50)), { meses: 2 });
        evento(v.id, 'aborto', sumarDias(H, -o.malparto), { obs: 'Perdió el ternero de 4 meses' });
      }
      if (o.venta) evento(v.id, 'venta', sumarDias(H, -45), { precio: 850000, comprador: 'Remate feria', obs: 'Baja producción' });
      if (o.muerte) evento(v.id, 'muerte', sumarDias(H, -20), { causa: 'Neumonía' });
    }
    datos.vacas.push(...vacas);
    datos.eventos.push(...eventos);
    persistir();
  }

  // ================== Inicio ==================
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn(e)));
  }
  if (!history.state) history.replaceState({ d: 0 }, '', location.hash || '#/');
  mostrar();
  if (confSheets()) programarSync(2500);
  window.addEventListener('online', () => programarSync(1500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') programarSync(1500); });
  setInterval(() => { if (confSheets() && document.visibilityState === 'visible') programarSync(100); }, 5 * 60 * 1000);
  setInterval(actualizarIndicadorSync, 60 * 1000);

  // Para pruebas automáticas
  window.__tambo = { datos: () => datos, estadoVaca, armarLibro, cargarLibreriaExcel, calcularAvisos, sincronizarSheets, confSheets };
})();
