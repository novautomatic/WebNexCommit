// Períodos de la pestaña Derivaciones. La auditoría va por ciclos de 20 a 20: se audita desde la
// auditoría anterior hasta hoy. Todas las fechas son días de calendario de Chile (AAAA-MM-DD) y el
// back las toma en hora de Chile, con ambos días incluidos (`desde` / `hasta` de /nexcommit/derivaciones).
const DIA_CICLO = 20;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const pad = (n) => String(n).padStart(2, '0');
const aFecha = (a, m, d) => `${a}-${pad(m)}-${pad(d)}`;

// Hoy en Chile, no en la hora del computador.
export function hoyChile(ahora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(ahora).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Suma (o resta) meses a una fecha AAAA-MM-DD llevando el día a `dia` (20 por defecto).
function mover(fecha, meses, dia = DIA_CICLO) {
  const [a, m] = fecha.split('-').map(Number);
  const t = a * 12 + (m - 1) + meses;
  return aFecha(Math.floor(t / 12), (t % 12) + 1, dia);
}

// El 20 más reciente que ya llegó (hoy mismo si hoy es 20).
export function inicioCiclo(hoy) {
  const d = Number(hoy.slice(8, 10));
  return d >= DIA_CICLO ? mover(hoy, 0) : mover(hoy, -1);
}

function diaAnterior(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
}

function haceDias(fecha, n) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - n)).toISOString().slice(0, 10);
}

export function etiquetaFecha(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}

// Atajos, con las fechas calculadas para `hoy`. `desde` / `hasta` vacíos = sin límite por ese lado.
export function atajosPeriodo(hoy = hoyChile()) {
  const actual = inicioCiclo(hoy);
  const anterior = mover(actual, -1);
  return [
    { id: 'anterior_y_actual', label: 'Ciclo anterior + en curso', desde: anterior, hasta: '',
      ayuda: `Desde el ${etiquetaFecha(anterior)} hasta hoy: lo que se audita ahora` },
    { id: 'en_curso', label: 'Ciclo en curso', desde: actual, hasta: '',
      ayuda: `Desde el ${etiquetaFecha(actual)} hasta hoy` },
    { id: 'anterior', label: 'Ciclo anterior', desde: anterior, hasta: diaAnterior(actual),
      ayuda: `Del ${etiquetaFecha(anterior)} al ${etiquetaFecha(diaAnterior(actual))}` },
    { id: '30d', label: 'Últimos 30 días', desde: haceDias(hoy, 30), hasta: '' },
    { id: 'todo', label: 'Todo el historial', desde: '', hasta: '' },
  ];
}

export const PERIODO_POR_DEFECTO = 'anterior_y_actual';

// «20 nov 2026 → hoy», «todo el historial»…
export function describirPeriodo({ desde, hasta }) {
  if (!desde && !hasta) return 'todo el historial';
  const ini = desde ? `desde el ${etiquetaFecha(desde)}` : 'hasta';
  if (!hasta) return `${ini} hasta hoy`;
  return desde ? `del ${etiquetaFecha(desde)} al ${etiquetaFecha(hasta)}` : `hasta el ${etiquetaFecha(hasta)}`;
}

// ¿El rango es coherente? (los dos días existen y desde no pasa de hasta). Devuelve un texto de error o null.
export function errorDePeriodo({ desde, hasta }) {
  const ok = (f) => !f || (/^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`)));
  if (!ok(desde) || !ok(hasta)) return 'Elige fechas válidas.';
  if (desde && hasta && desde > hasta) return '«Desde» no puede ser posterior a «Hasta».';
  return null;
}
