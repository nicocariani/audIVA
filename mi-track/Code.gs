// ============================================================
//  Code.gs — Mi Track: anual por cliente y simulador de honorarios
//
//  App personal e independiente. Guarda en su propia planilla,
//  que se crea sola la primera vez.
//  Sin contraseñas: el acceso lo limita Google ("Solo yo").
// ============================================================

const HOJAS = {
  Clientes: ['cliente', 'tipo', 'mesCierre'],
  // null en ventas/compras = todavía no cargado (distinto de cero)
  Meses: ['cliente', 'periodo', 'ventasTotal', 'ventasNeto', 'comprasTotal', 'comprasNeto',
          'sueldos', 'cargas', 'iibb', 'tasas', 'otros', 'origen', 'actualizado',
          'detalleV', 'detalleC'], // JSON con el desglose para controlar contra ARCA
  Ajustes: ['cliente', 'ejercicio', 'existencias', 'amortizaciones', 'intereses',
            'otrosResultados', 'ajusteImpositivo', 'quebrantos'],
};
const TIPOS = ['SRL', 'SA', 'SAS', 'SH', 'Persona humana'];
const CAMPOS_MES = HOJAS.Meses.slice(2, 11);

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Mi Track')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(nombre) {
  return HtmlService.createHtmlOutputFromFile(nombre).getContent();
}

// ── Planilla propia ─────────────────────────────────────────

function _planilla_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PLANILLA_ID');
  if (id) {
    const ss = SpreadsheetApp.openById(id);
    // Planillas creadas antes de sumar columnas: completa los encabezados
    const sh = ss.getSheetByName('Meses'), n = HOJAS.Meses.length;
    if (sh.getRange(1, n, 1, 1).getValues()[0][0] !== HOJAS.Meses[n - 1]) {
      sh.getRange(1, 1, 1, n).setValues([HOJAS.Meses]);
    }
    return ss;
  }
  const ss = SpreadsheetApp.create('Mi Track - Datos');
  Object.keys(HOJAS).forEach(n => {
    ss.insertSheet(n).getRange(1, 1, 1, HOJAS[n].length).setValues([HOJAS[n]]);
  });
  ss.deleteSheet(ss.getSheets()[0]);
  props.setProperty('PLANILLA_ID', ss.getId());
  return ss;
}

function _leer_(ss, nombre) {
  const sh = ss.getSheetByName(nombre);
  const n = sh.getLastRow();
  if (n < 2) return [];
  const cols = HOJAS[nombre];
  return sh.getRange(2, 1, n - 1, cols.length).getValues()
    .map((fila, i) => {
      const o = { _fila: i + 2 };
      cols.forEach((c, j) => {
        const v = fila[j];
        o[c] = v instanceof Date ? v.toISOString() : (v === '' ? null : v);
      });
      if ('periodo' in o) o.periodo = String(o.periodo);
      ['detalleV', 'detalleC'].forEach(k => { if (o[k]) o[k] = JSON.parse(o[k]); });
      o.cliente = String(o.cliente === null ? '' : o.cliente);
      return o;
    })
    .filter(o => o.cliente);
}

/** Actualiza la fila con la misma clave o la agrega. Nunca duplica. */
function _guardar_(ss, nombre, claves, objetos) {
  const sh = ss.getSheetByName(nombre);
  const clave = o => claves.map(k => String(o[k]).trim().toLowerCase()).join('|');
  const existentes = {};
  _leer_(ss, nombre).forEach(o => { existentes[clave(o)] = o; });
  objetos.forEach(o => {
    const previo = existentes[clave(o)];
    const final = Object.assign({}, previo, o);
    const fila = HOJAS[nombre].map(c => final[c] === undefined || final[c] === null ? ''
      : typeof final[c] === 'object' ? JSON.stringify(final[c]) : final[c]);
    const nro = previo ? previo._fila : sh.getLastRow() + 1;
    sh.getRange(nro, 1, 1, fila.length).setValues([fila]);
    existentes[clave(o)] = Object.assign(final, { _fila: nro });
  });
}

function _conBloqueo_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    fn(_planilla_());
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return obtenerTodo();
}

function _numero_(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!isFinite(n)) throw new Error('Hay un importe inválido: ' + v);
  return n;
}

function _exigirCliente_(ss, nombre) {
  const c = _leer_(ss, 'Clientes').find(x => x.cliente === nombre);
  if (!c) throw new Error('No existe el cliente "' + nombre + '".');
}

// ── API para la pantalla ────────────────────────────────────

function obtenerTodo() {
  const ss = _planilla_();
  return {
    clientes: _leer_(ss, 'Clientes'),
    meses: _leer_(ss, 'Meses'),
    ajustes: _leer_(ss, 'Ajustes'),
    planillaUrl: ss.getUrl(),
  };
}

function guardarCliente(c) {
  const nombre = String(c.cliente || '').trim().replace(/\s+/g, ' ');
  const mes = Number(c.mesCierre);
  if (!nombre) throw new Error('Falta el nombre del cliente.');
  if (/^[=+\-@]/.test(nombre)) throw new Error('El nombre no puede empezar con =, +, - o @.');
  if (TIPOS.indexOf(c.tipo) < 0) throw new Error('Tipo de cliente inválido.');
  if (!(mes >= 1 && mes <= 12)) throw new Error('Mes de cierre inválido.');
  return _conBloqueo_(ss => {
    const previo = _leer_(ss, 'Clientes').find(x => x.cliente.toLowerCase() === nombre.toLowerCase());
    _guardar_(ss, 'Clientes', ['cliente'],
      [{ cliente: previo ? previo.cliente : nombre, tipo: c.tipo, mesCierre: mes }]);
  });
}

/** Guarda solo los campos recibidos; lo demás del mes queda como estaba. */
function guardarMeses(cliente, meses) {
  return _conBloqueo_(ss => {
    _exigirCliente_(ss, cliente);
    _guardar_(ss, 'Meses', ['cliente', 'periodo'], meses.map(m => {
      if (!/^20\d\d(0[1-9]|1[0-2])$/.test(m.periodo)) throw new Error('Período inválido: ' + m.periodo);
      const o = { cliente: cliente, periodo: m.periodo, actualizado: new Date().toISOString() };
      CAMPOS_MES.forEach(k => { if (k in m) o[k] = _numero_(m[k]); });
      ['detalleV', 'detalleC'].forEach(k => { if (m[k]) o[k] = JSON.stringify(m[k]); });
      if (m.origen) o.origen = String(m.origen);
      return o;
    }));
  });
}

function guardarAjustes(cliente, ejercicio, a) {
  return _conBloqueo_(ss => {
    _exigirCliente_(ss, cliente);
    const o = { cliente: cliente, ejercicio: Number(ejercicio) };
    HOJAS.Ajustes.slice(2).forEach(k => { o[k] = _numero_(a[k]) || 0; });
    _guardar_(ss, 'Ajustes', ['cliente', 'ejercicio'], [o]);
  });
}
