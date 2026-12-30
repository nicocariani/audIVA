// node --test tests/*.test.js   (datos inventados)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../mi-track/Calculo.html'), 'utf8').replace(/<\/?script>/g, '');
const M = vm.runInNewContext(src + ';({ESCALA_PERSONAS,ESCALA_SOCIEDADES,impuesto,periodosEjercicio,calcularAnual,simularHonorarios,buscarOptimo,conciliar,resumirComprobantes,aNumero})', { Date });
const cerca = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('escalas: montos fijos publicados', () => {
  const p = b => M.impuesto(b, M.ESCALA_PERSONAS);
  cerca(p(2336953.69), 116847.68); cerca(p(2336953.69 * 2), 327173.52);
  cerca(p(47323312.22), 9809363.10); cerca(p(70984968.25), 17144476.49);
  const s = M.ESCALA_SOCIEDADES;
  cerca(M.impuesto(133514185.74, s[2026]), 33378546.43); cerca(M.impuesto(1335141857.38, s[2026]), 393866847.93);
  cerca(M.impuesto(1016795752.62, s[2025]), 299954747.02);
});

test('ejercicio con cierre en junio cruza el año', () => {
  const p = M.periodosEjercicio(2027, 6);
  assert.equal(p[0], '202607'); assert.equal(p[11], '202706'); assert.equal(p.length, 12);
  assert.equal(M.periodosEjercicio(2026, 12)[0], '202601');
});

const cli = { cliente: 'X', tipo: 'SRL', mesCierre: 12 };
const mes = (periodo, v, c, g) => ({ cliente: 'X', periodo, ventasTotal: v * 1.21, ventasNeto: v, comprasTotal: c * 1.21, comprasNeto: c, sueldos: g });

test('anual: no suma meses incompletos y proyecta con el promedio', () => {
  const ms = [mes('202601', 1000, 400, 100), mes('202602', 1000, 600, 100), { ...mes('202603', 9999, 0, 0), comprasTotal: null }];
  const a = M.calcularAnual(cli, 2026, ms, null, false);
  assert.equal(a.cargados, 2); assert.equal(a.faltan.length, 10);
  cerca(a.contable, 800, .01); cerca(M.calcularAnual(cli, 2026, ms, null, true).contable, 4800, .01);
});

test('quebranto no genera pérdida extra', () => {
  const a = M.calcularAnual(cli, 2026, [mes('202601', 1000, 400, 0)], { quebrantos: 5000 }, false);
  assert.equal(a.imponible, 0); assert.equal(a.impuesto, 0);
});

const base = { modo: 'cargo', personas: 1, otrasRentas: 0, costoExtra: 0, monotributo: false, retira: false };
const an = r => M.calcularAnual(cli, 2026, [mes('202601', r, 0, 0)], null, false);

test('honorario por cargo: cumple la ecuación del tope', () => {
  const s = M.simularHonorarios(an(100e6), base, 90e6);
  cerca(s.deducible, .25 * (100e6 - s.impuestoCon));   // cierre circular
  cerca(s.deducible, 20e6);                            // a mano: .25(75+.25D) = 18,75/(1-.0625)
  cerca(s.ahorro, 5e6);
});

test('dentro del tope: ahorro = 25% y persona paga por escala', () => {
  const s = M.simularHonorarios(an(100e6), base, 10e6);
  assert.equal(s.deducible, 10e6); cerca(s.ahorro, 2.5e6);
  cerca(s.neto, 2.5e6 - M.impuesto(10e6, M.ESCALA_PERSONAS));
});

test('quien ya está en 35% no conviene; con pérdida tampoco', () => {
  assert.equal(M.buscarOptimo(an(100e6), { ...base, otrasRentas: 80e6 }).mejor.h, 0);
  assert.equal(M.buscarOptimo(an(-5e6), base).mejor, null);
});

const cab = ['Fecha', 'Tipo', 'Tipo Cambio', 'Tipo Doc. Receptor', 'Otros Tributos', 'IVA', 'Imp. Total'];
test('comprobantes: reparte por mes, resta NC, convierte moneda', () => {
  const r = M.resumirComprobantes([['Mis Comprobantes Emitidos - CUIT 0'], cab,
    ['05/01/2026', '1 - Factura A', 1, 80, 0, 210, 1210],
    ['20/01/2026', '3 - Nota de Crédito A', 1, 80, 0, 21, 121],
    ['01/03/2026', '1 - Factura A', 1000, 80, 0, 21, 121],
  ], 'V');
  assert.equal(r.cantidad, 3);
  // JSON: los arrays vienen de otro contexto de vm
  assert.equal(JSON.stringify(r.meses.map(m => [m.periodo, m.ventasTotal, m.ventasNeto])),
    '[["202601",1089,900],["202602",0,0],["202603",121000,100000]]');
});
test('compras: percepciones fuera del costo; B sin crédito', () => {
  const r = M.resumirComprobantes([['Recibidos'], cab, ['2026-01-05', '1', 1, 80, 30, 210, 1240], ['2026-01-05', '6', 1, 80, 0, 21, 121]], 'C');
  assert.equal(r.meses[0].comprasNeto, 1121);
});
test('rechaza el archivo cruzado y lee importes argentinos', () => {
  assert.throws(() => M.resumirComprobantes([['Mis Comprobantes Recibidos'], cab, []], 'V'), /recibidos/);
  assert.equal(M.aNumero('1.234,56'), 1234.56); assert.equal(M.aNumero('1234.56'), 1234.56); assert.equal(M.aNumero('1.234.567'), 1234567);
});

const cabLibro = ['Fecha de Emisi\ufffdn', 'Tipo de Comprobante', 'Importe Total', 'Tipo de Cambio', 'Cr\ufffddito Fiscal Computable',
  'Importe de Per. o Pagos a Cta. de Otros Imp. Nac.', 'Importe de Percepciones de Ingresos Brutos', 'Importe de Impuestos Municipales',
  'Importe de Percepciones o Pagos a Cuenta de IVA', 'Importe de Impuestos Internos', 'Importe Otros Tributos', 'Total IVA'];
test('Libro IVA: percepciones no son costo; internos y municipales sí', () => {
  const r = M.resumirComprobantes([cabLibro,
    ['2026-01-05', '1', '1361,00', '1,00', '210,00', '10,00', '20,00', '5,00', '30,00', '80,00', '6,00', '210,00'],
    // NC con importes ya negativos
    ['2026-01-06', '3', '-123,00', '1,00', '-21,00', '0', '-2,00', '0', '0', '0', '0', '-21,00']], 'C');
  assert.equal(r.meses[0].comprasTotal, 1238);
  assert.equal(r.meses[0].comprasNeto, 991); // 1000 + 5 + 80 + 6 − 100
});
test('Libro IVA: el IVA no computable es costo', () => {
  const r = M.resumirComprobantes([cabLibro, ['2026-01-05', '1', '1210', '1', '105', '0', '0', '0', '0', '0', '0', '210']], 'C');
  assert.equal(r.meses[0].comprasNeto, 1105);
});

test('control: va del neto gravado de ARCA al total, sin diferencia', () => {
  const cab = [...cabLibro, 'Importe No Gravado', 'Importe Exento', 'Total Neto Gravado', 'Importe IVA 21%'];
  const r = M.resumirComprobantes([cab,
    ['2026-01-05', '1', '1351', '1', '210', '10', '20', '5', '0', '80', '6', '210', '15', '5', '1000', '210'],
    ['2026-01-06', '3', '-121', '1', '-21', '0', '0', '0', '0', '0', '0', '-21', '0', '0', '-100', '-21'],
    ['2026-01-07', '11', '500', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0']], 'C').meses[0];
  assert.equal(r.detalleC.gravado, 1000); assert.equal(r.detalleC.iva, 210); assert.equal(r.detalleC.aCuenta, 30);
  assert.equal(JSON.stringify(M.conciliar(r.detalleC, r.comprasNeto, 'C')),
    '[["Notas de crédito (1)",-100],["No gravado y exento",20],["Facturas B y C (sin crédito fiscal)",500],["Impuestos internos, municipales y otros",91]]');
});
