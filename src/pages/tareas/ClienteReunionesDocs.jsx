// Two sections of the per-client dashboard (panel → Clientes → a client):
//   · Reuniones: what was said in each meeting (date, who, notes, agreements). Internal only.
//     Meetings scheduled in the Google Calendar of nexcommit@gmail.com (with external guests) show
//     up on their own: «Próximas», then «Por anotar» once they are over, then the history.
//   · Contrato y documentos clave: contract, quotes and other relevant files, attached in one
//     place. They are the same files as the «Documentos» explorer below (same private bucket and
//     visibility rule: internal unless marked «Lo ve el cliente»).
// Migrations: 20261207130000_cliente_reuniones_y_documentos_clave.sql, 20261207170100…170400_calendario_reuniones_*.sql.
import React, { useState } from 'react';
import { CalendarDays, Download, Eye, EyeOff, FileText, Pencil, Plus, Trash2, Upload, Video } from 'lucide-react';
import { useBorrarReunion, useGuardarReunion, useMoverReunion } from '../../hooks/clienteDashboard';
import { useClientes } from '../../hooks/tareas';
import { abrirDocumento, textoError, useAccionesEquipo } from '../../hooks/archivosCliente';
import { ErrorBox, Modal, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from './ui';
import { EstadoCalendario } from './CalendarioReuniones';
import { cuando, horario, separarReuniones, tieneTexto } from './reunionesCalendario';

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
const peso = (b) => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

function Seccion({ titulo, nota, extra, children }) {
  return (
    <section className={`${card} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-white font-semibold">{titulo}</h2>
        {extra}
      </div>
      {nota && <p className="text-xs text-[#9aafc3] mt-1 mb-3">{nota}</p>}
      {children}
    </section>
  );
}

// ─── Reuniones ──────────────────────────────────────────────────────────────

export function Reuniones({ clienteId, reuniones, error }) {
  const [editando, setEditando] = useState(null); // null | 'nueva' | a meeting
  const borrar = useBorrarReunion();
  const clientes = useClientes();
  const { proximas, porAnotar, historial } = separarReuniones(reuniones);
  const [ultima, ...anteriores] = historial;
  const hayAlgo = reuniones.length > 0;

  const quitar = (r) => {
    const texto = r.origen === 'calendario'
      ? `¿Quitar «${r.titulo || 'esta reunión'}» de las reuniones de este cliente?${tieneTexto(r) ? ' Se pierden las notas que escribiste.' : ''} Sigue en Google Calendar y no volverá a aparecer aquí.`
      : `¿Borrar las notas de la reunión del ${fechaCorta(`${r.fecha}T12:00:00`)}? No se puede deshacer.`;
    if (window.confirm(texto)) borrar.mutate(r.id);
  };
  const acciones = (r) => ({ onEditar: () => setEditando(r), onBorrar: () => quitar(r) });

  return (
    <Seccion
      titulo="Reuniones"
      nota="Lo que se habló con el cliente. Es interno: el cliente no lo ve. Las reuniones que agendas en el calendario de nexcommit@gmail.com con el cliente aparecen solas: cuando pasen, anota lo que se habló. Las que no reconocemos quedan en la lista «Todos los clientes» hasta que las asignes."
      extra={!error && (
        <button type="button" className={btnPrimary} onClick={() => setEditando('nueva')}>
          <Plus className="w-4 h-4" /> Anotar reunión
        </button>
      )}
    >
      {error && <p className="text-sm text-amber-200 rounded-lg border border-amber-400/40 bg-amber-400/5 px-3 py-2">{error}</p>}
      <ErrorBox error={borrar.error} />
      {!error && (
        <div className="space-y-3 mb-3">
          <EstadoCalendario />
        </div>
      )}
      {!error && !hayAlgo && <p className="text-sm text-[#9aafc3]">Todavía no hay reuniones anotadas.</p>}

      {porAnotar.length > 0 && (
        <div className="mb-4 space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-amber-300">Por anotar ({porAnotar.length})</p>
          {porAnotar.map((r) => (
            <FilaCalendario key={r.id} r={r} destacada onAbrir={() => setEditando(r)} onBorrar={() => quitar(r)}
              boton="Anotar lo que se habló" />
          ))}
        </div>
      )}

      {proximas.length > 0 && (
        <div className="mb-4 space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-[#67c8f3]">Próximas ({proximas.length})</p>
          {proximas.map((r) => (
            <FilaCalendario key={r.id} r={r} onAbrir={() => setEditando(r)} onBorrar={() => quitar(r)}
              boton={tieneTexto(r) ? 'Ver notas' : 'Preparar notas'} />
          ))}
        </div>
      )}

      {ultima && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-[#67c8f3] mb-1.5">Última reunión</p>
          <Nota r={ultima} {...acciones(ultima)} clientes={clientes.data} clienteId={clienteId} />
        </>
      )}

      {anteriores.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-[#9aafc3]">Anteriores ({anteriores.length})</p>
          {anteriores.map((r) => (
            <details key={r.id} className="rounded-lg border border-white/10 group">
              <summary className="cursor-pointer px-3 py-2 text-sm text-white flex flex-wrap items-center gap-x-3">
                <span>{fechaCorta(`${r.fecha}T12:00:00`)}</span>
                {r.titulo && <span className="text-[#9aafc3] truncate">{r.titulo}</span>}
                {r.cancelada_at && <Pill color="#94a3b8">Cancelada</Pill>}
              </summary>
              <div className="px-3 pb-3">
                <Nota r={r} {...acciones(r)} clientes={clientes.data} clienteId={clienteId} sinBorde />
              </div>
            </details>
          ))}
        </div>
      )}

      {editando && (
        <ReunionForm
          clienteId={clienteId}
          reunion={editando === 'nueva' ? null : editando}
          onClose={() => setEditando(null)}
        />
      )}
    </Seccion>
  );
}

// A calendar meeting that is coming up or still has nothing written: one click opens the notes.
function FilaCalendario({ r, destacada, onAbrir, onBorrar, boton }) {
  return (
    <article className={`rounded-lg border p-3 ${destacada ? 'border-amber-400/40 bg-amber-400/5' : 'border-white/10'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm text-white font-medium flex items-center gap-2">
            <CalendarDays className="w-4 h-4 shrink-0 text-[#9aafc3]" />
            <span className="truncate">{r.titulo || 'Reunión'}</span>
          </div>
          <div className="text-xs text-[#c6d4e1] capitalize ml-6">{cuando(r.inicio)} · {horario(r.inicio, r.fin)}</div>
          {r.asistentes && <div className="text-xs text-[#9aafc3] ml-6">Con: {r.asistentes}</div>}
          {r.meet_url && (
            <a href={r.meet_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-[#67c8f3] hover:underline ml-6">
              <Video className="w-3.5 h-3.5" /> Entrar a la videollamada
            </a>
          )}
        </div>
        <span className="flex items-center gap-3">
          <button type="button" className={btnGhost} onClick={onAbrir}>{boton}</button>
          <button type="button" onClick={onBorrar} aria-label="Quitar la reunión" className="text-[#9aafc3] hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
        </span>
      </div>
    </article>
  );
}

function Nota({ r, onEditar, onBorrar, sinBorde, clientes, clienteId }) {
  const mover = useMoverReunion();
  const delCalendario = r.origen === 'calendario';
  return (
    <article className={sinBorde ? 'space-y-2' : 'rounded-lg border border-white/10 p-3 space-y-2'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm text-white font-medium flex flex-wrap items-center gap-x-2">
            <span>{fechaCorta(`${r.fecha}T12:00:00`)}{delCalendario && r.inicio ? ` · ${horario(r.inicio, r.fin)}` : ''}{r.titulo ? ` · ${r.titulo}` : ''}</span>
            {r.cancelada_at && <Pill color="#94a3b8">Cancelada</Pill>}
          </div>
          {r.asistentes && <div className="text-xs text-[#9aafc3]">Con: {r.asistentes}</div>}
        </div>
        <span className="flex items-center gap-3 text-[#9aafc3]">
          <button type="button" onClick={onEditar} aria-label="Editar la reunión" className="hover:text-white"><Pencil className="w-4 h-4" /></button>
          <button type="button" onClick={onBorrar} aria-label="Borrar la reunión" className="hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
        </span>
      </div>
      {r.notas && <p className="text-sm text-[#c6d4e1] whitespace-pre-line break-words">{r.notas}</p>}
      {r.acuerdos && (
        <div className="rounded-md bg-white/5 px-3 py-2">
          <div className="text-xs font-medium text-[#9aafc3] mb-0.5">Acuerdos y próximos pasos</div>
          <p className="text-sm text-white whitespace-pre-line break-words">{r.acuerdos}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#9aafc3]">
        <span>
          {delCalendario ? 'Viene del Google Calendar' : `Anotada por ${r.creada_por || '—'}`}
          {r.actualizada_por && r.updated_at !== r.created_at ? ` · editada por ${r.actualizada_por}` : ''}
        </span>
        {delCalendario && clientes?.length > 1 && (
          <select className="rounded-md border border-white/10 bg-[#0c1a2c] px-2 py-0.5 text-[11px] text-[#c6d4e1]" value="" disabled={mover.isPending}
            aria-label="Mover esta reunión a otro cliente"
            onChange={(e) => {
              const c = clientes.find((x) => x.id === e.target.value);
              if (c && window.confirm(`¿Mover esta reunión (con sus notas) a ${c.nombre}?`)) mover.mutate({ id: r.id, clienteId: c.id });
            }}>
            <option value="">Mover a otro cliente…</option>
            {clientes.filter((c) => c.id !== clienteId && c.activo !== false).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        )}
      </div>
      <ErrorBox error={mover.error} />
    </article>
  );
}

function ReunionForm({ clienteId, reunion, onClose }) {
  const guardar = useGuardarReunion();
  const [f, setF] = useState({
    fecha: reunion?.fecha ?? hoy(),
    titulo: reunion?.titulo ?? '',
    asistentes: reunion?.asistentes ?? '',
    notas: reunion?.notas ?? '',
    acuerdos: reunion?.acuerdos ?? '',
  });
  const delCalendario = reunion?.origen === 'calendario';
  const cambiar = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const enviar = (e) => {
    e.preventDefault();
    guardar.mutate({ id: reunion?.id, clienteId, ...f }, { onSuccess: onClose });
  };

  return (
    <Modal titulo={reunion ? 'Editar reunión' : 'Anotar reunión'} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        {delCalendario && reunion.inicio && (
          <p className="text-xs text-[#9aafc3] capitalize">
            Agendada en Google Calendar: {cuando(reunion.inicio)} · {horario(reunion.inicio, reunion.fin)}. Si la mueven allá, aquí se actualiza sola y tus notas se conservan.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className={labelClass} htmlFor="reu-fecha">Fecha</label>
            <input id="reu-fecha" type="date" required className={inputClass} value={f.fecha} onChange={cambiar('fecha')}
              disabled={delCalendario} title={delCalendario ? 'La fecha viene del Google Calendar: se cambia allá.' : undefined} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="reu-titulo">Tema (opcional)</label>
            <input id="reu-titulo" className={inputClass} maxLength={200} placeholder="Ej.: Revisión del avance de la web" value={f.titulo} onChange={cambiar('titulo')} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="reu-asistentes">Quiénes estuvieron (opcional)</label>
          <input id="reu-asistentes" className={inputClass} maxLength={500} placeholder="Ej.: María (cliente), JP, Camila" value={f.asistentes} onChange={cambiar('asistentes')} />
        </div>
        <div>
          <label className={labelClass} htmlFor="reu-notas">Qué se habló</label>
          <textarea id="reu-notas" required={!delCalendario} rows={9} maxLength={20000} className={inputClass} value={f.notas} onChange={cambiar('notas')}
            placeholder="Todo lo que se conversó: pedidos del cliente, dudas, cambios, plazos, lo que le preocupa…" />
        </div>
        <div>
          <label className={labelClass} htmlFor="reu-acuerdos">Acuerdos y próximos pasos (opcional)</label>
          <textarea id="reu-acuerdos" rows={4} maxLength={10000} className={inputClass} value={f.acuerdos} onChange={cambiar('acuerdos')}
            placeholder="Qué quedó de hacer, quién y para cuándo." />
        </div>
        <ErrorBox error={guardar.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button type="submit" className={btnPrimary} disabled={guardar.isPending || (!delCalendario && !f.notas.trim())}>
            {guardar.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Contrato y documentos clave ────────────────────────────────────────────

const CATEGORIAS = {
  contrato: { label: 'Contrato', color: '#e0a64b' },
  cotizacion: { label: 'Cotización / propuesta', color: '#67c8f3' },
  otro: { label: 'Otro documento relevante', color: '#9085e9' },
};
const ORDEN = Object.keys(CATEGORIAS);

export function DocumentosClave({ clienteId, documentos }) {
  const acciones = useAccionesEquipo(clienteId);
  const [categoria, setCategoria] = useState('contrato');
  const [progreso, setProgreso] = useState('');
  const [error, setError] = useState('');

  const claves = documentos
    .filter((d) => d.categoria)
    .sort((a, b) => ORDEN.indexOf(a.categoria) - ORDEN.indexOf(b.categoria) || b.created_at.localeCompare(a.created_at));
  const sueltos = documentos.filter((d) => !d.categoria).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const ocupado = acciones.ocupado || Boolean(progreso);

  const intentar = async (fn) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(textoError(e));
    }
  };

  const subir = async (lista) => {
    const files = [...lista];
    setError('');
    for (let i = 0; i < files.length; i += 1) {
      setProgreso(files.length > 1 ? `Subiendo ${i + 1} de ${files.length}…` : 'Subiendo…');
      try {
        // Internal by default; the file lands in «Inicio» of the Documentos explorer.
        const id = await acciones.subir(files[i], null, false);
        await acciones.categoria({ id }, categoria);
      } catch (e) {
        setError(textoError(e));
        break;
      }
    }
    setProgreso('');
  };

  return (
    <Seccion
      titulo="Contrato y documentos clave"
      nota="Adjunta aquí el contrato, la cotización aceptada y lo demás importante de este cliente. Son internos (el cliente no los ve) salvo que lo marques «Lo ve el cliente». También aparecen en «Documentos», más abajo."
    >
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select className={`${inputClass} !w-auto`} value={categoria} onChange={(e) => setCategoria(e.target.value)} aria-label="Qué tipo de documento vas a subir">
          {ORDEN.map((k) => <option key={k} value={k} className="bg-[#0c1a2c]">{CATEGORIAS[k].label}</option>)}
        </select>
        <label className={`${btnPrimary} cursor-pointer ${ocupado ? 'opacity-50 pointer-events-none' : ''}`}>
          <Upload className="w-4 h-4" /> {progreso || 'Adjuntar archivo'}
          <input type="file" multiple className="sr-only" disabled={ocupado} onChange={(e) => { subir(e.target.files); e.target.value = ''; }} />
        </label>
        {sueltos.length > 0 && (
          <select className={`${inputClass} !w-auto max-w-[220px]`} value="" disabled={ocupado}
            aria-label="Marcar como clave un documento que ya subiste"
            onChange={(e) => { const doc = sueltos.find((d) => d.id === e.target.value); if (doc) intentar(() => acciones.categoria(doc, categoria)); }}>
            <option value="" className="bg-[#0c1a2c]">Marcar uno ya subido…</option>
            {sueltos.map((d) => <option key={d.id} value={d.id} className="bg-[#0c1a2c]">{d.nombre}</option>)}
          </select>
        )}
      </div>
      {error && <p className="text-sm text-red-300 mb-2" role="alert">{error}</p>}

      {!claves.length && <p className="text-sm text-[#9aafc3]">Todavía no hay contrato ni documentos clave adjuntos.</p>}
      <ul className="divide-y divide-white/5">
        {claves.map((d) => (
          <li key={d.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <FileText className="w-5 h-5 shrink-0 text-[#9aafc3]" />
            <div className="flex-1 min-w-[160px]">
              <button type="button" onClick={() => intentar(() => abrirDocumento(d.ruta, d.nombre))}
                className="text-sm text-white text-left truncate max-w-full hover:underline" title={d.nombre}>{d.nombre}</button>
              <div className="text-xs text-[#9aafc3]">
                {[peso(d.tamano), fechaCorta(d.created_at), d.subido_por_nombre && `subió ${d.subido_por_nombre}`].filter(Boolean).join(' · ')}
              </div>
            </div>
            <Pill color={CATEGORIAS[d.categoria].color}>{CATEGORIAS[d.categoria].label}</Pill>
            <span className="flex items-center gap-2 text-[#9aafc3]">
              {d.origen !== 'cliente' ? (
                <button type="button" className="flex items-center gap-1 text-xs hover:text-white" disabled={ocupado}
                  onClick={() => intentar(() => acciones.visible(d, !d.visible_cliente))}
                  title={d.visible_cliente ? 'El cliente lo ve. Clic para ocultarlo.' : 'Solo el equipo lo ve. Clic para compartirlo con el cliente.'}>
                  {d.visible_cliente ? <><Eye className="w-4 h-4 text-emerald-400" /> Lo ve el cliente</> : <><EyeOff className="w-4 h-4" /> Interno</>}
                </button>
              ) : <span className="text-xs">Lo subió el cliente</span>}
              <select className="rounded-md border border-white/10 bg-[#0c1a2c] px-2 py-1 text-xs text-[#c6d4e1]" value="" disabled={ocupado}
                aria-label={`Cambiar el tipo de ${d.nombre}`}
                onChange={(e) => { const v = e.target.value; if (v) intentar(() => acciones.categoria(d, v === '__quitar' ? null : v)); }}>
                <option value="">Cambiar tipo…</option>
                {ORDEN.filter((k) => k !== d.categoria).map((k) => <option key={k} value={k}>{CATEGORIAS[k].label}</option>)}
                <option value="__quitar">Quitar de documentos clave</option>
              </select>
              <button type="button" onClick={() => intentar(() => abrirDocumento(d.ruta, d.nombre))} aria-label={`Descargar ${d.nombre}`} className="hover:text-white">
                <Download className="w-4 h-4" />
              </button>
              <button type="button" aria-label={`Borrar ${d.nombre}`} className="hover:text-red-400" disabled={ocupado}
                onClick={() => window.confirm(`¿Borrar «${d.nombre}»? Se elimina el archivo y no se puede deshacer.`) && intentar(() => acciones.borrar(d))}>
                <Trash2 className="w-4 h-4" />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}
