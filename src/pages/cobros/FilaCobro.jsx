// Tarjeta de un cobro: montos (neto + IVA), abonos, extra por anotar, factura,
// estado del correo al cliente y acciones.
import React, { useRef, useState } from 'react';
import { Ban, CircleDollarSign, FileText, Flag, Mail, Pencil, RotateCcw, Upload } from 'lucide-react';
import { abrirFactura, useCuentasCobro, useGuardarCobro, usePrepararCorreo, useSubirFactura } from '../../hooks/cobros';
import { ErrorBox, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from '../tareas/ui';
import {
  ESTADO_CORREO, abierto, conIva, estadoVisible, fechaCorta, nombreCliente, nombreCuenta, nombreMes, periodoDe, pesos, saldo, soloNumero, sumarDias,
} from './comun';

export default function FilaCobro({ cobro, clientes, hoy, config, correos = [], mostrarCliente = true, periodoVista, onEditar, onPagar }) {
  const guardar = useGuardarCobro();
  const preparar = usePrepararCorreo();
  const subir = useSubirFactura();
  const cuentas = useCuentasCobro();
  const indirecto = cobro.modalidad === 'indirecto';
  const archivo = useRef(null);
  const [extra, setExtra] = useState(cobro.monto_extra ? String(cobro.monto_extra) : '');
  const [error, setError] = useState(null);
  const e = estadoVisible(cobro, hoy);
  const extraCambio = soloNumero(extra) !== (cobro.monto_extra || 0);
  const correo = correos.find((c) => c.tipo === 'recordatorio' && c.estado !== 'descartado') || correos.find((c) => c.tipo === 'aviso');
  const puedePreparar = cobro.estado === 'por_cobrar' && saldo(cobro) > 0 && cobro.fecha_cobro <= hoy
    && !correos.some((c) => c.tipo === 'aviso' && c.estado !== 'descartado');
  const accion = (p) => p.catch(setError);

  const liberar = () => accion((async () => {
    const plazo = config?.plazo_dias ?? 5;
    await guardar.mutateAsync({ id: cobro.id, estado: 'por_cobrar', fecha_cobro: hoy, vence_el: sumarDias(hoy, plazo), periodo: periodoDe(hoy) });
    await preparar.mutateAsync({ cobro_id: cobro.id });
  })());
  const guardarExtra = (ev) => {
    ev.preventDefault();
    accion((async () => {
      await guardar.mutateAsync({ id: cobro.id, monto_extra: soloNumero(extra) });
      if (cobro.fecha_cobro <= hoy && cobro.monto_fijo + soloNumero(extra) > 0) await preparar.mutateAsync({ cobro_id: cobro.id }).catch(() => {});
    })());
  };

  return (
    <div className={`${card} p-4 ${e.color === '#f87171' ? 'border-red-500/30' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {mostrarCliente && <span className="font-medium text-white">{nombreCliente(clientes, cobro.cliente_id)}</span>}
            <Pill color={e.color}>{e.label}</Pill>
            {periodoVista && cobro.periodo && cobro.periodo !== periodoVista && <Pill color="#a78bfa">De {nombreMes(cobro.periodo)}</Pill>}
            {cobro.plan_id && <Pill color="#9aafc3">Cuota {cobro.cuota_orden || ''}</Pill>}
            {!cobro.plan_id && !cobro.cobro_cliente_id && <Pill color="#9aafc3">Suelto</Pill>}
            {indirecto && <Pill color="#f59e0b" title="Sin IVA, transferencia a la cuenta del socio">Indirecto · {nombreCuenta(cuentas.data, cobro.cuenta_id)}</Pill>}
            {correo && <Pill color={ESTADO_CORREO[correo.estado].color} title={correo.detalle || undefined}><Mail className="w-3 h-3" /> {ESTADO_CORREO[correo.estado].label}</Pill>}
          </div>
          <div className={`mt-1 text-sm ${mostrarCliente ? 'text-[#9aafc3]' : 'text-white'}`}>{cobro.concepto}</div>
          <div className="mt-0.5 text-xs text-[#9aafc3]">
            {cobro.fecha_cobro ? <>Cobrar el {fechaCorta(cobro.fecha_cobro)} · vence el {fechaCorta(cobro.vence_el)}</> : 'Se cobra al cumplir el hito'}
            {cobro.factura_numero && <> · Factura N° {cobro.factura_numero}</>}
          </div>
          {cobro.notas && <div className="mt-1 text-xs text-[#9aafc3] whitespace-pre-line">{cobro.notas}</div>}
        </div>
        <div className="text-right">
          <div className="text-xl font-semibold text-white">{pesos(cobro.total)}</div>
          <div className="text-xs text-[#9aafc3]">{indirecto ? 'sin IVA' : `${pesos(cobro.neto)} neto + ${pesos(cobro.iva)} IVA`}</div>
          {cobro.pagado > 0 && cobro.estado !== 'pagado' && (
            <div className="text-xs text-amber-300">Abonado {pesos(cobro.pagado)} · saldo {pesos(saldo(cobro))}</div>
          )}
        </div>
      </div>

      {cobro.tiene_extra && cobro.estado === 'por_cobrar' && !(cobro.pagado > 0) && (
        <form className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-white/5 p-3" onSubmit={guardarExtra}>
          <div className="flex-1 min-w-[200px]">
            <label className={labelClass}>Extra neto: {cobro.extra_detalle}</label>
            <input className={inputClass} inputMode="numeric" placeholder="$0" value={extra} onChange={(ev) => setExtra(ev.target.value)} />
          </div>
          <button className={btnGhost} disabled={!extraCambio || guardar.isPending}>Guardar extra</button>
          <span className="text-xs text-[#9aafc3] pb-2">{indirecto ? 'Total sin IVA' : 'Total con IVA'}: {pesos(conIva(cobro.monto_fijo + soloNumero(extra), cobro.modalidad))}</span>
        </form>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {cobro.estado === 'esperando_hito' && (
          <button type="button" className={btnPrimary} disabled={guardar.isPending} onClick={liberar}
            title="Pasa a «por cobrar» desde hoy y deja el correo al cliente listo para aprobar">
            <Flag className="w-4 h-4" /> Listo para cobrar
          </button>
        )}
        {abierto(cobro) && (
          <button type="button" className={cobro.estado === 'por_cobrar' ? btnPrimary : btnGhost} disabled={extraCambio} onClick={() => onPagar(cobro)}>
            <CircleDollarSign className="w-4 h-4" /> Registrar pago
          </button>
        )}
        {puedePreparar && (
          <button type="button" className={btnGhost} disabled={preparar.isPending || extraCambio} onClick={() => accion(preparar.mutateAsync({ cobro_id: cobro.id }))}>
            <Mail className="w-4 h-4" /> Preparar correo
          </button>
        )}
        {['por_cobrar', 'esperando_hito', 'pagado'].includes(cobro.estado) && (
          <>
            <input ref={archivo} type="file" accept="application/pdf" className="hidden"
              onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) accion(subir.mutateAsync({ cobro, archivo: f })); }} />
            <button type="button" className={btnGhost} disabled={subir.isPending} onClick={() => archivo.current?.click()}>
              <Upload className="w-4 h-4" /> {cobro.factura_path ? 'Cambiar factura' : 'Subir factura'}
            </button>
          </>
        )}
        {cobro.factura_path && (
          <button type="button" className={btnGhost} onClick={() => accion(abrirFactura(cobro.factura_path))}><FileText className="w-4 h-4" /> Ver factura</button>
        )}
        {['por_cobrar', 'esperando_hito'].includes(cobro.estado) && !(cobro.pagado > 0) && (
          <button type="button" className={btnGhost} disabled={guardar.isPending}
            onClick={() => window.confirm('¿Anular este cobro? Deja de contar como deuda.') && accion(guardar.mutateAsync({ id: cobro.id, estado: 'anulado' }))}>
            <Ban className="w-4 h-4" /> Anular
          </button>
        )}
        {cobro.estado === 'anulado' && (
          <button type="button" className={btnGhost} disabled={guardar.isPending}
            onClick={() => accion(guardar.mutateAsync({ id: cobro.id, estado: cobro.fecha_cobro ? 'por_cobrar' : 'esperando_hito' }))}>
            <RotateCcw className="w-4 h-4" /> Reactivar
          </button>
        )}
        <button type="button" className={btnGhost} onClick={() => onEditar(cobro)}><Pencil className="w-4 h-4" /> Editar</button>
      </div>
      {cobro.estado === 'pagado' && cobro.pagado_at && (
        <p className="mt-2 text-xs text-[#9aafc3]">Pagado el {new Date(cobro.pagado_at).toLocaleDateString('es-CL')}.</p>
      )}
      <ErrorBox error={error || guardar.error} />
    </div>
  );
}
