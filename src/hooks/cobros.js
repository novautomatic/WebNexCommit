// Datos del panel → Cobros (solo dueños, RLS es_dueno()). Se lee y escribe
// directo en Supabase: mensualidades (`cobros_clientes`), cobros (`cobros`),
// planes de cuotas, pagos y sus abonos, borradores de correo y configuración.
// El envío del correo al cliente pasa por el back de Agente-Next
// (/nexcommit/cobros), que es quien habla con Gmail.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { CREADOR_API } from '../config/creador';

const API = CREADOR_API.replace(/\/creador$/, '');
const BUCKET = 'cobros';

const tabla = async (consulta) => {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return data;
};

async function back(ruta, { metodo = 'POST', cuerpo = {} } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`${API}/nexcommit/cobros${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${session?.access_token || ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `El servidor respondió ${res.status}`);
  return data;
}

// ─── Lecturas ─────────────────────────────────────────────────────────────────
export function useCobrosConfig() {
  return useQuery({ queryKey: ['cobros', 'config'], queryFn: () => tabla(supabase.from('cobros_config').select('*').maybeSingle()) });
}

// Cuentas de los socios para los cobros indirectos (sin IVA).
export function useCuentasCobro() {
  return useQuery({ queryKey: ['cobros', 'cuentas'], queryFn: () => tabla(supabase.from('cobros_cuentas').select('*').order('nombre')) });
}

export function useCobrosMensuales() {
  return useQuery({ queryKey: ['cobros', 'mensuales'], queryFn: () => tabla(supabase.from('cobros_clientes').select('*').order('dia_cobro')) });
}

// Todos los cobros: son pocos (clientes × meses) y así el tablero, el mes y el
// estado de cuenta salen de la misma lista.
export function useTodosCobros() {
  return useQuery({
    queryKey: ['cobros', 'todos'],
    queryFn: () => tabla(supabase.from('cobros').select('*').order('fecha_cobro', { ascending: true, nullsFirst: false })),
    refetchInterval: 5 * 60_000,
  });
}

export function usePagos() {
  return useQuery({
    queryKey: ['cobros', 'pagos'],
    queryFn: () => tabla(supabase.from('pagos').select('*, aplicaciones:pagos_aplicaciones(cobro_id, monto)').order('fecha', { ascending: false })),
  });
}

export function usePlanesCobro() {
  return useQuery({ queryKey: ['cobros', 'planes'], queryFn: () => tabla(supabase.from('cobros_planes').select('*').order('created_at', { ascending: false })) });
}

export function useCorreosCobro() {
  return useQuery({
    queryKey: ['cobros', 'correos'],
    queryFn: () => tabla(supabase.from('cobros_correos').select('*').order('created_at', { ascending: false }).limit(200)),
    refetchInterval: 60_000,
  });
}

export function useCotizacionesAceptadas() {
  return useQuery({
    queryKey: ['cobros', 'cotizaciones'],
    queryFn: () => tabla(supabase.from('cotizaciones')
      .select('id, numero, titulo, cliente_id, cliente_nombre, datos, total_unico, total_mensual, estado, updated_at')
      .eq('estado', 'aceptada').order('updated_at', { ascending: false })),
  });
}

// Deuda por cliente (función SQL; a quien no es dueño le devuelve vacío).
export function useDeudasClientes() {
  return useQuery({ queryKey: ['cobros', 'deudas'], queryFn: () => tabla(supabase.rpc('cobros_deudas')), staleTime: 60_000 });
}

// ─── Escrituras ───────────────────────────────────────────────────────────────
function useMutar(fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cobros'] });
      qc.invalidateQueries({ queryKey: ['tareas', 'clientes'] });
    },
  });
}

const upsert = (nombre) => ({ id, ...campos }) => tabla(
  id ? supabase.from(nombre).update(campos).eq('id', id).select().single()
    : supabase.from(nombre).insert(campos).select().single(),
);

export const useGuardarCobroMensual = () => useMutar(upsert('cobros_clientes'));
export const useBorrarCobroMensual = () => useMutar((id) => tabla(supabase.from('cobros_clientes').delete().eq('id', id)));
export const useGuardarCobro = () => useMutar(upsert('cobros'));
export const useBorrarCobro = () => useMutar((id) => tabla(supabase.from('cobros').delete().eq('id', id)));
export const useGuardarConfigCobros = () => useMutar((campos) => tabla(
  supabase.from('cobros_config').update({ ...campos, updated_at: new Date().toISOString() }).eq('id', true).select().single(),
));
export const useGuardarCuentaCobro = () => useMutar(upsert('cobros_cuentas'));
export const useBorrarCuentaCobro = () => useMutar((id) => tabla(supabase.from('cobros_cuentas').delete().eq('id', id)));
export const useCorreoCobrosCliente =() => useMutar(({ id, correo }) => tabla(
  supabase.from('clientes').update({ correo_cobros: correo?.trim() || null }).eq('id', id),
));

// p_aplicar = [{ cobro_id, monto }]
export const useRegistrarPago = () => useMutar((p) => tabla(supabase.rpc('cobro_pago_registrar', {
  p_cliente: p.cliente_id, p_fecha: p.fecha, p_monto: p.monto, p_medio: p.medio,
  p_referencia: p.referencia || null, p_notas: p.notas || null, p_aplicar: p.aplicar,
})));
export const useBorrarPago = () => useMutar((id) => tabla(supabase.from('pagos').delete().eq('id', id)));

export const usePrepararCorreo = () => useMutar(({ cobro_id, tipo = 'aviso' }) => tabla(
  supabase.rpc('cobro_correo_preparar', { p_cobro: cobro_id, p_tipo: tipo }),
));
export const useGuardarCorreo = () => useMutar(({ id, ...campos }) => tabla(supabase.from('cobros_correos').update(campos).eq('id', id)));
export const useEnviarCorreoCobro = () => useMutar((id) => back(`/correos/${id}/enviar`));

// Plan de cuotas: el plan + sus cuotas (+ la mensualidad, si la trae).
export const useCrearPlan = () => useMutar(async ({ plan, cuotas, mensualidad }) => {
  const creado = await tabla(supabase.from('cobros_planes').insert(plan).select().single());
  if (cuotas.length) {
    await tabla(supabase.from('cobros').insert(cuotas.map((c, i) => ({ ...c, plan_id: creado.id, cuota_orden: i + 1, cliente_id: plan.cliente_id }))));
  }
  if (mensualidad) await tabla(supabase.from('cobros_clientes').insert({ ...mensualidad, cliente_id: plan.cliente_id }));
  return creado;
});
export const useBorrarPlan = () => useMutar((id) => tabla(supabase.from('cobros_planes').delete().eq('id', id)));

// Factura en PDF: <cobro_id>/<marca>-<archivo>.pdf en el bucket privado `cobros`.
export const useSubirFactura = () => useMutar(async ({ cobro, archivo }) => {
  const nombre = `${cobro.id}/${Date.now().toString(36)}-${archivo.name.replace(/[^A-Za-z0-9._-]/g, '-')}`;
  const { error } = await supabase.storage.from(BUCKET).upload(nombre, archivo, { contentType: 'application/pdf' });
  if (error) throw new Error(error.message);
  if (cobro.factura_path) await supabase.storage.from(BUCKET).remove([cobro.factura_path]);
  return tabla(supabase.from('cobros').update({ factura_path: nombre }).eq('id', cobro.id));
});

export async function abrirFactura(path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error) throw new Error(error.message);
  window.open(data.signedUrl, '_blank', 'noopener');
}
