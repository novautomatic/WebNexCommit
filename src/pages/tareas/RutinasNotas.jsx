// Notes shared by the team at the top of Tareas → Recurrentes, collapsed by default.
import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useGuardarNotasRutinas, useNotasRutinas } from '../../hooks/rutinas';
import { ErrorBox, btnGhost, btnPrimary, card, inputClass } from './ui';

export default function RutinasNotas() {
  const notas = useNotasRutinas();
  const guardar = useGuardarNotasRutinas();
  const [abierta, setAbierta] = useState(false);
  const [borrador, setBorrador] = useState(null); // null = not editing
  const texto = notas.data ?? '';
  const Flecha = abierta ? ChevronDown : ChevronRight;

  const enviar = (e) => {
    e.preventDefault();
    guardar.mutate(borrador.trim(), { onSuccess: () => setBorrador(null) });
  };

  return (
    <div className={`${card} px-4 py-2`}>
      <button type="button" className="flex items-center gap-2 w-full text-left text-sm font-semibold text-white" aria-expanded={abierta} onClick={() => setAbierta((a) => !a)}>
        <Flecha className="w-4 h-4 shrink-0 text-[#9aafc3]" /> Notas
      </button>
      {abierta && (notas.error ? (
        <div className="mt-2 space-y-1">
          <ErrorBox error={notas.error} />
          <p className="text-xs text-[#9aafc3]">
            Si es la primera vez, falta ejecutar en Supabase la migración <code>20261229120000_tareas_rutinas_notas.sql</code>.
          </p>
        </div>
      ) : notas.isLoading ? (
        <p className="mt-2 text-sm text-[#9aafc3]">Cargando…</p>
      ) : borrador === null ? (
        <div className="mt-2 pb-1">
          <p className="text-sm text-[#9aafc3] whitespace-pre-line break-words">{texto || 'Sin notas todavía.'}</p>
          <button type="button" className="mt-2 text-xs text-[#67c8f3] hover:underline" onClick={() => { guardar.reset(); setBorrador(texto); }}>
            Editar
          </button>
        </div>
      ) : (
        <form onSubmit={enviar} className="mt-2 pb-1 space-y-2">
          <textarea className={inputClass} rows={8} maxLength={5000} value={borrador} onChange={(e) => setBorrador(e.target.value)} aria-label="Notas" autoFocus />
          <ErrorBox error={guardar.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setBorrador(null)}>Cancelar</button>
            <button type="submit" className={btnPrimary} disabled={guardar.isPending}>
              {guardar.isPending ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      ))}
    </div>
  );
}
