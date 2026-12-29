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

export const DIAS_SEMANA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export function moverDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 1 = lunes … 7 = domingo.
const diaSemana = (fecha) => new Date(`${fecha}T00:00:00Z`).getUTCDay() || 7;
export const lunesDe = (fecha) => moverDias(fecha, 1 - diaSemana(fecha));

// Dates of a weekly routine within a month, from the day it was created until it was removed.
function fechasSemanales(r, mes) {
  const creada = new Date(r.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const inicio = creada > r.desde ? creada : r.desde;
  const fechas = [];
  for (let f = moverDias(mes, (r.dia_semana - diaSemana(mes) + 7) % 7); f < moverMes(mes, 1); f = moverDias(f, 7)) {
    if (f >= inicio) fechas.push(f);
  }
  return fechas;
}

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

// Routines in force that month. Each brings its `checks`: one for the month, or one per week.
export function useRutinas(mes) {
  return useQuery({
    queryKey: ['tareas', 'rutinas', mes],
    refetchInterval: 60 * 1000,
    queryFn: async () => {
      const [rutinas, hechas] = await Promise.all([
        unwrap(supabase.from('tareas_rutinas').select('*')
          .lte('desde', mes).or(`hasta.is.null,hasta.gte.${mes}`).order('created_at')),
        // `mes` holds the period: the 1st of the month, or the Monday of the week.
        unwrap(supabase.from('tareas_rutinas_hechas').select('*')
          .gte('mes', lunesDe(mes)).lt('mes', moverMes(mes, 1))),
      ]);
      const hecha = new Map(hechas.map((h) => [`${h.rutina_id} ${h.mes}`, h]));
      const check = (r, periodo, fecha) => ({ periodo, fecha, hecha: hecha.get(`${r.id} ${periodo}`) || null });
      return rutinas
        .map((r) => ({
          ...r,
          checks: r.dia_semana
            ? fechasSemanales(r, mes)
              .map((f) => check(r, lunesDe(f), f))
              .filter((c) => c.hecha || !r.corte || c.fecha < r.corte)
            : [check(r, mes, r.dia ? venceEl(r, mes) : null)],
        }))
        .filter((r) => r.checks.length > 0);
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

export function useMarcarRutina() {
  return useMutacionRutina(({ id, periodo, hecha }) => unwrap(
    hecha
      // ignoreDuplicates: if a teammate ticked it first, their check stays.
      ? supabase.from('tareas_rutinas_hechas').upsert({ rutina_id: id, mes: periodo }, { onConflict: 'rutina_id,mes', ignoreDuplicates: true })
      : supabase.from('tareas_rutinas_hechas').delete().eq('rutina_id', id).eq('mes', periodo),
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
// A weekly one stops from today (or from the month being viewed, if it is another one).
// Deleted altogether if it was never ticked, or if it had already been stopped.
export function useQuitarRutina(mes) {
  return useMutacionRutina(async (r) => {
    const borrar = () => unwrap(supabase.from('tareas_rutinas').delete().eq('id', r.id));
    if (r.hasta) return borrar();
    const marcas = await unwrap(supabase.from('tareas_rutinas_hechas').select('mes').eq('rutina_id', r.id).limit(1));
    if (marcas.length === 0) return borrar();
    if (r.dia_semana) {
      const corte = mes === mesActual() ? hoyISO() : mes;
      const ultimoMes = `${moverDias(corte, -1).slice(0, 7)}-01`;
      // Ticks of the viewed month stay visible.
      const hasta = r.checks.some((c) => c.hecha) && mes > ultimoMes ? mes : ultimoMes;
      return hasta < r.desde
        ? borrar()
        : unwrap(supabase.from('tareas_rutinas').update({ hasta, corte }).eq('id', r.id));
    }
    const hasta = r.checks[0].hecha ? mes : moverMes(mes, -1);
    return hasta < r.desde
      ? borrar()
      : unwrap(supabase.from('tareas_rutinas').update({ hasta }).eq('id', r.id));
  });
}

// Shared notes of the tab (one row for the whole team).
export function useNotasRutinas() {
  return useQuery({
    queryKey: ['tareas', 'rutinas', 'notas'],
    queryFn: async () => (await unwrap(supabase.from('tareas_rutinas_notas').select('texto').maybeSingle()))?.texto ?? '',
  });
}

export function useGuardarNotasRutinas() {
  return useMutacionRutina((texto) => unwrap(
    supabase.from('tareas_rutinas_notas').upsert({ id: true, texto, updated_at: new Date().toISOString() }),
  ));
}
