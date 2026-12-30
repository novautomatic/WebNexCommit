// Panel → Cobros: Resumen (quién debe y cuánto), Mes y Estado de cuenta por cliente.
import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, CircleDollarSign, Flag, Mail, Trash2 } from 'lucide-react';
import { useBorrarPago, useCorreoCobrosCliente } from '../../hooks/cobros';
import { ErrorBox, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from '../tareas/ui';
import FilaCobro from './FilaCobro';
import {
  MEDIOS, deudores, fechaCorta, fechaDelMes, moverMes, nombreCliente, nombreMes, periodoDe, pesos, saldo,
} from './comun';

const correosDe = (correos, id) => correos.filter((x) => x.cobro_id === id);

function Cifra({ label, valor, color = '#fff', nota }) {
  return (
    <div className={`${card} p-4`}>
      <div className="text-xs text-[#9aafc3]">{label}</div>
      <div className="mt-1 text-2xl font-semibold" style={{ color }}>{valor}</div>
      {nota && <div className="mt-0.5 text-xs text-[#9aafc3]">{nota}</div>}
    </div>
  );
}

// ─── Resumen ──────────────────────────────────────────────────────────────────
export function VistaResumen({ d, irA }) {
  const { cobros, pagos, correos, clientes, hoy } = d;
  const lista = useMemo(() => deudores(cobros, hoy), [cobros, hoy]);
  const mes = periodoDe(hoy);
  const total = lista.reduce((s, x) => s + x.deuda, 0);
  const vencida = lista.reduce((s, x) => s + x.vencida, 0);
  const recibido = pagos.filter((p) => p.fecha?.startsWith(mes)).reduce((s, p) => s + p.monto, 0);
  const porLlegar = cobros.filter((c) => c.periodo === mes && c.estado === 'por_cobrar' && c.fecha_cobro > hoy).reduce((s, c) => s + saldo(c), 0);
  const porAprobar = correos.filter((x) => ['por_aprobar', 'error'].includes(x.estado)).length;
  const extras = cobros.filter((c) => c.estado === 'por_cobrar' && c.tiene_extra && !c.monto_extra && c.fecha_cobro <= hoy);
  const hitos = cobros.filter((c) => c.estado === 'esperando_hito');
  const sinCorreo = [...new Set(lista.map((x) => x.cliente_id))].filter((id) => {
    const c = clientes.find((k) => k.id === id);
    return c && !(c.correo_cobros || c.email);
  });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra label="Te deben hoy" valor={pesos(total)} color="#f59e0b" nota={`${lista.length} cliente(s)`} />
        <Cifra label="Vencido" valor={pesos(vencida)} color={vencida ? '#f87171' : '#22c55e'} nota="pasó la fecha de vencimiento" />
        <Cifra label={`Por llegar en ${nombreMes(mes)}`} valor={pesos(porLlegar)} color="#67c8f3" nota="cobros del mes que aún no llegan a su día" />
        <Cifra label={`Recibido en ${nombreMes(mes)}`} valor={pesos(recibido)} color="#22c55e" nota="pagos registrados (con IVA)" />
      </div>

      {(porAprobar > 0 || extras.length > 0 || hitos.length > 0 || sinCorreo.length > 0) && (
        <div className={`${card} p-4 space-y-2`}>
          <h2 className="text-sm font-semibold text-white">Por hacer</h2>
          {porAprobar > 0 && (
            <button type="button" onClick={() => irA('correos')} className="flex items-center gap-2 text-sm text-amber-300 hover:underline">
              <Mail className="w-4 h-4" /> {porAprobar} correo(s) a clientes esperan tu aprobación
            </button>
          )}
          {extras.map((c) => (
            <button key={c.id} type="button" onClick={() => irA('mes', { mes: c.periodo })} className="flex items-center gap-2 text-sm text-amber-300 hover:underline">
              <CircleDollarSign className="w-4 h-4" /> Anotar el extra de {nombreCliente(clientes, c.cliente_id)} · {c.concepto} ({nombreMes(c.periodo)})
            </button>
          ))}
          {hitos.map((c) => (
            <button key={c.id} type="button" onClick={() => irA('contratos')} className="flex items-center gap-2 text-sm text-[#c4b5fd] hover:underline">
              <Flag className="w-4 h-4" /> {nombreCliente(clientes, c.cliente_id)} · {c.concepto}: esperando hito ({pesos(c.total)})
            </button>
          ))}
          {sinCorreo.map((id) => (
            <button key={id} type="button" onClick={() => irA('clientes', { cliente: id })} className="flex items-center gap-2 text-sm text-red-300 hover:underline">
              <AlertTriangle className="w-4 h-4" /> {nombreCliente(clientes, id)} no tiene correo para cobros
            </button>
          ))}
        </div>
      )}

      <div className={`${card} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-white/10 text-sm font-semibold text-white">Quién te debe</div>
        {!lista.length ? (
          <p className="p-4 text-sm text-[#9aafc3]">Nadie te debe nada hoy. 🎉</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-[#9aafc3]">
                <tr className="text-left">
                  <th className="px-4 py-2 font-medium">Cliente</th>
                  <th className="px-4 py-2 font-medium text-right">Deuda</th>
                  <th className="px-4 py-2 font-medium text-right">Vencido</th>
                  <th className="px-4 py-2 font-medium text-right">Mora</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.cliente_id} className="border-t border-white/5">
                    <td className="px-4 py-2 text-white">{nombreCliente(clientes, x.cliente_id)} <span className="text-xs text-[#9aafc3]">· {x.cobros} cobro(s)</span></td>
                    <td className="px-4 py-2 text-right text-white">{pesos(x.deuda)}</td>
                    <td className={`px-4 py-2 text-right ${x.vencida ? 'text-red-300' : 'text-[#9aafc3]'}`}>{pesos(x.vencida)}</td>
                    <td className={`px-4 py-2 text-right ${x.mora ? 'text-red-300' : 'text-[#9aafc3]'}`}>{x.mora ? `${x.mora} días` : '—'}</td>
                    <td className="px-4 py-2 text-right">
                      <button type="button" className={btnGhost} onClick={() => irA('clientes', { cliente: x.cliente_id })}>Ver cuenta</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Mes ──────────────────────────────────────────────────────────────────────
export function VistaMes({ d, periodo, setPeriodo, abrir }) {
  const { cobros, mensuales, clientes, correos, config, hoy } = d;
  const delMes = cobros.filter((c) => c.periodo === periodo);
  const vivos = delMes.filter((c) => c.estado !== 'anulado');
  const total = vivos.reduce((s, c) => s + c.total, 0);
  const pagado = vivos.reduce((s, c) => s + Math.min(c.pagado, c.total), 0);
  const atrasados = cobros.filter((c) => c.periodo && c.periodo < periodo && c.estado === 'por_cobrar' && saldo(c) > 0);
  const generados = new Set(cobros.filter((c) => c.cobro_cliente_id).map((c) => `${c.cobro_cliente_id}|${c.periodo}`));
  const porLlegar = mensuales.filter((cm) => {
    const f = fechaDelMes(periodo, cm.dia_cobro);
    return cm.activo && f >= cm.inicio && !generados.has(`${cm.id}|${periodo}`) && f >= hoy;
  });
  const fila = (c) => (
    <FilaCobro key={`${c.id}-${c.monto_extra}`} cobro={c} clientes={clientes} hoy={hoy} config={config} correos={correosDe(correos, c.id)}
      periodoVista={periodo} onEditar={abrir.editar} onPagar={abrir.pagar} />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={() => setPeriodo(moverMes(periodo, -1))} aria-label="Mes anterior"><ChevronLeft className="w-4 h-4" /></button>
        <h2 className="min-w-[170px] text-center text-lg font-semibold capitalize text-white">{nombreMes(periodo)}</h2>
        <button type="button" className={btnGhost} onClick={() => setPeriodo(moverMes(periodo, 1))} aria-label="Mes siguiente"><ChevronRight className="w-4 h-4" /></button>
        {periodo !== periodoDe(hoy) && <button type="button" className={btnGhost} onClick={() => setPeriodo(periodoDe(hoy))}>Este mes</button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Cifra label="Cobros del mes (con IVA)" valor={pesos(total)} />
        <Cifra label="Pagado" valor={pesos(pagado)} color="#22c55e" />
        <Cifra label="Falta" valor={pesos(total - pagado)} color={total - pagado ? '#f59e0b' : '#22c55e'} />
      </div>

      {atrasados.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-red-300">Sin pagar de meses anteriores</h3>
          {atrasados.map(fila)}
        </div>
      )}
      {delMes.map(fila)}
      {porLlegar.length > 0 && (
        <div className={`${card} p-4`}>
          <h3 className="flex items-center gap-2 text-sm font-medium text-white"><CalendarClock className="w-4 h-4 text-[#67c8f3]" /> Mensualidades que llegan este mes</h3>
          <ul className="mt-2 space-y-1 text-sm text-[#9aafc3]">
            {porLlegar.map((cm) => (
              <li key={cm.id}>
                {fechaCorta(fechaDelMes(periodo, cm.dia_cobro))} · <span className="text-white">{nombreCliente(clientes, cm.cliente_id)}</span> · {cm.concepto} · {pesos(cm.monto_fijo)} {cm.modalidad === 'indirecto' ? 'sin IVA' : 'neto'}{cm.tiene_extra ? ' + extra' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!delMes.length && !porLlegar.length && !atrasados.length && (
        <p className={`${card} p-4 text-sm text-[#9aafc3]`}>No hay cobros en {nombreMes(periodo)}.</p>
      )}
    </div>
  );
}

// ─── Estado de cuenta por cliente ─────────────────────────────────────────────
function CorreoCobros({ cliente }) {
  const guardar = useCorreoCobrosCliente();
  const [valor, setValor] = useState(cliente.correo_cobros || '');
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); guardar.mutate({ id: cliente.id, correo: valor }); }}>
      <div className="flex-1 min-w-[220px]">
        <label className={labelClass}>Correo para los cobros {cliente.email ? `(vacío = ${cliente.email})` : ''}</label>
        <input className={inputClass} type="email" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="finanzas@cliente.cl" />
      </div>
      <button className={btnGhost} disabled={guardar.isPending || valor === (cliente.correo_cobros || '')}>Guardar</button>
      <ErrorBox error={guardar.error} />
    </form>
  );
}

export function VistaClientes({ d, clienteId, setCliente, abrir }) {
  const { cobros, pagos, clientes, correos, config, hoy } = d;
  const borrarPago = useBorrarPago();
  const conCobros = useMemo(() => {
    const deuda = new Map(deudores(cobros, hoy).map((x) => [x.cliente_id, x]));
    const ids = [...new Set([...cobros.map((c) => c.cliente_id), ...pagos.map((p) => p.cliente_id)])];
    return ids.map((id) => ({ id, nombre: nombreCliente(clientes, id), deuda: deuda.get(id)?.deuda || 0, vencida: deuda.get(id)?.vencida || 0 }))
      .sort((a, b) => b.vencida - a.vencida || b.deuda - a.deuda || a.nombre.localeCompare(b.nombre));
  }, [cobros, pagos, clientes, hoy]);
  const cliente = clientes.find((c) => c.id === clienteId);

  const suyos = cobros.filter((c) => c.cliente_id === clienteId);
  const susPagos = pagos.filter((p) => p.cliente_id === clienteId);
  // Movimientos: cargos (cobros que ya llegaron a su fecha) y pagos, con saldo corrido.
  const movimientos = useMemo(() => {
    const m = [
      ...suyos.filter((c) => c.estado !== 'anulado' && c.estado !== 'esperando_hito' && c.fecha_cobro <= hoy)
        .map((c) => ({ id: `c${c.id}`, fecha: c.fecha_cobro, texto: c.concepto, cargo: c.total, abono: 0, factura: c.factura_numero })),
      ...susPagos.map((p) => ({ id: `p${p.id}`, pago: p, fecha: p.fecha, texto: `Pago · ${MEDIOS[p.medio] || p.medio}${p.referencia ? ` · ${p.referencia}` : ''}`, cargo: 0, abono: p.monto })),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.cargo ? -1 : 1));
    return m.reduce((out, x) => [...out, { ...x, saldo: (out.at(-1)?.saldo || 0) + x.cargo - x.abono }], []);
  }, [suyos, susPagos, hoy]);
  const aFavor = susPagos.reduce((s, p) => s + p.monto - (p.aplicaciones || []).reduce((t, a) => t + a.monto, 0), 0);
  const abiertos = suyos.filter((c) => ['por_cobrar', 'esperando_hito'].includes(c.estado) && saldo(c) > 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <div className={`${card} p-2 space-y-1 self-start`}>
        {!conCobros.length && <p className="p-3 text-sm text-[#9aafc3]">Todavía no hay cobros.</p>}
        {conCobros.map((x) => (
          <button key={x.id} type="button" onClick={() => setCliente(x.id)}
            className={`w-full text-left rounded-lg px-3 py-2 ${x.id === clienteId ? 'bg-[#1a3050]' : 'hover:bg-white/5'}`}>
            <div className="text-sm text-white truncate">{x.nombre}</div>
            <div className={`text-xs ${x.vencida ? 'text-red-300' : x.deuda ? 'text-amber-300' : 'text-[#9aafc3]'}`}>
              {x.deuda ? `Debe ${pesos(x.deuda)}${x.vencida ? ` · vencido ${pesos(x.vencida)}` : ''}` : 'Al día'}
            </div>
          </button>
        ))}
      </div>

      {!cliente ? (
        <p className={`${card} p-6 text-sm text-[#9aafc3]`}>Elige un cliente para ver su estado de cuenta.</p>
      ) : (
        <div className="space-y-4 min-w-0">
          <div className={`${card} p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-white">{cliente.empresa?.trim() || cliente.nombre}</h2>
              <button type="button" className={btnPrimary} onClick={() => abrir.pagar(null, cliente.id)}><CircleDollarSign className="w-4 h-4" /> Registrar pago</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Pill color={movimientos.at(-1)?.saldo > 0 ? '#f59e0b' : '#22c55e'}>
                Saldo {pesos(Math.max(0, movimientos.at(-1)?.saldo || 0))}
              </Pill>
              {aFavor > 0 && <Pill color="#22c55e">A favor sin repartir {pesos(aFavor)}</Pill>}
            </div>
            <CorreoCobros key={cliente.id} cliente={cliente} />
          </div>

          {abiertos.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-white">Cobros pendientes</h3>
              {abiertos.map((c) => (
                <FilaCobro key={`${c.id}-${c.monto_extra}`} cobro={c} clientes={clientes} hoy={hoy} config={config} correos={correosDe(correos, c.id)}
                  mostrarCliente={false} onEditar={abrir.editar} onPagar={abrir.pagar} />
              ))}
            </div>
          )}

          <div className={`${card} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-white/10 text-sm font-semibold text-white">Movimientos</div>
            {!movimientos.length ? <p className="p-4 text-sm text-[#9aafc3]">Sin movimientos todavía.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-[#9aafc3]">
                    <tr className="text-left">
                      <th className="px-4 py-2 font-medium">Fecha</th>
                      <th className="px-4 py-2 font-medium">Detalle</th>
                      <th className="px-4 py-2 font-medium text-right">Cobro</th>
                      <th className="px-4 py-2 font-medium text-right">Pago</th>
                      <th className="px-4 py-2 font-medium text-right">Saldo</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {movimientos.map((m) => (
                      <tr key={m.id} className="border-t border-white/5">
                        <td className="px-4 py-2 text-[#9aafc3] whitespace-nowrap">{fechaCorta(m.fecha)}</td>
                        <td className="px-4 py-2 text-white">{m.texto}{m.factura && <span className="text-xs text-[#9aafc3]"> · Fact. {m.factura}</span>}</td>
                        <td className="px-4 py-2 text-right text-[#c8d6e5]">{m.cargo ? pesos(m.cargo) : ''}</td>
                        <td className="px-4 py-2 text-right text-green-300">{m.abono ? pesos(m.abono) : ''}</td>
                        <td className={`px-4 py-2 text-right ${m.saldo > 0 ? 'text-amber-300' : 'text-[#9aafc3]'}`}>{pesos(m.saldo)}</td>
                        <td className="px-2 py-2 text-right">
                          {m.pago && (
                            <button type="button" className="p-1 text-[#9aafc3] hover:text-red-300" aria-label="Borrar pago" title="Borrar pago (error de anotación)"
                              onClick={() => window.confirm(`¿Borrar el pago de ${pesos(m.pago.monto)} del ${fechaCorta(m.pago.fecha)}? Sus abonos se deshacen.`) && borrarPago.mutate(m.pago.id)}>
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ErrorBox error={borrarPago.error} />
          </div>
        </div>
      )}
    </div>
  );
}
