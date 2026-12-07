// Panel → Gestión → Cobros (solo dueños): todo lo que se le cobra a los
// clientes y lo que pagan. Pestañas:
//   Resumen     quién debe y cuánto, vencidos, lo recibido en el mes y lo pendiente por hacer
//   Mes         los cobros de un mes (extra, factura, pagos, correo)
//   Por enviar  correos al cliente que esperan aprobación (nada sale solo)
//   Clientes    estado de cuenta de cada cliente (cobros, pagos, saldo)
//   Contratos   mensualidades, proyectos en cuotas y cotizaciones aceptadas sin plan
//   Configuración  datos de transferencia, cuentas de los socios, plazo y recordatorio
// Montos NETOS en la base; IVA 19 % (solo «pago directo») y total los calcula Postgres. El cron
// `cobros-generar` crea los cobros del mes y los borradores de correo.
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import {
  useCobrosConfig, useCobrosMensuales, useCorreosCobro, useCuentasCobro, useCotizacionesAceptadas, usePagos, usePlanesCobro, useTodosCobros,
} from '../../hooks/cobros';
import { useClientes, useEquipo, useMiEquipoId } from '../../hooks/tareas';
import { ErrorBox, btnGhost, btnPrimary } from '../tareas/ui';
import { EditorCobro, EditorMensual, EditorPlan, PagoModal } from './Editores';
import { VistaClientes, VistaMes, VistaResumen } from './VistasCobros';
import { VistaConfig, VistaContratos, VistaCorreos } from './VistasGestion';
import { hoySantiago, periodoDe } from './comun';

const PESTANAS = [
  ['resumen', 'Resumen'],
  ['mes', 'Mes'],
  ['correos', 'Por enviar'],
  ['clientes', 'Clientes'],
  ['contratos', 'Contratos'],
  ['config', 'Configuración'],
];

export default function CobrosAdmin() {
  const hoy = hoySantiago();
  const [params, setParams] = useSearchParams();
  const vista = PESTANAS.some(([k]) => k === params.get('vista')) ? params.get('vista') : 'resumen';
  const periodo = /^\d{4}-\d{2}$/.test(params.get('mes') || '') ? params.get('mes') : periodoDe(hoy);
  const ir = (v, extra = {}) => setParams({ tab: 'cobros', vista: v, ...extra }, { replace: true });

  const [elegido, setModal] = useState(null);   // { tipo, ... }

  const equipo = useEquipo();
  const yo = useMiEquipoId();
  const config = useCobrosConfig();
  const clientes = useClientes();
  const cobros = useTodosCobros();
  const pagos = usePagos();
  const mensuales = useCobrosMensuales();
  const planes = usePlanesCobro();
  const correos = useCorreosCobro();
  const cotizaciones = useCotizacionesAceptadas();
  const cuentas = useCuentasCobro();
  const consultas = [config, clientes, cobros, pagos, mensuales, planes, correos, cuentas];

  const esDueno = (equipo.data || []).some((m) => m.id === yo.data && m.rol === 'dueno');
  if (equipo.isLoading || yo.isLoading) return <p className="text-sm text-[#9aafc3]">Cargando…</p>;
  if (!esDueno) return <p className="text-sm text-[#9aafc3]">Cobros es solo para los dueños.</p>;

  const error = consultas.find((q) => q.error)?.error;
  if (error) {
    const faltaSql = /does not exist|schema cache|column/i.test(error.message);
    return <ErrorBox error={faltaSql ? new Error('Faltan migraciones de cobros en Supabase (20261207160100 a 160600 y 20261207180100 a 180200).') : error} />;
  }
  if (consultas.some((q) => q.isLoading)) return <p className="text-sm text-[#9aafc3]">Cargando…</p>;

  const d = {
    hoy,
    config: config.data,
    clientes: clientes.data || [],
    cobros: cobros.data || [],
    pagos: pagos.data || [],
    mensuales: mensuales.data || [],
    planes: planes.data || [],
    correos: correos.data || [],
    cotizaciones: cotizaciones.data || [],
    cuentas: cuentas.data || [],
  };
  const abrir = {
    editar: (cobro) => setModal({ tipo: 'cobro', cobro }),
    pagar: (cobro, clienteId) => setModal({ tipo: 'pago', cobroId: cobro?.id || null, clienteId: clienteId || cobro?.cliente_id || '' }),
    mensual: (m) => setModal({ tipo: 'mensual', m }),
    plan: (cot) => setModal({ tipo: 'plan', cot }),
    irCliente: (id) => ir('clientes', { cliente: id }),
  };
  // Desde Cotizaciones: ?tab=cobros&cotizacion=<id> abre el plan de esa cotización
  // (si todavía no tiene uno). Al cerrarlo se limpia el parámetro.
  const cotParam = params.get('cotizacion');
  const cotPedida = cotParam && !d.planes.some((p) => p.cotizacion_id === cotParam) ? d.cotizaciones.find((c) => c.id === cotParam) : null;
  const modal = elegido || (cotPedida ? { tipo: 'plan', cot: cotPedida } : null);
  const cerrar = () => {
    setModal(null);
    if (cotParam) ir('contratos');
  };
  const porAprobar =d.correos.filter((x) => ['por_aprobar', 'error'].includes(x.estado)).length;

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Cobros</h1>
          <p className="text-sm text-[#9aafc3]">Montos netos + IVA. Los correos al cliente salen solo cuando los apruebas en «Por enviar».</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={() => setModal({ tipo: 'cobro', cobro: {} })}><Plus className="w-4 h-4" /> Cobro suelto</button>
          <button type="button" className={btnPrimary} onClick={() => abrir.pagar(null, params.get('cliente') || '')}>Registrar pago</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-white/10" role="tablist">
        {PESTANAS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => ir(k)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${vista === k ? 'border-[#67c8f3] text-white' : 'border-transparent text-[#9aafc3] hover:text-white'}`}>
            {label}
            {k === 'correos' && porAprobar > 0 && <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 text-xs text-amber-300">{porAprobar}</span>}
          </button>
        ))}
      </div>

      {vista === 'resumen' && <VistaResumen d={d} irA={ir} />}
      {vista === 'mes' && <VistaMes d={d} periodo={periodo} setPeriodo={(p) => ir('mes', { mes: p })} abrir={abrir} />}
      {vista === 'correos' && <VistaCorreos d={d} />}
      {vista === 'clientes' && <VistaClientes d={d} clienteId={params.get('cliente')} setCliente={(id) => ir('clientes', { cliente: id })} abrir={abrir} />}
      {vista === 'contratos' && <VistaContratos d={d} abrir={abrir} />}
      {vista === 'config' && <VistaConfig key={d.config?.updated_at} d={d} />}

      {modal?.tipo === 'cobro' && <EditorCobro inicial={modal.cobro} clientes={d.clientes} hoy={hoy} config={d.config} onClose={cerrar} />}
      {modal?.tipo === 'mensual' && <EditorMensual inicial={modal.m} clientes={d.clientes} hoy={hoy} config={d.config} onClose={cerrar} />}
      {modal?.tipo === 'pago' && (
        <PagoModal clienteId={modal.clienteId} cobroId={modal.cobroId} clientes={d.clientes} cobros={d.cobros} hoy={hoy} onClose={cerrar} />
      )}
      {modal?.tipo === 'plan' && <EditorPlan cotizacion={modal.cot} clientes={d.clientes} hoy={hoy} config={d.config} onClose={cerrar} />}
    </div>
  );
}
