// Data layer for the per-client dashboard (panel → Clientes → click a client).
// Migrations 20261022170100…170400_dashboard_cliente_*.sql: webs, documents and
// client replies read from Gmail; 20261207130000_cliente_reuniones_y_documentos_clave.sql:
// meeting notes + key documents (contract…); 20261207170100…170400_calendario_reuniones_*.sql:
// meetings that come from the Google Calendar of nexcommit@gmail.com. Everything else comes from tables the team
// can already read (contacts, client tasks, emails, consents, reviews).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

export function useClienteDashboard(clienteId) {
  return useQuery({
    queryKey: ['cliente-dashboard', clienteId],
    enabled: Boolean(clienteId),
    refetchInterval: 60000,
    queryFn: async () => {
      // Best effort: pull fresh replies / email statuses before reading them.
      await Promise.allSettled([
        supabase.rpc('procesar_correos_clientes'), supabase.rpc('procesar_avisos_tareas_cliente'),
        // Google Calendar: processes the last read and asks for the next one (max. one request every 3 min).
        supabase.rpc('leer_calendario_reuniones'),
      ]);
      const [contactos, tareasCliente, correos, consentimientos, respuestas, documentos, resenas, carpetas, reunionesRes] = await Promise.all([
        unwrap(supabase.from('cliente_contactos').select('*').eq('cliente_id', clienteId).order('nombre')),
        unwrap(supabase.from('tareas_cliente')
          .select('*, encargado:equipo!encargado_id(id, nombre), contacto:cliente_contactos!contacto_id(id, nombre)')
          .eq('cliente_id', clienteId).order('created_at', { ascending: false })),
        unwrap(supabase.from('cliente_correos').select('*').eq('cliente_id', clienteId).order('created_at', { ascending: false }).limit(100)),
        unwrap(supabase.from('cliente_consentimientos').select('*').eq('cliente_id', clienteId).order('created_at', { ascending: false })),
        unwrap(supabase.from('cliente_respuestas').select('*').eq('cliente_id', clienteId).order('fecha', { ascending: false }).limit(100)),
        unwrap(supabase.from('cliente_documentos').select('*').eq('cliente_id', clienteId).order('created_at', { ascending: false })),
        unwrap(supabase.from('resena_solicitudes').select('id, nombre, email, estado, enviada_at, recordatorio_at, respondida_at, created_at')
          .eq('cliente_id', clienteId).order('created_at', { ascending: false })),
        unwrap(supabase.from('cliente_carpetas').select('*').eq('cliente_id', clienteId).order('nombre')),
        // Meetings must not take the whole dashboard down if its migration has not run yet.
        supabase.from('cliente_reuniones').select('*').eq('cliente_id', clienteId)
          .order('fecha', { ascending: false }).order('created_at', { ascending: false }),
      ]);
      const reuniones = reunionesRes.error ? [] : reunionesRes.data;
      const reunionesError = reunionesRes.error
        ? (['42P01', 'PGRST205'].includes(reunionesRes.error.code)
          ? 'Falta correr la migración 20261207130000_cliente_reuniones_y_documentos_clave.sql en Supabase.'
          : reunionesRes.error.message)
        : null;
      const idsTareas = tareasCliente.map((t) => t.id);
      const idsContactos = contactos.map((c) => c.id);
      const [historial, avisos] = await Promise.all([
        idsTareas.length
          ? unwrap(supabase.from('tareas_cliente_historial').select('*').in('tarea_id', idsTareas).order('created_at', { ascending: false }).limit(200))
          : [],
        idsContactos.length
          ? unwrap(supabase.from('tareas_cliente_avisos').select('*').in('contacto_id', idsContactos).order('created_at', { ascending: false }).limit(100))
          : [],
      ]);
      return { contactos, tareasCliente, correos, consentimientos, respuestas, documentos, resenas, carpetas, historial, avisos, reuniones, reunionesError };
    },
  });
}

/** Last Gmail read (to say "revisado hace X min" or show the error). */
export function useUltimaLectura() {
  return useQuery({
    queryKey: ['cliente-dashboard', 'lectura'],
    queryFn: () => unwrap(supabase.from('correo_lecturas').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle()),
    refetchInterval: 60000,
  });
}

/** Replies to the «Powered by» email that a person still has to confirm (all clients). */
export function useRespuestasPorRevisar() {
  return useQuery({
    queryKey: ['cliente-dashboard', 'por-revisar'],
    queryFn: () => unwrap(supabase.from('cliente_respuestas').select('id, cliente_id, fecha')
      .eq('tipo', 'permiso_web').eq('clasificacion', 'dudoso').is('resuelta_at', null)),
    refetchInterval: 120000,
  });
}

function useInvalidar() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['cliente-dashboard'] });
    qc.invalidateQueries({ queryKey: ['tareas', 'clientes'] });
  };
}

export function useResolverRespuesta() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, decision }) => unwrap(supabase.rpc('cliente_respuesta_resolver', { p_respuesta: id, p_decision: decision })),
    onSettled: invalidar,
  });
}

const FALTA_TABLA = ['42P01', 'PGRST205'];

/** Calendar events with external guests that match no client yet (all clients). Fail-soft. */
export function useCalendarioPendientes() {
  return useQuery({
    queryKey: ['cliente-dashboard', 'calendario-pendientes'],
    refetchInterval: 120000,
    queryFn: async () => {
      const { data, error } = await supabase.from('calendario_pendientes').select('*').eq('estado', 'pendiente').order('inicio');
      return error ? [] : data;
    },
  });
}

/**
 * Meetings of ALL clients between two dates (YYYY-MM-DD, both included), for the panel's
 * calendar view. Only the columns the calendar needs; fail-soft if the table is missing.
 */
export function useReunionesEntre(desde, hasta) {
  return useQuery({
    queryKey: ['cliente-dashboard', 'reuniones-entre', desde, hasta],
    refetchInterval: 120000,
    queryFn: async () => {
      const { data, error } = await supabase.from('cliente_reuniones')
        .select('id, cliente_id, fecha, titulo, inicio, fin, origen, cancelada_at, notas, acuerdos')
        .gte('fecha', desde).lte('fecha', hasta).order('inicio', { nullsFirst: false });
      return error ? [] : data;
    },
  });
}

/** Last read of the calendar (to show «revisado hace X min» or the Google error). Fail-soft. */
export function useEstadoCalendario() {
  return useQuery({
    queryKey: ['cliente-dashboard', 'calendario-lectura'],
    refetchInterval: 60000,
    queryFn: async () => {
      const { data, error } = await supabase.from('calendario_lecturas').select('*').in('estado', ['ok', 'error'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) return FALTA_TABLA.includes(error.code) ? { sinMigracion: true } : null;
      return data;
    },
  });
}

/** Pick the client of a calendar event (and remember its guests' emails for next time). */
export function useAsignarEvento() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ evento, clienteId, recordar }) =>
      unwrap(supabase.rpc('calendario_asignar', { p_evento: evento, p_cliente: clienteId, p_recordar: recordar })),
    onSettled: invalidar,
  });
}

/** Drop a calendar event (siempre = also every future event of those same guests). */
export function useIgnorarEvento() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ evento, siempre }) => unwrap(supabase.rpc('calendario_ignorar', { p_evento: evento, p_siempre: siempre })),
    onSettled: invalidar,
  });
}

export function useMoverReunion() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, clienteId }) => unwrap(supabase.rpc('calendario_reunion_mover', { p_reunion: id, p_cliente: clienteId })),
    onSettled: invalidar,
  });
}

/** Create (id null) or edit a meeting note. Internal only: the client never sees it. */
export function useGuardarReunion() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, clienteId, fecha, titulo, asistentes, notas, acuerdos }) =>
      unwrap(supabase.rpc('cliente_reunion_guardar', {
        p_id: id ?? null, p_cliente: clienteId, p_fecha: fecha || null, p_titulo: titulo || null,
        p_asistentes: asistentes || null, p_notas: notas || null, p_acuerdos: acuerdos || null,
      })),
    onSettled: invalidar,
  });
}

export function useBorrarReunion() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.rpc('cliente_reunion_borrar', { p_id: id })),
    onSettled: invalidar,
  });
}

export function useLeerCorreoAhora() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: () => unwrap(supabase.rpc('leer_respuestas_clientes')),
    onSettled: invalidar,
  });
}

/** "dyetales.cl" from "https://www.dyetales.cl/tienda". */
export function dominio(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Accepts "dyetales.cl" or "https://dyetales.cl" and returns a full URL, or null if it isn't one. */
export function normalizarSitio(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  const url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(url);
    if (!u.hostname.includes('.') || /\s/.test(t)) return null;
    return url.slice(0, 300);
  } catch {
    return null;
  }
}
