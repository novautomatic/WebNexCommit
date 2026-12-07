// Utilidades del panel → Cobros. Los montos en la base son NETOS; IVA y total
// los calcula Postgres (columnas `iva` y `total`), con la misma regla que aquí:
// IVA 19 % solo en la modalidad «directo».
export const IVA = 0.19;
export const MODALIDADES = {
  directo: { label: 'Pago directo', detalle: 'A la empresa: neto + IVA, transferencia a la cuenta de la empresa' },
  indirecto: { label: 'Pago indirecto', detalle: 'Sin IVA, transferencia a la cuenta de un socio' },
};
export const nombreCuenta = (cuentas, id) => cuentas?.find((c) => c.id === id)?.nombre || 'socio';
export const ULTIMO_DIA = 31;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const pesos = (n) => `$${Math.round(Number(n || 0)).toLocaleString('es-CL')}`;
export const soloNumero = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;
export const conIva = (neto, modalidad = 'directo') => neto + (modalidad === 'directo' ? Math.round(neto * IVA) : 0);
export const hoySantiago = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
export const periodoDe = (iso) => iso.slice(0, 7);
export const nombreMes = (periodo) => {
  if (!periodo) return '';
  const [a, m] = periodo.split('-').map(Number);
  return `${MESES[m - 1]} ${a}`;
};
export const moverMes = (periodo, n) => {
  const [a, m] = periodo.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const fechaCorta = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '—');
export const sumarDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const diasEntre = (desde, hasta) => Math.round((new Date(`${hasta}T12:00:00Z`) - new Date(`${desde}T12:00:00Z`)) / 86_400_000);
// Misma regla que public.cobro_fecha(): el día pedido o el último del mes.
export const fechaDelMes = (periodo, dia) => {
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${periodo}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
};
export const textoDia = (dia) => (dia >= ULTIMO_DIA ? 'el último día del mes' : `el día ${dia}`);

export const nombreCliente = (clientes, id) => {
  const c = clientes.find((x) => x.id === id);
  return c ? (c.empresa?.trim() || c.nombre) : 'Cliente';
};

export const saldo = (c) => Math.max(0, (c.total || 0) - (c.pagado || 0));
// Cobro abierto = se puede (o se podrá) abonar.
export const abierto = (c) => ['por_cobrar', 'esperando_hito'].includes(c.estado) && saldo(c) > 0;
export const vencido = (c, hoy) => c.estado === 'por_cobrar' && saldo(c) > 0 && c.vence_el && c.vence_el < hoy;
export const exigible = (c, hoy) => c.estado === 'por_cobrar' && saldo(c) > 0 && c.fecha_cobro && c.fecha_cobro <= hoy;

// Estado que se muestra (el de la base + abonado / vencido / por llegar).
export function estadoVisible(c, hoy) {
  if (c.estado === 'anulado') return { label: 'Anulado', color: '#9aafc3' };
  if (c.estado === 'pagado') return { label: 'Pagado', color: '#22c55e' };
  if (c.estado === 'esperando_hito') return { label: 'Esperando hito', color: '#a78bfa' };
  if (vencido(c, hoy)) return { label: `Vencido hace ${diasEntre(c.vence_el, hoy)} d`, color: '#f87171' };
  if (c.fecha_cobro > hoy) return { label: 'Por llegar', color: '#67c8f3' };
  if (c.pagado > 0) return { label: 'Abonado', color: '#facc15' };
  return { label: 'Por cobrar', color: '#f59e0b' };
}

// Deuda por cliente (lo exigible: ya llegó su fecha), los más vencidos primero.
export function deudores(cobros, hoy) {
  const m = new Map();
  for (const c of cobros) {
    if (!exigible(c, hoy)) continue;
    const d = m.get(c.cliente_id) || { cliente_id: c.cliente_id, deuda: 0, vencida: 0, mora: 0, cobros: 0 };
    d.deuda += saldo(c);
    d.cobros += 1;
    if (vencido(c, hoy)) {
      d.vencida += saldo(c);
      d.mora = Math.max(d.mora, diasEntre(c.vence_el, hoy));
    }
    m.set(c.cliente_id, d);
  }
  return [...m.values()].sort((a, b) => b.vencida - a.vencida || b.deuda - a.deuda);
}

export const ESTADO_CORREO = {
  por_aprobar: { label: 'Correo por aprobar', color: '#f59e0b' },
  enviando: { label: 'Enviando…', color: '#67c8f3' },
  enviado: { label: 'Correo enviado', color: '#22c55e' },
  error: { label: 'Correo con error', color: '#f87171' },
  descartado: { label: 'Correo descartado', color: '#9aafc3' },
};

export const MEDIOS = { transferencia: 'Transferencia', efectivo: 'Efectivo', tarjeta: 'Tarjeta', otro: 'Otro' };

// Reparte `monto` entre los cobros abiertos, del más antiguo al más nuevo.
export function repartir(monto, cobros) {
  let resto = monto;
  const out = {};
  for (const c of cobros) {
    const a = Math.min(resto, saldo(c));
    if (a > 0) out[c.id] = a;
    resto -= a;
    if (resto <= 0) break;
  }
  return out;
}

// Cuotas iniciales de un plan a partir de la forma de pago de una cotización
// (montos netos; «al aprobar» = hoy, lo demás espera su hito).
export function cuotasDeCotizacion(cot, hoy) {
  const pagos = Array.isArray(cot?.datos?.pagos) ? cot.datos.pagos : [];
  const unico = Number(cot?.total_unico) || 0;
  const filas = pagos.map((p) => {
    const monto = typeof p.monto === 'number' ? p.monto : typeof p.porcentaje === 'number' ? Math.round((unico * p.porcentaje) / 100) : 0;
    const alAprobar = /aprob|inicio|firma|confirm/i.test(`${p.hito} ${p.cuando || ''}`);
    return { concepto: `${cot.titulo} · ${p.hito}`.slice(0, 160), monto: String(monto || ''), tipo: alAprobar ? 'fecha' : 'hito', fecha: hoy };
  });
  if (!filas.length && unico > 0) filas.push({ concepto: cot.titulo, monto: String(unico), tipo: 'fecha', fecha: hoy });
  return filas;
}
