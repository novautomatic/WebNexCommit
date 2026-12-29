// Chatbots → Auditoría → Derivaciones: ¿cada derivación a una persona terminó en venta?
// Es el dato que decide si se cobra comisión por gestión del bot (solo dueños). La IA sugiere,
// una persona confirma. Datos: back /nexcommit/derivaciones (src/hooks/auditoria.js).
import { useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, HelpCircle, Sparkles, Undo2, XCircle } from 'lucide-react';
import { LIMITE_DERIVACIONES, useDerivaciones, useMarcarDerivacion, useResumenDerivaciones } from '../../hooks/auditoria';
import { ErrorBox, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from '../tareas/ui';
import { Kpi, Vacio } from '../google/graficos';
import { AyudaDerivaciones } from './AyudaDerivaciones';
import { PERIODO_POR_DEFECTO, atajosPeriodo, describirPeriodo, errorDePeriodo, hoyChile } from './periodoDerivaciones';

const FILTROS = [
  { id: 'por_revisar', label: 'Por revisar', ayuda: 'Pendientes que la IA ve como venta probable o dudosas' },
  { id: 'pendientes', label: 'Pendientes' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'sin_venta', label: 'Sin venta' },
  { id: 'todas', label: 'Todas' },
];

const CANALES = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Messenger', messenger: 'Messenger', web: 'Web' };
const VERDE = '#3ecf8e';
const AMBAR = '#fab219';
const GRIS = '#9aafc3';
const ROJO = '#f87171';

const RESULTADO = {
  pendiente: { label: 'Pendiente', color: AMBAR },
  venta: { label: 'Se vendió', color: VERDE },
  sin_venta: { label: 'No se vendió', color: ROJO },
  sin_dato: { label: 'Sin dato', color: GRIS },
};
const SUGERENCIA = {
  venta_probable: { label: 'IA: venta probable', color: VERDE, confirma: 'venta' },
  sin_venta: { label: 'IA: sin venta', color: ROJO, confirma: 'sin_venta' },
  dudosa: { label: 'IA: dudosa', color: AMBAR, confirma: null },
};
const ORIGEN = {
  carrito: 'pago detectado en el carrito',
  inferido: 'sugerencia de la IA confirmada',
  manual: 'marcado a mano',
};

const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
function hace(iso) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (Number.isNaN(d)) return '';
  return d <= 0 ? 'hoy' : d === 1 ? 'hace 1 día' : `hace ${d} días`;
}
const fecha = (iso) => new Date(iso).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });

// Edición de un resultado: monto (solo venta) y nota opcionales.
function Editor({ fila, resultado, onGuardar, onCancelar, guardando }) {
  const [monto, setMonto] = useState(fila.resultado === 'venta' && fila.monto != null ? String(fila.monto) : '');
  const [nota, setNota] = useState(fila.nota || '');
  const esVenta = resultado === 'venta';
  return (
    <form
      className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-3"
      onSubmit={(e) => { e.preventDefault(); onGuardar({ monto: esVenta ? monto : '', nota }); }}
    >
      <p className="text-sm text-white">Marcar como <strong style={{ color: RESULTADO[resultado].color }}>{RESULTADO[resultado].label.toLowerCase()}</strong></p>
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        {esVenta && (
          <div>
            <label className={labelClass} htmlFor={`monto-${fila.conversacion_id}`}>Monto (CLP, opcional)</label>
            <input id={`monto-${fila.conversacion_id}`} className={inputClass} inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value.replace(/[^\d.]/g, ''))} placeholder="45990" />
          </div>
        )}
        <div className={esVenta ? '' : 'sm:col-span-2'}>
          <label className={labelClass} htmlFor={`nota-${fila.conversacion_id}`}>Nota (opcional)</label>
          <input id={`nota-${fila.conversacion_id}`} className={inputClass} maxLength={1000} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Cómo lo supiste: transferencia, la clienta confirmó…" />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancelar}>Cancelar</button>
        <button type="submit" className={btnPrimary} disabled={guardando}>Guardar</button>
      </div>
    </form>
  );
}

function Fila({ fila, chatbot }) {
  const marcar = useMarcarDerivacion(chatbot);
  const [editando, setEditando] = useState(null); // resultado elegido, o null
  const sug = SUGERENCIA[fila.sugerencia];
  const res = RESULTADO[fila.resultado] || RESULTADO.pendiente;
  const pendiente = fila.resultado === 'pendiente';

  const guardar = (resultado, extra = {}) => marcar.mutate(
    {
      conversacionId: fila.conversacion_id,
      resultado,
      // El back solo lo toma como «confirmó la IA» si el resultado coincide con la sugerencia.
      desde_sugerencia: sug?.confirma === resultado,
      ...extra,
    },
    { onSuccess: () => setEditando(null) },
  );

  const boton = (resultado, Icono, texto) => {
    const sugerido = sug?.confirma === resultado;
    return (
      <button
        type="button"
        onClick={() => setEditando(resultado)}
        className={`${btnGhost} ${sugerido ? '!border-[#3ecf8e]/50 !text-white' : ''}`}
        title={sugerido ? 'Coincide con lo que sugirió la IA' : undefined}
      >
        <Icono className="w-4 h-4" aria-hidden="true" /> {texto}{sugerido && <Sparkles className="w-3.5 h-3.5 text-[#fab219]" aria-label="sugerido por la IA" />}
      </button>
    );
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Pill color={res.color}>{res.label}{fila.resultado === 'venta' && fila.monto != null ? ` · ${clp(fila.monto)}` : ''}</Pill>
        <Pill color={GRIS}>{CANALES[fila.canal] || fila.canal || 'chat'}</Pill>
        <span className="text-xs text-[#9aafc3]" title={fecha(fila.derivada_at)}>{fecha(fila.derivada_at)} · {hace(fila.derivada_at)}</span>
        <a href={fila.enlace} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-[#67c8f3] hover:underline">
          Abrir conversación <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </div>
      <p className="mt-1 text-sm text-white">{fila.motivo || 'Derivada a una persona'}</p>

      {sug && pendiente && (
        <p className="mt-1 text-xs text-[#9aafc3]">
          <Pill color={sug.color}>{sug.label}</Pill>{fila.sugerencia_razon ? ` ${fila.sugerencia_razon}` : ''}
        </p>
      )}
      {!pendiente && (
        <p className="mt-1 text-xs text-[#9aafc3]">
          {ORIGEN[fila.origen_resultado] || 'marcado'}{fila.resuelto_por_email ? ` por ${fila.resuelto_por_email}` : ''}{fila.resuelto_at ? ` · ${fecha(fila.resuelto_at)}` : ''}
          {fila.nota ? ` · «${fila.nota}»` : ''}
        </p>
      )}

      {editando ? (
        <Editor fila={fila} resultado={editando} guardando={marcar.isPending} onCancelar={() => setEditando(null)}
          onGuardar={({ monto, nota }) => guardar(editando, { ...(monto ? { monto: Number(monto) } : {}), nota })} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {boton('venta', CheckCircle2, 'Se vendió')}
          {boton('sin_venta', XCircle, 'No se vendió')}
          {boton('sin_dato', HelpCircle, 'No sé')}
          {!pendiente && (
            <button type="button" className={btnGhost} disabled={marcar.isPending}
              onClick={() => { if (window.confirm('¿Volver esta derivación a «pendiente»?')) guardar('pendiente'); }}>
              <Undo2 className="w-4 h-4" aria-hidden="true" /> Volver a pendiente
            </button>
          )}
        </div>
      )}
      <div className="mt-2"><ErrorBox error={marcar.error} /></div>
    </li>
  );
}

// Período: atajos (ciclos de auditoría de 20 a 20) o fechas a mano. Por defecto, desde el ciclo
// anterior hasta hoy, que es lo que se audita; «Todo el historial» sigue disponible.
function SelectorPeriodo({ atajos, periodo, borrador, onElegir, onFechas }) {
  const personalizado = periodo.id === 'fechas';
  const fecha = 'rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-xs text-white';
  return (
    <div className="space-y-2">
      <nav className="flex flex-wrap items-center gap-2" aria-label="Período de las derivaciones">
        <span className="text-xs text-[#9aafc3]">Período</span>
        {atajos.map((a) => (
          <button key={a.id} type="button" title={a.ayuda} aria-pressed={periodo.id === a.id} onClick={() => onElegir(a)}
            className={`px-3 py-1.5 rounded-full text-xs border ${periodo.id === a.id ? 'border-[#fab219] bg-[#fab219]/15 text-white' : 'border-white/10 text-[#9aafc3] hover:text-white'}`}>
            {a.label}
          </button>
        ))}
        <button type="button" aria-pressed={personalizado} onClick={() => onFechas({ desde: periodo.desde, hasta: periodo.hasta })}
          className={`px-3 py-1.5 rounded-full text-xs border ${personalizado ? 'border-[#fab219] bg-[#fab219]/15 text-white' : 'border-white/10 text-[#9aafc3] hover:text-white'}`}>
          Fechas…
        </button>
      </nav>
      {personalizado && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#9aafc3]">
          <label htmlFor="deriv-desde">Desde</label>
          <input id="deriv-desde" type="date" className={fecha} value={borrador.desde} max={borrador.hasta || undefined}
            onChange={(e) => onFechas({ desde: e.target.value, hasta: borrador.hasta })} />
          <label htmlFor="deriv-hasta">Hasta</label>
          <input id="deriv-hasta" type="date" className={fecha} value={borrador.hasta} min={borrador.desde || undefined}
            onChange={(e) => onFechas({ desde: borrador.desde, hasta: e.target.value })} />
          <span>(ambos días incluidos; vacío = sin límite)</span>
        </div>
      )}
    </div>
  );
}

export function VistaDerivaciones({ chatbot }) {
  const [filtro, setFiltro] = useState('por_revisar');
  const hoy = hoyChile();
  const atajos = useMemo(() => atajosPeriodo(hoy), [hoy]);
  // `periodo` es el que se consulta; `borrador` son las fechas escritas a mano, que solo pasan a
  // `periodo` cuando son válidas (así nunca se consulta con fechas a medio escribir).
  const inicial = atajos.find((x) => x.id === PERIODO_POR_DEFECTO);
  const [periodo, setPeriodo] = useState({ id: inicial.id, desde: inicial.desde, hasta: inicial.hasta });
  const [borrador, setBorrador] = useState({ desde: inicial.desde, hasta: inicial.hasta });
  const errorPeriodo = periodo.id === 'fechas' ? errorDePeriodo(borrador) : null;
  const rango = { desde: periodo.desde, hasta: periodo.hasta };
  const { data: filas, isLoading, error } = useDerivaciones(chatbot, filtro, rango);
  const { data: r } = useResumenDerivaciones(chatbot, rango);
  const monto = Object.entries(r?.monto_vendido || {}).map(([m, v]) => (m === 'CLP' ? clp(v) : `${m} ${Number(v).toLocaleString('es-CL')}`)).join(' · ');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-xs text-[#9aafc3] max-w-3xl">
          ¿Cada derivación a una persona terminó en venta? La IA lee la conversación y sugiere; <strong className="text-white">tú confirmas</strong>.
          Un pago en el carrito del bot se marca solo. Este dato decide si se cobra comisión por gestión del bot: verifícalo con la clienta o en la tienda antes de marcar.
        </p>
        <AyudaDerivaciones />
      </div>

      <SelectorPeriodo atajos={atajos} periodo={periodo} borrador={borrador}
        onElegir={(a) => { setPeriodo({ id: a.id, desde: a.desde, hasta: a.hasta }); setBorrador({ desde: a.desde, hasta: a.hasta }); }}
        onFechas={(f) => {
          setBorrador(f);
          setPeriodo((p) => (errorDePeriodo(f) ? { ...p, id: 'fechas' } : { id: 'fechas', desde: f.desde, hasta: f.hasta }));
        }} />
      {errorPeriodo
        ? <p className="text-xs text-[#f87171]" role="alert">{errorPeriodo}</p>
        : <p className="text-xs text-[#9aafc3]">Mostrando derivaciones {describirPeriodo(periodo)}. Las cifras de abajo y la lista siguen este período.</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi titulo="Derivadas" valor={r ? r.total : '–'} />
        <Kpi titulo="Se vendieron" valor={r ? r.venta : '–'} estado={r?.venta ? 'bien' : undefined} detalle={monto || undefined} />
        <Kpi titulo="No se vendieron" valor={r ? r.sin_venta : '–'} />
        <Kpi titulo="Por revisar" valor={r ? r.por_revisar : '–'} estado={r?.por_revisar ? 'mejorar' : undefined} detalle="venta probable o dudosa" />
        <Kpi titulo="Pendientes" valor={r ? r.pendiente : '–'} />
        <Kpi titulo="Conversión" valor={r?.conversion != null ? `${String(r.conversion).replace('.', ',')}%` : '–'} detalle="vendidas / (vendidas + sin venta)" />
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filtro de derivaciones">
        {FILTROS.map((f) => (
          <button key={f.id} type="button" title={f.ayuda} aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}
            className={`px-3 py-1.5 rounded-full text-xs border ${filtro === f.id ? 'border-[#3987e5] bg-[#3987e5]/15 text-white' : 'border-white/10 text-[#9aafc3] hover:text-white'}`}>
            {f.label}
          </button>
        ))}
      </nav>

      {isLoading && <div className="text-sm text-[#9aafc3] py-6 text-center">Cargando derivaciones…</div>}
      {error && <ErrorBox error={error} />}
      {filas && (
        <section className={card}>
          {filas.length === 0
            ? <Vacio>{filtro === 'por_revisar' ? 'Nada por revisar en este período: no hay derivaciones pendientes con venta probable o dudosa.' : 'No hay derivaciones en este filtro y período.'}</Vacio>
            : <ul className="divide-y divide-white/5">{filas.map((f) => <Fila key={f.conversacion_id} fila={f} chatbot={chatbot} />)}</ul>}
          {filas.length >= LIMITE_DERIVACIONES && (
            <p className="px-4 py-2 text-xs text-[#fab219]">Se muestran las {LIMITE_DERIVACIONES} más recientes: acota el período para ver el resto.</p>
          )}
        </section>
      )}
    </div>
  );
}
