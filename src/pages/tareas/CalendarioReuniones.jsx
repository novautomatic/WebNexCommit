// Calendar events (Google Calendar of nexcommit@gmail.com, only those with external guests)
// whose guests match no client yet. The team picks the client — or drops the event — and the
// guests' emails are remembered so the next meetings land on their own.
// Migrations: 20261207170100…170400_calendario_reuniones_*.sql.
import React, { useState } from 'react';
import { CalendarClock, Video } from 'lucide-react';
import { useAsignarEvento, useCalendarioPendientes, useEstadoCalendario, useIgnorarEvento } from '../../hooks/clienteDashboard';
import { ErrorBox, btnGhost, btnPrimary, inputClass } from './ui';
import { cuando, horario, textoInvitados } from './reunionesCalendario';

function Evento({ ev, clientes }) {
  const [clienteId, setClienteId] = useState('');
  const [recordar, setRecordar] = useState(true);
  const asignar = useAsignarEvento();
  const ignorar = useIgnorarEvento();
  const ocupado = asignar.isPending || ignorar.isPending;

  const descartar = (siempre) => {
    const texto = siempre
      ? 'Este evento y los próximos con esos mismos invitados dejarán de mostrarse aquí. Siguen en Google Calendar. ¿Seguir?'
      : 'Este evento dejará de mostrarse aquí (sigue en Google Calendar). ¿Seguir?';
    if (window.confirm(texto)) ignorar.mutate({ evento: ev.evento_id, siempre });
  };

  return (
    <li className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm text-white font-medium">{ev.titulo || 'Reunión'}</span>
        <span className="text-xs text-[#c6d4e1] capitalize">{cuando(ev.inicio)} · {horario(ev.inicio, ev.fin)}</span>
      </div>
      <p className="text-xs text-[#9aafc3] break-words">Invitados: {textoInvitados(ev.invitados)}</p>
      {ev.meet_url && (
        <a href={ev.meet_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#67c8f3] hover:underline">
          <Video className="w-3.5 h-3.5" /> Enlace de la videollamada
        </a>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${inputClass} !w-auto max-w-[240px]`} value={clienteId} onChange={(e) => setClienteId(e.target.value)}
          aria-label={`Cliente de la reunión «${ev.titulo || 'Reunión'}»`}>
          <option value="" className="bg-[#0c1a2c]">¿De qué cliente es?</option>
          {clientes.map((c) => <option key={c.id} value={c.id} className="bg-[#0c1a2c]">{c.nombre}</option>)}
        </select>
        <button type="button" className={btnPrimary} disabled={!clienteId || ocupado}
          onClick={() => asignar.mutate({ evento: ev.evento_id, clienteId, recordar })}>
          Asignar
        </button>
        <label className="flex items-center gap-1.5 text-xs text-[#c6d4e1]">
          <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
          Recordar estos correos para ese cliente
        </label>
        <span className="ml-auto flex items-center gap-2">
          <button type="button" className={btnGhost} disabled={ocupado} onClick={() => descartar(false)}>No es de un cliente</button>
          <button type="button" className="text-xs text-[#9aafc3] hover:text-white underline disabled:opacity-50" disabled={ocupado} onClick={() => descartar(true)}>
            Ignorar siempre a estos invitados
          </button>
        </span>
      </div>
      <ErrorBox error={asignar.error || ignorar.error} />
    </li>
  );
}

/** Amber box with the events waiting for a client. Renders nothing when there are none. */
export function EventosSinCliente({ clientes }) {
  const pendientes = useCalendarioPendientes();
  const lista = pendientes.data ?? [];
  const activos = (clientes ?? []).filter((c) => c.activo !== false);
  if (!lista.length) return null;
  return (
    <div className="rounded-xl border border-amber-400/40 p-3 space-y-2" role="region" aria-label="Reuniones del calendario sin cliente">
      <div className="flex items-center gap-2 text-amber-200 text-sm font-medium">
        <CalendarClock className="w-4 h-4" />
        {lista.length === 1 ? '1 reunión del calendario sin cliente' : `${lista.length} reuniones del calendario sin cliente`}
      </div>
      <p className="text-xs text-[#9aafc3]">
        Tienen invitados que no reconocemos. Elige el cliente y quedan en sus «Reuniones»; la próxima vez, esos correos se asocian solos.
      </p>
      <ul className="space-y-2">{lista.map((ev) => <Evento key={ev.evento_id} ev={ev} clientes={activos} />)}</ul>
    </div>
  );
}

/** One line: when the calendar was last read, or why it can't be read. */
export function EstadoCalendario() {
  const q = useEstadoCalendario();
  const l = q.data;
  if (q.isLoading) return null;
  if (!l) return <p className="text-[11px] text-[#9aafc3]">Calendario: todavía no se ha leído (se revisa cada 10 minutos).</p>;
  if (l.sinMigracion) {
    return <p className="text-[11px] text-amber-200">Falta correr las migraciones 20261207170100 a 20261207170400 (calendario_reuniones) en Supabase.</p>;
  }
  if (l.estado === 'error') {
    return <p className="text-[11px] text-amber-200" role="status">No se pudo leer el Google Calendar: {l.detalle || 'error desconocido'}</p>;
  }
  const hora = new Date(l.procesada_at ?? l.created_at).toLocaleString('es-CL', {
    timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return <p className="text-[11px] text-[#9aafc3]">Google Calendar revisado el {hora}. Solo se importan reuniones con invitados externos.</p>;
}
