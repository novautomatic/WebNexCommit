// Formularios del panel → Cobros: cobro suelto/editar, mensualidad, registrar
// pago (con abonos repartidos) y plan de cuotas (desde una cotización o a mano).
import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  useBorrarCobro, useBorrarCobroMensual, useCrearPlan, useCuentasCobro, useGuardarCobro, useGuardarCobroMensual, usePrepararCorreo,
  useRegistrarPago,
} from '../../hooks/cobros';
import { ErrorBox, Modal, btnGhost, btnPrimary, inputClass, labelClass } from '../tareas/ui';
import {
  MEDIOS, MODALIDADES, ULTIMO_DIA, abierto, conIva, cuotasDeCotizacion, fechaCorta, nombreCliente, periodoDe, pesos, repartir, saldo, soloNumero,
  sumarDias, textoDia,
} from './comun';

const opcionesCliente = (clientes, actual) => clientes
  .filter((x) => x.activo || x.id === actual)
  .map((x) => <option key={x.id} value={x.id}>{x.empresa?.trim() || x.nombre}</option>);

function Totales({ neto, modalidad = 'directo' }) {
  if (modalidad !== 'directo') {
    return <p className="text-xs text-[#9aafc3]">Sin IVA: total <span className="text-white font-medium">{pesos(neto)}</span></p>;
  }
  return (
    <p className="text-xs text-[#9aafc3]">
      Neto {pesos(neto)} + IVA {pesos(Math.round(neto * 0.19))} = <span className="text-white font-medium">{pesos(conIva(neto))}</span>
    </p>
  );
}

// Pago directo (empresa, con IVA) o indirecto (sin IVA, a la cuenta de un socio).
function CampoModalidad({ modalidad, cuentaId, onChange }) {
  const cuentas = useCuentasCobro();
  const activas = (cuentas.data || []).filter((c) => c.activo || c.id === cuentaId);
  return (
    <div className="rounded-lg border border-white/10 bg-white/5 p-3 space-y-2">
      <div className="flex flex-wrap gap-4">
        {Object.entries(MODALIDADES).map(([k, m]) => (
          <label key={k} className="flex items-start gap-2 text-sm text-white">
            <input type="radio" className="mt-1" checked={modalidad === k}
              onChange={() => onChange({ modalidad: k, cuenta_id: k === 'directo' ? null : cuentaId })} />
            <span>{m.label}<span className="block text-xs text-[#9aafc3]">{m.detalle}</span></span>
          </label>
        ))}
      </div>
      {modalidad === 'indirecto' && activas.length > 0 && (
        <div>
          <label className={labelClass}>Cuenta del socio que recibe (opcional)</label>
          <select className={inputClass} value={cuentaId || ''} onChange={(e) => onChange({ modalidad, cuenta_id: e.target.value || null })}>
            <option value="">Sin definir</option>
            {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
      )}
      {modalidad === 'indirecto' && !cuentaId && (
        <p className="text-xs text-[#9aafc3]">Para enviar el correo de cobro habrá que elegir la cuenta, porque lleva los datos de transferencia.</p>
      )}
    </div>
  );
}

const modalidadInicial = (x) => ({ modalidad: x?.modalidad || 'directo', cuenta_id: x?.cuenta_id || null });
const modalidadParaGuardar = (x) => (x.modalidad === 'indirecto'
  ? { modalidad: 'indirecto', cuenta_id: x.cuenta_id || null }
  : { modalidad: 'directo', cuenta_id: null });

// ─── Cobro suelto o editar uno ────────────────────────────────────────────────
export function EditorCobro({ inicial, clientes, hoy, config, onClose }) {
  const guardar = useGuardarCobro();
  const borrar = useBorrarCobro();
  const preparar = usePrepararCorreo();
  const nuevo = !inicial?.id;
  const hito = inicial?.estado === 'esperando_hito';
  const [c, setC] = useState(() => ({
    cliente_id: '', concepto: '', monto_fijo: '', monto_extra: '', fecha_cobro: hoy, plazo: config?.plazo_dias ?? 5,
    factura_numero: '', notas: '', ...inicial, ...modalidadInicial(inicial),
    ...(inicial?.id ? {
      monto_fijo: String(inicial.monto_fijo || ''), monto_extra: String(inicial.monto_extra || ''),
      fecha_cobro: inicial.fecha_cobro || hoy,
      plazo: inicial.vence_el && inicial.fecha_cobro ? Math.round((new Date(inicial.vence_el) - new Date(inicial.fecha_cobro)) / 86_400_000) : (config?.plazo_dias ?? 5),
    } : {}),
  }));
  const set = (x) => setC((p) => ({ ...p, ...x }));
  const neto = soloNumero(c.monto_fijo) + soloNumero(c.monto_extra);

  const enviar = async (ev) => {
    ev.preventDefault();
    const plazo = Math.max(0, Number(c.plazo) || 0);
    const fila = await guardar.mutateAsync({
      ...(nuevo ? {} : { id: c.id }),
      ...(nuevo ? { cliente_id: c.cliente_id, estado: 'por_cobrar' } : {}),
      concepto: c.concepto.trim(),
      monto_fijo: soloNumero(c.monto_fijo),
      monto_extra: soloNumero(c.monto_extra),
      ...modalidadParaGuardar(c),
      ...(hito ? {} : { fecha_cobro: c.fecha_cobro, vence_el: sumarDias(c.fecha_cobro, plazo), periodo: periodoDe(c.fecha_cobro) }),
      factura_numero: c.factura_numero?.trim() || null,
      notas: c.notas?.trim() || null,
    });
    // Un cobro suelto que ya llegó a su fecha deja listo el correo para aprobar.
    if (nuevo && c.fecha_cobro <= hoy && neto > 0) await preparar.mutateAsync({ cobro_id: fila.id }).catch(() => {});
    onClose();
  };
  const eliminar = async () => {
    if (!window.confirm('¿Borrar este cobro? Si fue un error de anotación está bien; si no se cobró, mejor «Anular». Un cobro con pagos no se puede borrar.')) return;
    await borrar.mutateAsync(c.id);
    onClose();
  };

  return (
    <Modal titulo={nuevo ? 'Cobro suelto' : 'Editar cobro'} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Cliente</label>
            <select className={inputClass} value={c.cliente_id} onChange={(e) => set({ cliente_id: e.target.value })} required disabled={!nuevo}>
              <option value="">Elegir…</option>
              {opcionesCliente(clientes, c.cliente_id)}
            </select>
          </div>
          <div>
            <label className={labelClass}>Concepto</label>
            <input className={inputClass} value={c.concepto} onChange={(e) => set({ concepto: e.target.value })} placeholder="Dominio anual, hora extra…" required />
          </div>
          <div>
            <label className={labelClass}>Monto neto (CLP, sin IVA)</label>
            <input className={inputClass} inputMode="numeric" value={c.monto_fijo} onChange={(e) => set({ monto_fijo: e.target.value })} placeholder="40.000" required />
          </div>
          <div>
            <label className={labelClass}>Extra neto (opcional)</label>
            <input className={inputClass} inputMode="numeric" value={c.monto_extra} onChange={(e) => set({ monto_extra: e.target.value })} placeholder="0" />
          </div>
          {!hito && (
            <>
              <div>
                <label className={labelClass}>Fecha de cobro</label>
                <input type="date" className={inputClass} value={c.fecha_cobro} onChange={(e) => set({ fecha_cobro: e.target.value })} required
                  disabled={!nuevo && Boolean(c.cobro_cliente_id)} />
              </div>
              <div>
                <label className={labelClass}>Días de plazo para pagar</label>
                <input type="number" min="0" max="60" className={inputClass} value={c.plazo} onChange={(e) => set({ plazo: e.target.value })} />
              </div>
            </>
          )}
          <div>
            <label className={labelClass}>N° de factura</label>
            <input className={inputClass} value={c.factura_numero || ''} onChange={(e) => set({ factura_numero: e.target.value })} placeholder="Opcional" />
          </div>
        </div>
        <div>
          <label className={labelClass}>Notas internas</label>
          <textarea className={`${inputClass} min-h-[60px]`} value={c.notas || ''} onChange={(e) => set({ notas: e.target.value })} />
        </div>
        <CampoModalidad modalidad={c.modalidad} cuentaId={c.cuenta_id} onChange={set} />
        <Totales neto={neto} modalidad={c.modalidad} />
        {nuevo && <p className="text-xs text-[#9aafc3]">Si la fecha ya llegó, queda un correo al cliente en «Por enviar» para que lo apruebes.</p>}
        <ErrorBox error={guardar.error || borrar.error} />
        <div className="flex flex-wrap justify-between gap-2">
          {!nuevo && !(c.pagado > 0) ? <button type="button" className={`${btnGhost} text-red-300`} onClick={eliminar}><Trash2 className="w-4 h-4" /> Borrar</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button className={btnPrimary} disabled={guardar.isPending}>Guardar</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── Mensualidad ──────────────────────────────────────────────────────────────
export function EditorMensual({ inicial, clientes, hoy, config, onClose }) {
  const guardar = useGuardarCobroMensual();
  const borrar = useBorrarCobroMensual();
  const nuevo = !inicial?.id;
  const [m, setM] = useState(() => ({
    cliente_id: '', concepto: 'Mensualidad', monto_fijo: '', tiene_extra: false, extra_detalle: '', dia_cobro: ULTIMO_DIA,
    plazo_dias: config?.plazo_dias ?? 5, inicio: hoy, activo: true, notas: '', ...inicial, ...modalidadInicial(inicial),
    ...(inicial?.id ? { monto_fijo: String(inicial.monto_fijo || '') } : {}),
  }));
  const set = (x) => setM((p) => ({ ...p, ...x }));

  const enviar = async (ev) => {
    ev.preventDefault();
    await guardar.mutateAsync({
      ...(nuevo ? {} : { id: m.id }),
      cliente_id: m.cliente_id,
      concepto: m.concepto.trim(),
      monto_fijo: soloNumero(m.monto_fijo),
      tiene_extra: m.tiene_extra,
      extra_detalle: m.tiene_extra ? m.extra_detalle.trim() : null,
      dia_cobro: Number(m.dia_cobro),
      plazo_dias: Number(m.plazo_dias) || 0,
      inicio: m.inicio,
      activo: m.activo,
      notas: m.notas?.trim() || null,
      ...modalidadParaGuardar(m),
    });
    onClose();
  };
  const eliminar = async () => {
    if (!window.confirm('¿Borrar esta mensualidad? Los cobros ya creados se mantienen. Si solo quieres pausarla, desactívala.')) return;
    await borrar.mutateAsync(m.id);
    onClose();
  };

  return (
    <Modal titulo={nuevo ? 'Nueva mensualidad' : 'Editar mensualidad'} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Cliente</label>
            <select className={inputClass} value={m.cliente_id} onChange={(e) => set({ cliente_id: e.target.value })} required>
              <option value="">Elegir…</option>
              {opcionesCliente(clientes, m.cliente_id)}
            </select>
          </div>
          <div>
            <label className={labelClass}>Concepto</label>
            <input className={inputClass} value={m.concepto} onChange={(e) => set({ concepto: e.target.value })} required />
          </div>
          <div>
            <label className={labelClass}>Monto neto mensual (sin IVA)</label>
            <input className={inputClass} inputMode="numeric" value={m.monto_fijo} onChange={(e) => set({ monto_fijo: e.target.value })} placeholder="140.000" required />
          </div>
          <div>
            <label className={labelClass}>Día de cobro</label>
            <select className={inputClass} value={m.dia_cobro} onChange={(e) => set({ dia_cobro: Number(e.target.value) })}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Día {d}</option>)}
              <option value={ULTIMO_DIA}>Último día del mes</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Días de plazo para pagar</label>
            <input type="number" min="0" max="60" className={inputClass} value={m.plazo_dias} onChange={(e) => set({ plazo_dias: e.target.value })} />
          </div>
          <div>
            <label className={labelClass}>Se cobra desde</label>
            <input type="date" className={inputClass} value={m.inicio} onChange={(e) => set({ inicio: e.target.value })} required />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-white">
          <input type="checkbox" checked={m.tiene_extra} onChange={(e) => set({ tiene_extra: e.target.checked })} />
          Lleva un extra variable cada mes (lo anotas tú, neto)
        </label>
        {m.tiene_extra && (
          <div>
            <label className={labelClass}>¿Qué es el extra?</label>
            <input className={inputClass} value={m.extra_detalle || ''} onChange={(e) => set({ extra_detalle: e.target.value })}
              placeholder="5% de las ventas del chatbot del mes anterior" required />
          </div>
        )}
        <div>
          <label className={labelClass}>Notas internas</label>
          <textarea className={`${inputClass} min-h-[60px]`} value={m.notas || ''} onChange={(e) => set({ notas: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm text-white">
          <input type="checkbox" checked={m.activo} onChange={(e) => set({ activo: e.target.checked })} />
          Activa (crea el cobro cada mes)
        </label>
        <CampoModalidad modalidad={m.modalidad} cuentaId={m.cuenta_id} onChange={set} />
        <Totales neto={soloNumero(m.monto_fijo)} modalidad={m.modalidad} />
        <p className="text-xs text-[#9aafc3]">
          Se cobra {textoDia(Number(m.dia_cobro))} y vence {Number(m.plazo_dias) || 0} días después. Ese día queda el correo al cliente
          en «Por enviar»{m.tiene_extra ? ', apenas anotes el extra' : ''}.
        </p>
        <ErrorBox error={guardar.error || borrar.error} />
        <div className="flex flex-wrap justify-between gap-2">
          {!nuevo ? <button type="button" className={`${btnGhost} text-red-300`} onClick={eliminar}><Trash2 className="w-4 h-4" /> Borrar</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button className={btnPrimary} disabled={guardar.isPending}>Guardar</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── Registrar pago ───────────────────────────────────────────────────────────
export function PagoModal({ clienteId = '', cobroId = null, clientes, cobros, hoy, onClose }) {
  const registrar = useRegistrarPago();
  const inicial = cobros.find((c) => c.id === cobroId);
  const [p, setP] = useState(() => ({
    cliente_id: clienteId || inicial?.cliente_id || '', fecha: hoy, monto: inicial ? String(saldo(inicial)) : '', medio: 'transferencia', referencia: '', notas: '',
  }));
  // El pago se reparte solo (el cobro más antiguo primero; si se abrió desde un cobro, ese primero).
  // El reparto a mano es opcional: «Cambiar el reparto».
  const [manual, setManual] = useState(false);
  const [asign, setAsign] = useState({});
  const set = (x) => setP((v) => ({ ...v, ...x }));

  const abiertos = useMemo(() => cobros
    .filter((c) => c.cliente_id === p.cliente_id && abierto(c))
    .sort((a, b) => (a.fecha_cobro || '9999').localeCompare(b.fecha_cobro || '9999')), [cobros, p.cliente_id]);
  const monto = soloNumero(p.monto);
  const automatico = useMemo(() => {
    const orden = cobroId ? [...abiertos].sort((a, b) => (b.id === cobroId) - (a.id === cobroId)) : abiertos;
    return repartir(monto, orden);
  }, [monto, abiertos, cobroId]);
  const aplicado = manual ? Object.fromEntries(Object.entries(asign).map(([k, v]) => [k, soloNumero(v)])) : automatico;
  const repartido = Object.values(aplicado).reduce((s, v) => s + v, 0);
  const sobra = monto - repartido;
  const excede = abiertos.some((c) => (aplicado[c.id] || 0) > saldo(c));

  const cambiarReparto = () => { setAsign(Object.fromEntries(Object.entries(automatico).map(([k, v]) => [k, String(v)]))); setManual(true); };
  const enviar = async (ev) => {
    ev.preventDefault();
    await registrar.mutateAsync({
      ...p, monto,
      aplicar: Object.entries(aplicado).map(([cobro_id, v]) => ({ cobro_id, monto: v })).filter((a) => a.monto > 0),
    });
    onClose();
  };

  return (
    <Modal titulo="Registrar pago" onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Cliente</label>
            <select className={inputClass} value={p.cliente_id} onChange={(e) => { set({ cliente_id: e.target.value }); setAsign({}); setManual(false); }} required>
              <option value="">Elegir…</option>
              {opcionesCliente(clientes, p.cliente_id)}
            </select>
          </div>
          <div>
            <label className={labelClass}>Fecha del pago</label>
            <input type="date" className={inputClass} value={p.fecha} onChange={(e) => set({ fecha: e.target.value })} required />
          </div>
          <div>
            <label className={labelClass}>Monto recibido (lo que llegó a la cuenta)</label>
            <input className={inputClass} inputMode="numeric" value={p.monto} onChange={(e) => set({ monto: e.target.value })} placeholder="166.600" required />
          </div>
          <div>
            <label className={labelClass}>Medio</label>
            <select className={inputClass} value={p.medio} onChange={(e) => set({ medio: e.target.value })}>
              {Object.entries(MEDIOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Referencia (n° de operación, banco…)</label>
            <input className={inputClass} value={p.referencia} onChange={(e) => set({ referencia: e.target.value })} />
          </div>
        </div>

        {p.cliente_id && !abiertos.length && (
          <p className="text-xs text-[#9aafc3]">Este cliente no tiene cobros pendientes: el pago queda como saldo a favor.</p>
        )}
        {p.cliente_id && abiertos.length > 0 && !manual && (
          <div className="rounded-lg border border-white/10 bg-white/5 p-3 space-y-1 text-sm">
            {monto > 0 ? (
              <>
                <p className="text-[#c8d6e5]">
                  Se aplica solo a: {abiertos.filter((c) => automatico[c.id]).map((c) => `${c.concepto} (${pesos(automatico[c.id])})`).join(', ') || '—'}.
                  {sobra > 0 && ` ${pesos(sobra)} queda como saldo a favor del cliente.`}
                </p>
              </>
            ) : (
              <p className="text-[#9aafc3]">Al escribir el monto, se aplica solo a los cobros pendientes más antiguos.</p>
            )}
            <button type="button" className="text-xs text-[#67c8f3] hover:underline" onClick={cambiarReparto}>Cambiar el reparto</button>
          </div>
        )}
        {p.cliente_id && abiertos.length > 0 && manual && (
          <div className="rounded-lg border border-white/10 bg-white/5 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-white">Reparto a mano</span>
              <button type="button" className={btnGhost} onClick={() => setManual(false)}>Volver al reparto automático</button>
            </div>
            {abiertos.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1 min-w-[180px] text-[#c8d6e5]">
                  {c.concepto} <span className="text-[#9aafc3]">· {c.fecha_cobro ? fechaCorta(c.fecha_cobro) : 'esperando hito'} · saldo {pesos(saldo(c))}</span>
                </span>
                <input className={`${inputClass} w-32`} inputMode="numeric" placeholder="$0" value={asign[c.id] || ''}
                  onChange={(e) => setAsign((a) => ({ ...a, [c.id]: e.target.value }))} aria-label={`Abono a ${c.concepto}`} />
              </div>
            ))}
            <p className={`text-xs ${sobra < 0 || excede ? 'text-red-300' : 'text-[#9aafc3]'}`}>
              Repartido {pesos(repartido)} de {pesos(monto)}.
              {sobra > 0 && ` ${pesos(sobra)} queda como saldo a favor del cliente.`}
              {sobra < 0 && ' Repartiste más de lo recibido.'}
              {excede && ' Un abono supera el saldo de su cobro.'}
            </p>
          </div>
        )}
        <div>
          <label className={labelClass}>Notas</label>
          <textarea className={`${inputClass} min-h-[50px]`} value={p.notas} onChange={(e) => set({ notas: e.target.value })} />
        </div>
        <ErrorBox error={registrar.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button className={btnPrimary} disabled={registrar.isPending || sobra < 0 || excede || !monto}>Registrar pago</button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Plan de cuotas ───────────────────────────────────────────────────────────
export function EditorPlan({ cotizacion = null, clientes, hoy, config, onClose }) {
  const crear = useCrearPlan();
  const plazo = config?.plazo_dias ?? 5;
  const [plan, setPlan] = useState(() => ({
    cliente_id: cotizacion?.cliente_id || '',
    titulo: cotizacion ? `${cotizacion.numero} · ${cotizacion.titulo}` : '',
    notas: '',
    modalidad: 'directo',
    cuenta_id: null,
  }));
  const [cuotas, setCuotas] = useState(() => (cotizacion ? cuotasDeCotizacion(cotizacion, hoy) : [{ concepto: '', monto: '', tipo: 'fecha', fecha: hoy }]));
  const mensual = Number(cotizacion?.total_mensual) || 0;
  const [conMensual, setConMensual] = useState(mensual > 0);
  const [mens, setMens] = useState({ monto: String(mensual || ''), dia: ULTIMO_DIA, inicio: hoy });
  const setCuota = (i, x) => setCuotas((cs) => cs.map((c, j) => (j === i ? { ...c, ...x } : c)));
  const total = cuotas.reduce((s, c) => s + soloNumero(c.monto), 0);

  const enviar = async (ev) => {
    ev.preventDefault();
    const modalidad = modalidadParaGuardar(plan);
    const filas = cuotas.filter((c) => c.concepto.trim() && soloNumero(c.monto) > 0).map((c) => ({
      ...modalidad,
      ...(c.tipo === 'hito'
        ? { concepto: c.concepto.trim(), monto_fijo: soloNumero(c.monto), estado: 'esperando_hito' }
        : { concepto: c.concepto.trim(), monto_fijo: soloNumero(c.monto), estado: 'por_cobrar', fecha_cobro: c.fecha, vence_el: sumarDias(c.fecha, plazo), periodo: periodoDe(c.fecha) }),
    }));
    await crear.mutateAsync({
      plan: { cliente_id: plan.cliente_id, titulo: plan.titulo.trim(), notas: plan.notas.trim() || null, cotizacion_id: cotizacion?.id || null },
      cuotas: filas,
      mensualidad: conMensual && soloNumero(mens.monto) > 0 ? {
        concepto: `Mensualidad · ${cotizacion?.titulo || plan.titulo}`.slice(0, 160), monto_fijo: soloNumero(mens.monto),
        dia_cobro: Number(mens.dia), plazo_dias: plazo, inicio: mens.inicio, ...modalidad,
      } : null,
    });
    onClose();
  };

  return (
    <Modal titulo={cotizacion ? `Plan de cobro · ${cotizacion.numero}` : 'Nuevo plan de cuotas'} onClose={onClose} ancho="max-w-3xl">
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Cliente</label>
            <select className={inputClass} value={plan.cliente_id} onChange={(e) => setPlan((p) => ({ ...p, cliente_id: e.target.value }))} required>
              <option value="">Elegir…</option>
              {opcionesCliente(clientes, plan.cliente_id)}
            </select>
            {cotizacion && !cotizacion.cliente_id && (
              <p className="mt-1 text-xs text-amber-300">La cotización dice «{cotizacion.cliente_nombre}» pero no está ligada a un cliente: elígelo.</p>
            )}
          </div>
          <div>
            <label className={labelClass}>Nombre del plan</label>
            <input className={inputClass} value={plan.titulo} onChange={(e) => setPlan((p) => ({ ...p, titulo: e.target.value }))} placeholder="Sitio web 2027" required />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-sm text-white">Cuotas (montos netos)</div>
          {cuotas.map((c, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_130px_150px_150px_auto] items-center">
              <input className={inputClass} value={c.concepto} onChange={(e) => setCuota(i, { concepto: e.target.value })} placeholder="50% al aprobar" aria-label="Concepto de la cuota" />
              <input className={inputClass} inputMode="numeric" value={c.monto} onChange={(e) => setCuota(i, { monto: e.target.value })} placeholder="400.000" aria-label="Monto neto" />
              <select className={inputClass} value={c.tipo} onChange={(e) => setCuota(i, { tipo: e.target.value })} aria-label="Cuándo se cobra">
                <option value="fecha">En una fecha</option>
                <option value="hito">Al cumplir un hito</option>
              </select>
              {c.tipo === 'fecha'
                ? <input type="date" className={inputClass} value={c.fecha} onChange={(e) => setCuota(i, { fecha: e.target.value })} aria-label="Fecha de cobro" />
                : <span className="text-xs text-[#9aafc3]">Se libera con «Listo para cobrar»</span>}
              <button type="button" className={btnGhost} onClick={() => setCuotas((cs) => cs.filter((_, j) => j !== i))} aria-label="Quitar cuota"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" className={btnGhost} onClick={() => setCuotas((cs) => [...cs, { concepto: '', monto: '', tipo: 'hito', fecha: hoy }])}>
            <Plus className="w-4 h-4" /> Agregar cuota
          </button>
          <CampoModalidad modalidad={plan.modalidad} cuentaId={plan.cuenta_id} onChange={(x) => setPlan((p) => ({ ...p, ...x }))} />
          <p className="text-xs text-[#9aafc3]">
            Total neto {pesos(total)} · {plan.modalidad === 'directo' ? `con IVA ${pesos(conIva(total))}` : 'sin IVA'}
            {cotizacion?.total_unico ? ` · la cotización dice ${pesos(cotizacion.total_unico)} neto` : ''}. Plazo de pago: {plazo} días desde cada fecha.
          </p>
        </div>

        {mensual > 0 && (
          <div className="rounded-lg border border-white/10 bg-white/5 p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-white">
              <input type="checkbox" checked={conMensual} onChange={(e) => setConMensual(e.target.checked)} />
              Crear también la mensualidad de la cotización
            </label>
            {conMensual && (
              <div className="grid gap-2 sm:grid-cols-3">
                <input className={inputClass} inputMode="numeric" value={mens.monto} onChange={(e) => setMens((m) => ({ ...m, monto: e.target.value }))} aria-label="Monto neto mensual" />
                <select className={inputClass} value={mens.dia} onChange={(e) => setMens((m) => ({ ...m, dia: Number(e.target.value) }))} aria-label="Día de cobro">
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Día {d}</option>)}
                  <option value={ULTIMO_DIA}>Último día del mes</option>
                </select>
                <input type="date" className={inputClass} value={mens.inicio} onChange={(e) => setMens((m) => ({ ...m, inicio: e.target.value }))} aria-label="Se cobra desde" />
              </div>
            )}
          </div>
        )}
        {cotizacion && <p className="text-xs text-[#9aafc3]">Cliente en la cotización: {cotizacion.cliente_nombre}. Cliente elegido: {plan.cliente_id ? nombreCliente(clientes, plan.cliente_id) : '—'}.</p>}
        <ErrorBox error={crear.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button className={btnPrimary} disabled={crear.isPending || !cuotas.length}>Crear plan</button>
        </div>
      </form>
    </Modal>
  );
}
