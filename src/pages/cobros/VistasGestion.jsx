// Panel → Cobros: Por enviar (correos al cliente que esperan aprobación),
// Contratos (mensualidades, planes de cuotas, cotizaciones aceptadas) y
// Configuración (datos de transferencia y plazos).
import React, { useState } from 'react';
import { FileSignature, Pencil, Plus, Repeat, Send, Trash2, X } from 'lucide-react';
import {
  useBorrarPlan, useEnviarCorreoCobro, useGuardarConfigCobros, useGuardarCorreo,
} from '../../hooks/cobros';
import { ErrorBox, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from '../tareas/ui';
import { ESTADO_CORREO, estadoVisible, fechaCorta, nombreCliente, pesos, textoDia } from './comun';

// ─── Por enviar ───────────────────────────────────────────────────────────────
function DatosTransferencia({ config }) {
  const filas = [['Titular', config?.titular], ['RUT', config?.rut], ['Banco', config?.banco], ['Tipo de cuenta', config?.tipo_cuenta],
    ['N° de cuenta', config?.numero_cuenta], ['Correo para el comprobante', config?.correo_pagos]].filter(([, v]) => v?.trim());
  if (!filas.length) return <p className="text-xs text-red-300">Faltan los datos de transferencia: complétalos en «Configuración».</p>;
  return (
    <div className="rounded-lg bg-white/5 p-3 text-xs text-[#c8d6e5]">
      <div className="mb-1 font-medium text-white">Datos para transferir (se agregan al enviar)</div>
      {filas.map(([k, v]) => <div key={k}><span className="text-[#9aafc3]">{k}:</span> {v}</div>)}
    </div>
  );
}

function Borrador({ correo, cobro, d }) {
  const guardar = useGuardarCorreo();
  const enviar = useEnviarCorreoCobro();
  const [c, setC] = useState({ para: correo.para || '', asunto: correo.asunto, cuerpo: correo.cuerpo, adjuntar_factura: correo.adjuntar_factura });
  const cambio = c.para !== (correo.para || '') || c.asunto !== correo.asunto || c.cuerpo !== correo.cuerpo || c.adjuntar_factura !== correo.adjuntar_factura;
  const guardarCambios = () => guardar.mutateAsync({ id: correo.id, ...c, para: c.para.trim() || null, editado: c.asunto !== correo.asunto || c.cuerpo !== correo.cuerpo || correo.editado });
  const aprobar = async () => {
    if (!window.confirm(`¿Enviar este correo a ${c.para}? Sale desde el Gmail de NexCommit, con copia oculta a los dueños.`)) return;
    if (cambio) await guardarCambios();
    await enviar.mutateAsync(correo.id);
  };
  const e = ESTADO_CORREO[correo.estado];

  return (
    <div className={`${card} p-4 space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-white">{nombreCliente(d.clientes, cobro?.cliente_id)}</span>
        <Pill color={correo.tipo === 'recordatorio' ? '#a78bfa' : '#67c8f3'}>{correo.tipo === 'recordatorio' ? 'Recordatorio' : 'Aviso de cobro'}</Pill>
        <Pill color={e.color}>{e.label}</Pill>
        {cobro && <span className="text-sm text-[#9aafc3]">{cobro.concepto} · {pesos(cobro.total)} · vence {fechaCorta(cobro.vence_el)}</span>}
      </div>
      {correo.estado === 'error' && correo.detalle && <p className="text-xs text-red-300">{correo.detalle}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Para</label>
          <input className={inputClass} value={c.para} onChange={(ev) => setC((x) => ({ ...x, para: ev.target.value }))} placeholder="correo@cliente.cl" />
        </div>
        <div>
          <label className={labelClass}>Asunto</label>
          <input className={inputClass} value={c.asunto} onChange={(ev) => setC((x) => ({ ...x, asunto: ev.target.value }))} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Texto</label>
        <textarea className={`${inputClass} min-h-[220px] font-mono text-xs`} value={c.cuerpo} onChange={(ev) => setC((x) => ({ ...x, cuerpo: ev.target.value }))} />
        <p className="mt-1 text-[11px] text-[#9aafc3]">Si lo editas, deja de actualizarse solo cuando cambien los montos.</p>
      </div>
      <DatosTransferencia config={d.config} />
      {cobro?.factura_path ? (
        <label className="flex items-center gap-2 text-sm text-white">
          <input type="checkbox" checked={c.adjuntar_factura} onChange={(ev) => setC((x) => ({ ...x, adjuntar_factura: ev.target.checked }))} />
          Adjuntar la factura en PDF{cobro.factura_numero ? ` (N° ${cobro.factura_numero})` : ''}
        </label>
      ) : <p className="text-xs text-[#9aafc3]">Sin factura subida: si quieres adjuntarla, súbela en el cobro antes de enviar.</p>}
      <ErrorBox error={guardar.error || enviar.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} disabled={guardar.isPending}
          onClick={() => window.confirm('¿Descartar este correo? No se le enviará al cliente.') && guardar.mutate({ id: correo.id, estado: 'descartado' })}>
          <X className="w-4 h-4" /> Descartar
        </button>
        {cambio && <button type="button" className={btnGhost} disabled={guardar.isPending} onClick={guardarCambios}>Guardar cambios</button>}
        <button type="button" className={btnPrimary} disabled={enviar.isPending || correo.estado === 'enviando' || !c.para.trim()} onClick={aprobar}>
          <Send className="w-4 h-4" /> {enviar.isPending ? 'Enviando…' : 'Aprobar y enviar'}
        </button>
      </div>
    </div>
  );
}

export function VistaCorreos({ d }) {
  const pendientes = d.correos.filter((x) => ['por_aprobar', 'error', 'enviando'].includes(x.estado));
  const historial = d.correos.filter((x) => ['enviado', 'descartado'].includes(x.estado)).slice(0, 30);
  const cobroDe = (id) => d.cobros.find((c) => c.id === id);
  return (
    <div className="space-y-4">
      <p className="text-sm text-[#9aafc3]">
        Nada le llega al cliente sin tu visto bueno. El día de cobro aparece el aviso y, {d.config?.recordar_dias ?? 2} días antes de vencer, el
        recordatorio si sigue impago. Si el cobro se paga o se anula antes, el borrador se descarta solo.
      </p>
      {!pendientes.length && <p className={`${card} p-4 text-sm text-[#9aafc3]`}>No hay correos esperando aprobación.</p>}
      {pendientes.map((x) => <Borrador key={`${x.id}-${x.updated_at}`} correo={x} cobro={cobroDe(x.cobro_id)} d={d} />)}
      {historial.length > 0 && (
        <div className={`${card} p-4`}>
          <h3 className="mb-2 text-sm font-semibold text-white">Últimos enviados y descartados</h3>
          <ul className="space-y-1 text-sm">
            {historial.map((x) => {
              const c = cobroDe(x.cobro_id);
              return (
                <li key={x.id} className="flex flex-wrap items-center gap-2 text-[#9aafc3]">
                  <Pill color={ESTADO_CORREO[x.estado].color}>{ESTADO_CORREO[x.estado].label}</Pill>
                  <span className="text-white">{nombreCliente(d.clientes, c?.cliente_id)}</span> · {x.asunto}
                  {x.enviado_at && <span>· {new Date(x.enviado_at).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}</span>}
                  {x.para && <span>· {x.para}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

// ─── Contratos ────────────────────────────────────────────────────────────────
export function VistaContratos({ d, abrir }) {
  const { mensuales, planes, cobros, cotizaciones, clientes, hoy } = d;
  const borrarPlan = useBorrarPlan();
  const conPlan = new Set(planes.map((p) => p.cotizacion_id).filter(Boolean));
  const sinPlan = cotizaciones.filter((c) => !conPlan.has(c.id));

  return (
    <div className="space-y-6">
      {sinPlan.length > 0 && (
        <section className={`${card} p-4 space-y-2 border-[#248bde]/40`}>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white"><FileSignature className="w-4 h-4 text-[#67c8f3]" /> Cotizaciones aceptadas sin plan de cobro</h2>
          {sinPlan.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[#c8d6e5]">
                {c.numero} · <span className="text-white">{c.cliente_nombre}</span> · {c.titulo}
                <span className="text-[#9aafc3]"> · {c.total_unico ? `${pesos(c.total_unico)} neto` : ''}{c.total_mensual ? ` · ${pesos(c.total_mensual)}/mes` : ''}</span>
              </span>
              <button type="button" className={btnPrimary} onClick={() => abrir.plan(c)}>Crear plan de cobro</button>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">Mensualidades</h2>
          <button type="button" className={btnPrimary} onClick={() => abrir.mensual({})}><Repeat className="w-4 h-4" /> Nueva mensualidad</button>
        </div>
        {!mensuales.length && <p className={`${card} p-4 text-sm text-[#9aafc3]`}>Todavía no hay mensualidades.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {mensuales.map((cm) => (
            <div key={cm.id} className={`${card} p-4 ${cm.activo ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-white">{nombreCliente(clientes, cm.cliente_id)}</span>
                    {!cm.activo && <Pill color="#9aafc3">Pausada</Pill>}
                  </div>
                  <div className="text-sm text-[#9aafc3]">{cm.concepto}</div>
                </div>
                <button type="button" className={btnGhost} onClick={() => abrir.mensual(cm)} aria-label="Editar"><Pencil className="w-4 h-4" /></button>
              </div>
              <div className="mt-2 text-lg font-semibold text-white">
                {pesos(cm.monto_fijo)} <span className="text-sm font-normal text-[#9aafc3]">neto{cm.tiene_extra ? ` + ${cm.extra_detalle?.toLowerCase()}` : ''}</span>
              </div>
              <div className="mt-1 text-xs text-[#9aafc3]">Se cobra {textoDia(cm.dia_cobro)}, {cm.plazo_dias} días de plazo. Desde {fechaCorta(cm.inicio)}.</div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">Proyectos en cuotas</h2>
          <button type="button" className={btnGhost} onClick={() => abrir.plan(null)}><Plus className="w-4 h-4" /> Plan a mano</button>
        </div>
        {!planes.length && <p className={`${card} p-4 text-sm text-[#9aafc3]`}>Todavía no hay planes de cuotas.</p>}
        {planes.map((p) => {
          const cuotas = cobros.filter((c) => c.plan_id === p.id).sort((a, b) => (a.cuota_orden || 0) - (b.cuota_orden || 0));
          const total = cuotas.filter((c) => c.estado !== 'anulado').reduce((s, c) => s + c.total, 0);
          const pagado = cuotas.reduce((s, c) => s + c.pagado, 0);
          return (
            <div key={p.id} className={`${card} p-4 space-y-2`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium text-white">{p.titulo}</div>
                  <div className="text-xs text-[#9aafc3]">{nombreCliente(clientes, p.cliente_id)} · pagado {pesos(pagado)} de {pesos(total)}</div>
                </div>
                {!pagado && (
                  <button type="button" className={`${btnGhost} text-red-300`} aria-label="Borrar plan"
                    onClick={() => window.confirm(`¿Borrar el plan «${p.titulo}» y sus ${cuotas.length} cuotas?`) && borrarPlan.mutate(p.id)}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <ul className="space-y-1 text-sm">
                {cuotas.map((c) => {
                  const e = estadoVisible(c, hoy);
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-2">
                      <Pill color={e.color}>{e.label}</Pill>
                      <button type="button" className="text-left text-[#c8d6e5] hover:underline" onClick={() => abrir.editar(c)}>{c.concepto}</button>
                      <span className="text-[#9aafc3]">· {pesos(c.total)}{c.fecha_cobro ? ` · ${fechaCorta(c.fecha_cobro)}` : ''}</span>
                      {c.estado === 'esperando_hito' && <button type="button" className="text-xs text-[#67c8f3] hover:underline" onClick={() => abrir.irCliente(c.cliente_id)}>liberar en la cuenta del cliente</button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        <ErrorBox error={borrarPlan.error} />
      </section>
    </div>
  );
}

// ─── Configuración ────────────────────────────────────────────────────────────
const CAMPOS = [
  ['titular', 'Titular de la cuenta', 'NexCommit SpA'],
  ['rut', 'RUT', '76.xxx.xxx-x'],
  ['banco', 'Banco', 'Banco …'],
  ['tipo_cuenta', 'Tipo de cuenta', 'Cuenta corriente'],
  ['numero_cuenta', 'N° de cuenta', ''],
  ['correo_pagos', 'Correo para el comprobante (también recibe las respuestas)', 'pagos@…'],
];

export function VistaConfig({ d }) {
  const guardar = useGuardarConfigCobros();
  const [c, setC] = useState(() => ({ ...d.config }));
  const set = (x) => setC((v) => ({ ...v, ...x }));
  const enviar = (ev) => {
    ev.preventDefault();
    const campos = Object.fromEntries(CAMPOS.map(([k]) => [k, c[k]?.trim() || null]));
    guardar.mutate({ ...campos, plazo_dias: Number(c.plazo_dias) || 0, recordar_dias: Number(c.recordar_dias) || 0, firma: c.firma?.trim() || 'Equipo NexCommit' });
  };
  return (
    <form onSubmit={enviar} className={`${card} p-5 space-y-4 max-w-3xl`}>
      <div>
        <h2 className="text-lg font-semibold text-white">Datos de transferencia</h2>
        <p className="text-sm text-[#9aafc3]">Van al final de cada correo de cobro. Quedan solo en la base (este repositorio es público).</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {CAMPOS.map(([k, label, ph]) => (
          <div key={k}>
            <label className={labelClass}>{label}</label>
            <input className={inputClass} value={c[k] || ''} onChange={(e) => set({ [k]: e.target.value })} placeholder={ph} />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClass}>Plazo por defecto (días)</label>
          <input type="number" min="0" max="60" className={inputClass} value={c.plazo_dias ?? 5} onChange={(e) => set({ plazo_dias: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>Recordatorio (días antes de vencer)</label>
          <input type="number" min="0" max="30" className={inputClass} value={c.recordar_dias ?? 2} onChange={(e) => set({ recordar_dias: e.target.value })} />
        </div>
        <div>
          <label className={labelClass}>Firma de los correos</label>
          <input className={inputClass} value={c.firma || ''} onChange={(e) => set({ firma: e.target.value })} />
        </div>
      </div>
      <p className="text-xs text-[#9aafc3]">
        Los correos se preparan solo para cobros desde el {fechaCorta(d.config?.correos_desde)} (los anteriores no se le reenvían a nadie).
      </p>
      <ErrorBox error={guardar.error} />
      {guardar.isSuccess && <p className="text-sm text-green-300">Guardado.</p>}
      <button className={btnPrimary} disabled={guardar.isPending}>Guardar</button>
    </form>
  );
}
