// Monthly routines of the team (tables in supabase/migrations/20261222120000_tareas_rutinas.sql).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { hoyISO } from './tareas';

// Months are stored as their first day: 'AAAA-MM-01'.
export const mesActual = () => `${hoyISO().slice(0, 7)}-01`;

export function moverMes(mes, n) {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

export function nombreMes(mes) {
  const texto = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${mes}T00:00:00Z`));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Date a routine is due in that month (day 31 = last day). Only for routines with `dia`.
export function venceEl(r, mes) {
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${mes.slice(0, 8)}${String(Math.min(r.dia, ultimo)).padStart(2, '0')}`;
}

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

// Routines in force that month, each with its check (`hecha`, or null).
export function useRutinas(mes) {
  return useQuery({
    queryKey: ['tareas', 'rutinas', mes],
    refetchInterval: 60 * 1000,
    queryFn: async () => {
      const [rutinas, hechas] = await Promise.all([
        unwrap(supabase.from('tareas_rutinas').select('*')
          .lte('desde', mes).or(`hasta.is.null,hasta.gte.${mes}`).order('created_at')),
        unwrap(supabase.from('tareas_rutinas_hechas').select('*').eq('mes', mes)),
      ]);
      const porRutina = new Map(hechas.map((h) => [h.rutina_id, h]));
      return rutinas.map((r) => ({ ...r, hecha: porRutina.get(r.id) || null }));
    },
  });
}

function useMutacionRutina(mutationFn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: ['tareas', 'rutinas'] }),
  });
}

export function useMarcarRutina(mes) {
  return useMutacionRutina(({ id, hecha }) => unwrap(
    hecha
      // ignoreDuplicates: if a teammate ticked it first, their check stays.
      ? supabase.from('tareas_rutinas_hechas').upsert({ rutina_id: id, mes }, { onConflict: 'rutina_id,mes', ignoreDuplicates: true })
      : supabase.from('tareas_rutinas_hechas').delete().eq('rutina_id', id).eq('mes', mes),
  ));
}

export function useGuardarRutina() {
  return useMutacionRutina(({ id, ...datos }) => unwrap(
    id
      ? supabase.from('tareas_rutinas').update(datos).eq('id', id)
      : supabase.from('tareas_rutinas').insert(datos),
  ));
}

// Stops a routine from `mes` on, keeping earlier months as they were. If it is already
// ticked in `mes`, that month keeps it. With no month left to keep, it is deleted.
export function useQuitarRutina(mes) {
  return useMutacionRutina((r) => {
    const hasta = r.hecha ? mes : moverMes(mes, -1);
    return unwrap(
      hasta < r.desde
        ? supabase.from('tareas_rutinas').delete().eq('id', r.id)
        : supabase.from('tareas_rutinas').update({ hasta }).eq('id', r.id),
    );
  });
}
