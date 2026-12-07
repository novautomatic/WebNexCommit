// Data layer for the NexCommit task system (tables in supabase/migrations/20261007120000_sistema_tareas.sql).
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';

// State colors validated for the dark panel surface (#0d1e30) with the dataviz
// palette checker, in the stacking order used by the charts:
// completada → en revisión → en progreso → pendiente → bloqueada.
export const ESTADOS = [
  { id: 'pendiente', label: 'Pendiente', color: '#3987e5' },
  { id: 'en_progreso', label: 'En progreso', color: '#c98500' },
  { id: 'en_revision', label: 'En revisión', color: '#9085e9' },
  { id: 'bloqueada', label: 'Bloqueada', color: '#e66767' },
  { id: 'completada', label: 'Completada', color: '#199e70' },
  { id: 'cancelada', label: 'Cancelada', color: '#64748b' },
];
// Order for stacked bars / legends (keeps every adjacent pair distinguishable).
export const ORDEN_GRAFICOS = ['completada', 'en_revision', 'en_progreso', 'pendiente', 'bloqueada'];
export const ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e]));

export const PRIORIDADES = [
  { id: 'urgente', label: 'Urgente', color: '#f87171', peso: 0 },
  { id: 'alta', label: 'Alta', color: '#f59e0b', peso: 1 },
  { id: 'media', label: 'Media', color: '#67c8f3', peso: 2 },
  { id: 'baja', label: 'Baja', color: '#64748b', peso: 3 },
];
export const PRIORIDAD = Object.fromEntries(PRIORIDADES.map((p) => [p.id, p]));

const CERRADAS = new Set(['completada', 'cancelada']);
export const estaAbierta = (t) => !CERRADAS.has(t.estado);

export function hoyISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function ahoraMs() {
  return Date.now();
}

export function enDiasISO(dias) {
  return new Date(ahoraMs() + dias * 86400000).toISOString().slice(0, 10);
}

export function estaVencida(t) {
  return estaAbierta(t) && t.fecha_limite && t.fecha_limite < hoyISO();
}

// "repo#12" label for a task, from its GitHub issue.
export function refGithub(t, proyecto) {
  if (proyecto?.tipo === 'area') return `${proyecto.nombre} #${t.numero}`;
  if (proyecto?.tipo === 'cliente') return `Cliente #${t.numero}`;
  if (!t.github_numero) return 'creando en GitHub…';
  // Con varios repos por proyecto, el nombre sale del issue (su URL), no del repo principal.
  const delIssue = /github\.com\/[^/]+\/([^/]+)\/issues\//.exec(t.github_issue_url || '')?.[1];
  const repo = delIssue || proyecto?.github_repo?.split('/')[1] || proyecto?.nombre || '';
  return `${repo}#${t.github_numero}`;
}

export function formatearFecha(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

export function useMiEquipoId() {
  return useQuery({
    queryKey: ['tareas', 'yo'],
    queryFn: () => unwrap(supabase.rpc('mi_equipo_id')),
    staleTime: 5 * 60 * 1000,
  });
}

export function useEquipo() {
  return useQuery({
    queryKey: ['tareas', 'equipo'],
    queryFn: () => unwrap(supabase.from('equipo').select('*').order('nombre')),
  });
}

export function useProyectos() {
  return useQuery({
    queryKey: ['tareas', 'proyectos'],
    queryFn: () => unwrap(supabase.from('proyectos').select('*').order('nombre')),
  });
}

export function useTareasLista() {
  return useQuery({
    queryKey: ['tareas', 'lista'],
    queryFn: () => unwrap(supabase.from('tareas').select('*').order('orden', { ascending: true })),
  });
}

export function useDetalleTarea(tareaId) {
  return useQuery({
    queryKey: ['tareas', 'detalle', tareaId],
    enabled: Boolean(tareaId),
    queryFn: async () => {
      // Refresh WhatsApp delivery status before reading it (best effort).
      await supabase.rpc('procesar_avisos_whatsapp');
      const [comentarios, historial, avisos] = await Promise.all([
        unwrap(supabase.from('tarea_comentarios').select('*').eq('tarea_id', tareaId).order('created_at')),
        unwrap(supabase.from('tarea_historial').select('*').eq('tarea_id', tareaId).order('created_at', { ascending: false })),
        unwrap(supabase.from('avisos_whatsapp').select('*').eq('tarea_id', tareaId).order('created_at', { ascending: false })),
      ]);
      return { comentarios, historial, avisos };
    },
  });
}

// Keeps the board live: any change by a teammate refreshes the cached lists.
export function useTareasRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    const canal = supabase
      .channel('tareas-panel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tareas' }, () =>
        qc.invalidateQueries({ queryKey: ['tareas', 'lista'] }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tarea_comentarios' }, () =>
        qc.invalidateQueries({ queryKey: ['tareas', 'detalle'] }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'avisos_whatsapp' }, () =>
        qc.invalidateQueries({ queryKey: ['tareas', 'detalle'] }))
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [qc]);
}

function useInvalidar() {
  const qc = useQueryClient();
  return (...keys) => keys.forEach((k) => qc.invalidateQueries({ queryKey: ['tareas', k] }));
}

// Every write goes to GitHub through the tarea_* RPCs; Supabase only keeps the copy.
export function useGuardarTarea() {
  const invalidar = useInvalidar();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, cliente_id, grupal, mover_a_proyecto, ...campos }) => {
      // The associated client is local-only (never goes to GitHub): its own RPC.
      const asignarCliente = (tareaId) =>
        unwrap(supabase.rpc('tarea_asignar_cliente', { p_tarea: tareaId, p_cliente: cliente_id || null }));
      if (id) {
        // «Grupal» también es solo local. Al pasar a grupal primero se quita el responsable
        // (en GitHub, su etiqueta); al volver a individual se marca antes, para que el nuevo
        // responsable reciba su aviso normal.
        if (grupal === false) await unwrap(supabase.rpc('tarea_marcar_grupal', { p_tarea: id, p_grupal: false }));
        if (Object.keys(campos).length) await unwrap(supabase.rpc('tarea_actualizar', { p_tarea: id, p_cambios: campos }));
        if (grupal === true) await unwrap(supabase.rpc('tarea_marcar_grupal', { p_tarea: id, p_grupal: true }));
        if (cliente_id !== undefined) await asignarCliente(id);
        // Tarea de GitHub a otro proyecto = transferir el issue (va al final: GitHub le cambia el número).
        if (mover_a_proyecto) await unwrap(supabase.rpc('tarea_mover_proyecto', { p_tarea: id, p_proyecto: mover_a_proyecto }));
        return null;
      }
      // «Todos»: UNA tarea grupal (sin responsable) que avisa a todo el equipo.
      const nuevaId = await unwrap(grupal
        ? supabase.rpc('tarea_crear_grupal', {
          p_proyecto: campos.proyecto_id,
          p_titulo: campos.titulo,
          p_descripcion: campos.descripcion,
          p_prioridad: campos.prioridad,
          p_estado: campos.estado,
          p_fecha: campos.fecha_limite,
          p_etiquetas: campos.etiquetas,
        })
        : supabase.rpc('tarea_crear', {
          p_proyecto: campos.proyecto_id,
          p_titulo: campos.titulo,
          p_descripcion: campos.descripcion,
          p_responsable: campos.responsable_id,
          p_prioridad: campos.prioridad,
          p_estado: campos.estado,
          p_fecha: campos.fecha_limite,
          p_etiquetas: campos.etiquetas,
        }));
      if (cliente_id && nuevaId) await asignarCliente(nuevaId);
      return nuevaId;
    },
    // Optimistic update so drag & drop feels instant.
    onMutate: async ({ id, mover_a_proyecto, ...campos }) => {
      if (!id) return undefined;
      if (campos.cliente_id === '') campos.cliente_id = null;
      if (mover_a_proyecto) campos.proyecto_id = mover_a_proyecto;
      // Only the client changed: nothing goes to GitHub, so don't show it as syncing.
      const soloCliente = Object.keys(campos).every((k) => k === 'cliente_id' || k === 'grupal');
      await qc.cancelQueries({ queryKey: ['tareas', 'lista'] });
      const previa = qc.getQueryData(['tareas', 'lista']);
      qc.setQueryData(['tareas', 'lista'], (lista = []) =>
        lista.map((t) => (t.id === id ? { ...t, ...campos, ...(soloCliente ? {} : { sync_estado: 'pendiente' }) } : t)));
      return { previa };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previa) qc.setQueryData(['tareas', 'lista'], ctx.previa);
    },
    onSettled: () => invalidar('lista', 'detalle'),
  });
}

export function useComentar() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ tarea_id, texto }) => unwrap(supabase.rpc('tarea_comentar', { p_tarea: tarea_id, p_texto: texto })),
    onSettled: () => invalidar('detalle'),
  });
}

export function useResincronizar() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (tareaId) => unwrap(supabase.rpc('tarea_resincronizar', { p_tarea: tareaId })),
    onSettled: () => invalidar('lista', 'detalle'),
  });
}

// Muestra el estado de la sincronización con GitHub. La sincronización la hace
// solo el cron de la base (cada 2 min): antes cada pestaña abierta disparaba
// github_sync_tick cada 30 s y eso ayudó a saturar la base el 16-11-2026.
export function useSyncGithub() {
  const qc = useQueryClient();
  const estado = useQuery({
    queryKey: ['tareas', 'sync'],
    queryFn: () => unwrap(supabase.from('github_sync_estado').select('*').maybeSingle()),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });
  // Responses land a few seconds after the tick: refresh the lists afterwards.
  const actualizado = estado.dataUpdatedAt;
  useEffect(() => {
    if (!actualizado) return undefined;
    const t = setTimeout(() => {
      qc.invalidateQueries({ queryKey: ['tareas', 'lista'] });
      qc.invalidateQueries({ queryKey: ['tareas', 'detalle'] });
    }, 4000);
    return () => clearTimeout(t);
  }, [actualizado, qc]);
  return estado;
}

export function useReenviarAviso() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (tareaId) => unwrap(supabase.rpc('reenviar_aviso_tarea', { p_tarea: tareaId })),
    onSettled: () => invalidar('detalle'),
  });
}

export function useGuardarProyecto() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, ...campos }) =>
      id
        ? unwrap(supabase.from('proyectos').update(campos).eq('id', id).select().single())
        : unwrap(supabase.from('proyectos').insert(campos).select().single()),
    onSettled: () => invalidar('proyectos'),
  });
}

// Todos los repos de GitHub de cada proyecto (el de orden 0 es el principal, donde se crean
// las tareas nuevas). Migración 20261203140000_proyectos_varios_repos_y_borrar.sql.
export function useProyectoRepos() {
  return useQuery({
    queryKey: ['tareas', 'proyecto_repos'],
    queryFn: () => unwrap(supabase.from('proyecto_repos').select('proyecto_id, repo, orden').order('orden')),
  });
}

export function useGuardarRepos() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ proyecto_id, repos }) => unwrap(supabase.rpc('proyecto_guardar_repos', { p_proyecto: proyecto_id, p_repos: repos })),
    onSettled: () => invalidar('proyectos', 'proyecto_repos'),
  });
}

// Solo proyectos sin tareas, sin claves en la bóveda y no internos (la base lo comprueba y explica).
export function useBorrarProyecto() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.rpc('proyecto_borrar', { p_proyecto: id })),
    onSettled: () => invalidar('proyectos', 'proyecto_repos', 'proyecto_clientes', 'lista'),
  });
}

// «dueño/repo» a partir de una URL de GitHub o del propio «dueño/repo» (null si no es válido).
export function normalizarRepo(texto) {
  const r = String(texto || '')
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/^([^/]+\/[^/]+)\/(issues|pulls?|tree|blob|wiki|actions|releases)(\/.*)?$/i, '$1')
    .replace(/(\.git)?\/*$/, '');
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r) ? r : null;
}

export function useBorrarTareaArea() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.rpc('tarea_borrar_area', { p_tarea: id })),
    onSettled: () => invalidar('lista'),
  });
}

export function useClientes() {
  return useQuery({
    queryKey: ['tareas', 'clientes'],
    queryFn: () => unwrap(supabase.from('clientes').select('*').order('nombre')),
  });
}

export function useProyectoClientes() {
  return useQuery({
    queryKey: ['tareas', 'proyecto_clientes'],
    queryFn: () => unwrap(supabase.from('proyecto_clientes').select('proyecto_id, cliente_id')),
  });
}

export function useGuardarCliente() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ id, ...campos }) =>
      id
        ? unwrap(supabase.from('clientes').update(campos).eq('id', id).select().single())
        : unwrap(supabase.from('clientes').insert(campos).select().single()),
    onSettled: () => invalidar('clientes'),
  });
}

export function useBorrarCliente() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from('clientes').delete().eq('id', id)),
    onSettled: () => invalidar('clientes', 'proyecto_clientes', 'proyectos'),
  });
}

// Emails to clients (migrations 20261015*_clientes_consentimiento_*.sql). Who may
// receive what is enforced in SQL: the panel only asks.
export function useCorreosClientes() {
  return useQuery({
    queryKey: ['tareas', 'cliente_correos'],
    queryFn: async () => {
      await supabase.rpc('procesar_correos_clientes');
      return unwrap(supabase.from('cliente_correos').select('*').order('created_at', { ascending: false }).limit(500));
    },
    // Keep polling while something is still on its way.
    refetchInterval: (q) => (q.state.data?.some((c) => c.estado === 'pendiente') ? 5000 : false),
  });
}

export function useEnviarInvitacion() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (ids) => unwrap(supabase.rpc('cliente_enviar_invitacion', { p_clientes: ids })),
    onSettled: () => invalidar('clientes', 'cliente_correos'),
  });
}

// "Correo permiso en página web" (migration 20261019150000_clientes_permiso_web.sql).
export function useEnviarPermisoWeb() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (ids) => unwrap(supabase.rpc('cliente_enviar_permiso_web', { p_clientes: ids })),
    onSettled: () => invalidar('clientes', 'cliente_correos'),
  });
}

export function useEnviarCampana() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: ({ asunto, cuerpo, ids }) =>
      unwrap(supabase.rpc('clientes_enviar_campana', { p_asunto: asunto, p_cuerpo: cuerpo, p_clientes: ids ?? null })),
    onSettled: () => invalidar('cliente_correos'),
  });
}

// Applies a diff of project↔client links. Pass either a project or a client as the fixed side.
export function useVincularClientes() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async ({ agregar = [], quitar = [] }) => {
      if (agregar.length) await unwrap(supabase.from('proyecto_clientes').upsert(agregar, { ignoreDuplicates: true }));
      for (const { proyecto_id, cliente_id } of quitar) {
        await unwrap(supabase.from('proyecto_clientes').delete().eq('proyecto_id', proyecto_id).eq('cliente_id', cliente_id));
      }
    },
    onSettled: () => invalidar('proyecto_clientes', 'proyectos'),
  });
}

export function useGuardarMiembro() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async ({ id, ...campos }) => {
      const filas = id
        ? await unwrap(supabase.from('equipo').update(campos).eq('id', id).select())
        : await unwrap(supabase.from('equipo').insert(campos).select());
      // RLS turns an unauthorized update into "0 rows" instead of an error.
      if (!filas?.length) throw new Error('Solo un dueño puede editar el equipo.');
      return filas;
    },
    onSettled: () => invalidar('equipo'),
  });
}

// ── Proyectos futuros (migration 20261022150000_ideas_futuras.sql) ───────────
// Ideas without project/owner/date; they become a real task with «Convertir en tarea».
export function useIdeasFuturas() {
  const qc = useQueryClient();
  useEffect(() => {
    const canal = supabase
      .channel('ideas-futuras')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ideas_futuras' }, () =>
        qc.invalidateQueries({ queryKey: ['tareas', 'ideas'] }))
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [qc]);
  return useQuery({
    queryKey: ['tareas', 'ideas'],
    queryFn: () => unwrap(supabase.from('ideas_futuras').select('*').order('created_at', { ascending: false })),
  });
}

export function useGuardarIdea() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async ({ id, ...campos }) => {
      const filas = id
        ? await unwrap(supabase.from('ideas_futuras').update(campos).eq('id', id).select())
        : await unwrap(supabase.from('ideas_futuras').insert(campos).select());
      if (!filas?.length) throw new Error('No se pudo guardar la idea.');
      return filas[0];
    },
    onSettled: () => invalidar('ideas'),
  });
}

export function useBorrarIdea() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from('ideas_futuras').delete().eq('id', id)),
    onSettled: () => invalidar('ideas'),
  });
}

// ── Accesos directos (Configuración) ─────────────────────────────────────────
export function useAccesosDirectos() {
  return useQuery({
    queryKey: ['accesos'],
    queryFn: () =>
      unwrap(supabase.from('accesos_directos').select('*').order('categoria', { nullsFirst: false }).order('orden').order('titulo')),
  });
}

export function useGuardarAcceso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...campos }) => {
      const filas = id
        ? await unwrap(supabase.from('accesos_directos').update(campos).eq('id', id).select())
        : await unwrap(supabase.from('accesos_directos').insert(campos).select());
      if (!filas?.length) throw new Error('No se pudo guardar el acceso directo.');
      return filas;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['accesos'] }),
  });
}

export function useEliminarAcceso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from('accesos_directos').delete().eq('id', id)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['accesos'] }),
  });
}

// Creates the not-yet-saved clients picked in ClienteSelector and returns all with ids.
export async function resolverClientes(seleccion, crear) {
  const resultado = [];
  for (const c of seleccion) {
    if (c.id) resultado.push(c);
    else resultado.push(await crear.mutateAsync({ nombre: c.nombre }));
  }
  return resultado;
}
