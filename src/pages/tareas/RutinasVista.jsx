// Tareas → Mensual: the checklist that repeats every month, by person or «cualquiera».
import React, { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  mesActual, moverMes, nombreMes, venceEl, useGuardarRutina, useMarcarRutina, useQuitarRutina, useRutinas,
} from '../../hooks/rutinas';
import { formatearFecha, hoyISO } from '../../hooks/tareas';
import { Avatar, ErrorBox, Modal, btnGhost, btnPrimary, card, inputClass, labelClass } from './ui';

export default function RutinasVista({ equipo, yo }) {
  const [mes, setMes] = useState(mesActual);
  const [soloMias, setSoloMias] = useState(false);
  const [editando, setEditando] = useState(null); // a routine, {} for a new one, or null
  const rutinas = useRutinas(mes);
  const marcar = useMarcarRutina(mes);
  const quitar = useQuitarRutina(mes);

  const miembro = Object.fromEntries(equipo.map((m) => [m.id, m]));
  const todas = rutinas.data ?? [];
  const hechas = todas.filter((r) => r.hecha).length;
  // People no longer active don't count; with nobody left it is «cualquiera».
  const quienes = (r) => (r.responsables || []).filter((id) => miembro[id]?.activo);
  const enOrden = [...todas].sort((a, b) => (a.dia ?? 99) - (b.dia ?? 99));
  const grupos = [
    { id: 'cualquiera', nombre: 'Cualquiera', es: (q) => q.length === 0 },
    { id: 'grupo', nombre: 'En grupo', es: (q) => q.length > 1, mio: (q) => q.includes(yo) },
    ...equipo.filter((m) => m.activo).sort((a, b) => (b.id === yo) - (a.id === yo))
      .map((m) => ({ id: m.id, nombre: m.nombre, persona: true, es: (q) => q.length === 1 && q[0] === m.id, mio: () => m.id === yo })),
  ]
    .map((g) => ({
      ...g,
      rutinas: enOrden.filter((r) => g.es(quienes(r)) && (!soloMias || g.id === 'cualquiera' || g.mio(quienes(r)))),
    }))
    .filter((g) => g.rutinas.length > 0);

  const borrar = (r) => {
    if (window.confirm(`¿Dejar de repetir «${r.titulo}»? Los meses anteriores se conservan.`)) quitar.mutate(r);
  };

  if (rutinas.error) {
    return (
      <div className="space-y-2">
        <ErrorBox error={rutinas.error} />
        <p className="text-xs text-[#9aafc3]">
          Si es la primera vez, falta ejecutar en Supabase la migración <code>20261222120000_tareas_rutinas.sql</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button type="button" className={btnGhost} onClick={() => setMes((m) => moverMes(m, -1))} aria-label="Mes anterior">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-white font-semibold min-w-[10rem] text-center">{nombreMes(mes)}</span>
          <button type="button" className={btnGhost} onClick={() => setMes((m) => moverMes(m, 1))} aria-label="Mes siguiente">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {mes !== mesActual() && (
          <button type="button" className={btnGhost} onClick={() => setMes(mesActual())}>Este mes</button>
        )}
        <label className="flex items-center gap-2 text-sm text-[#9aafc3]">
          <input type="checkbox" checked={soloMias} onChange={(e) => setSoloMias(e.target.checked)} /> Solo las mías y de cualquiera
        </label>
        <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => setEditando({})}>
          <Plus className="w-4 h-4" /> Nueva mensual
        </button>
      </div>

      {todas.length > 0 && (
        <div className={`${card} px-4 py-3`}>
          <div className="text-sm text-white">{hechas} de {todas.length} hechas este mes</div>
          <div className="mt-2 h-2 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-[#199e70] transition-[width]" style={{ width: `${(hechas / todas.length) * 100}%` }} />
          </div>
        </div>
      )}

      <ErrorBox error={marcar.error || quitar.error} />

      {rutinas.isLoading && <p className="text-[#9aafc3]">Cargando…</p>}
      {!rutinas.isLoading && grupos.length === 0 && (
        <p className={`${card} p-6 text-sm text-[#9aafc3]`}>
          {todas.length
            ? 'No hay mensuales tuyas ni de cualquiera en este mes.'
            : 'No hay tareas mensuales en este mes. Agrega la primera con «Nueva mensual»: queda para este mes y los siguientes.'}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {grupos.map((g) => (
          <section key={g.id} className={`${card} p-4`}>
            <header className="flex items-center gap-2 mb-2">
              {g.persona && <Avatar nombre={g.nombre} />}
              <h2 className="text-white font-semibold text-sm">{g.nombre}</h2>
              <span className="ml-auto text-xs text-[#9aafc3]">{g.rutinas.filter((r) => r.hecha).length}/{g.rutinas.length}</span>
            </header>
            <ul className="divide-y divide-white/5">
              {g.rutinas.map((r) => (
                <li key={r.id} className="flex items-start gap-3 py-2">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={Boolean(r.hecha)}
                    aria-label={r.titulo}
                    // Future months cannot be ticked in advance.
                    disabled={mes > mesActual() || marcar.isPending}
                    onClick={() => marcar.mutate({ id: r.id, hecha: !r.hecha })}
                    className={`mt-0.5 w-5 h-5 shrink-0 rounded border flex items-center justify-center disabled:opacity-50 ${
                      r.hecha ? 'bg-[#199e70] border-[#199e70] text-white' : 'border-white/30 hover:border-[#67c8f3]'
                    }`}
                  >
                    {r.hecha && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm break-words ${r.hecha ? 'text-[#9aafc3] line-through' : 'text-white'}`}>{r.titulo}</div>
                    {(r.dia || g.id === 'grupo') && (
                      <div className={`text-xs ${!r.hecha && r.dia && venceEl(r, mes) < hoyISO() ? 'text-red-400' : 'text-[#67c8f3]'}`}>
                        {[
                          r.dia && (r.dia === 31 ? 'Último día del mes' : `Día ${r.dia}`),
                          g.id === 'grupo' && quienes(r).map((id) => miembro[id].nombre).join(', '),
                        ].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {r.detalle && <div className="text-xs text-[#9aafc3] whitespace-pre-line break-words">{r.detalle}</div>}
                    {r.hecha && (
                      <div className="text-xs text-[#34d399]">
                        {miembro[r.hecha.hecha_por]?.nombre || 'Alguien del equipo'} · {formatearFecha(new Date(r.hecha.hecha_at).toLocaleDateString('en-CA'))}
                      </div>
                    )}
                  </div>
                  <button type="button" className="p-1 text-[#9aafc3] hover:text-white" onClick={() => setEditando(r)} aria-label={`Editar ${r.titulo}`}>
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" className="p-1 text-[#9aafc3] hover:text-red-400" onClick={() => borrar(r)} aria-label={`Quitar ${r.titulo}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {editando && <RutinaForm rutina={editando} mes={mes} equipo={equipo} onClose={() => setEditando(null)} />}
    </div>
  );
}

function RutinaForm({ rutina, mes, equipo, onClose }) {
  const guardar = useGuardarRutina();
  const [titulo, setTitulo] = useState(rutina.titulo || '');
  const [detalle, setDetalle] = useState(rutina.detalle || '');
  const [responsables, setResponsables] = useState(rutina.responsables || []);
  const [dia, setDia] = useState(rutina.dia ? String(rutina.dia) : '');
  const activos = equipo.filter((m) => m.activo);
  const alternar = (id) => setResponsables((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));

  const enviar = (e) => {
    e.preventDefault();
    guardar.mutate(
      {
        id: rutina.id,
        titulo: titulo.trim(),
        detalle: detalle.trim() || null,
        responsables: activos.filter((m) => responsables.includes(m.id)).map((m) => m.id),
        dia: dia ? Number(dia) : null,
        ...(rutina.id ? {} : { desde: mes }),
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal titulo={rutina.id ? 'Editar mensual' : `Nueva mensual, desde ${nombreMes(mes)}`} onClose={onClose} ancho="max-w-lg">
      <form onSubmit={enviar} className="space-y-3">
        <label className="block">
          <span className={labelClass}>Qué hay que hacer</span>
          <input className={inputClass} value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} required autoFocus />
        </label>
        <fieldset>
          <legend className={labelClass}>Quién (sin marcar a nadie = cualquiera)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {activos.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm text-white">
                <input type="checkbox" checked={responsables.includes(m.id)} onChange={() => alternar(m.id)} /> {m.nombre}
              </label>
            ))}
          </div>
          <button type="button" className="mt-2 text-xs text-[#67c8f3] hover:underline" onClick={() => setResponsables(activos.map((m) => m.id))}>
            Marcar a todo el equipo
          </button>
          {responsables.length > 1 && <p className="mt-1 text-xs text-[#9aafc3]">Un solo check: basta con que una persona la marque.</p>}
        </fieldset>
        <label className="block">
          <span className={labelClass}>Qué día del mes</span>
          <select className={inputClass} value={dia} onChange={(e) => setDia(e.target.value)}>
            <option value="">Sin día fijo</option>
            {Array.from({ length: 30 }, (_, i) => <option key={i + 1} value={i + 1}>Día {i + 1}</option>)}
            <option value="31">Último día del mes</option>
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>Detalle (opcional)</span>
          <textarea className={inputClass} rows={3} value={detalle} onChange={(e) => setDetalle(e.target.value)} maxLength={1000} />
        </label>
        <ErrorBox error={guardar.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button type="submit" className={btnPrimary} disabled={guardar.isPending || !titulo.trim()}>
            {guardar.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
