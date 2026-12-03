import React, { useState } from 'react';
import { Archive, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  estaAbierta, estaVencida, normalizarRepo, resolverClientes,
  useBorrarProyecto, useGuardarCliente, useGuardarProyecto, useGuardarRepos, useVincularClientes,
} from '../../hooks/tareas';
import { ErrorBox, Modal, Pill, btnGhost, btnPrimary, card, inputClass, labelClass } from './ui';
import ClienteSelector from './ClienteSelector';

export default function ProyectosVista({ proyectos, tareas, clientes, vinculos, repos = [], onNuevaTarea, onVerProyecto }) {
  const [editando, setEditando] = useState(null); // null | {} | proyecto
  const [verArchivados, setVerArchivados] = useState(false);
  // Areas have their own tab; this one is for GitHub repos.
  const visibles = proyectos.filter((p) => p.tipo !== 'area' && (verArchivados || !p.archivado));
  const cliente = Object.fromEntries(clientes.map((c) => [c.id, c]));
  const clientesDe = (proyectoId) =>
    vinculos.filter((v) => v.proyecto_id === proyectoId).map((v) => cliente[v.cliente_id]).filter(Boolean);

  // Repos de GitHub de un proyecto, el principal primero (la tabla ya viene ordenada).
  const reposDe = (p) => {
    const lista = repos.filter((r) => r.proyecto_id === p.id).map((r) => r.repo);
    return lista.length ? lista : p.github_repo ? [p.github_repo] : [];
  };

  const stats = (id) => {
    const delProyecto = tareas.filter((t) => t.proyecto_id === id);
    return {
      total: delProyecto.length,
      abiertas: delProyecto.filter(estaAbierta).length,
      vencidas: delProyecto.filter(estaVencida).length,
    };
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <label className="flex items-center gap-2 text-sm text-[#9aafc3]">
          <input type="checkbox" checked={verArchivados} onChange={(e) => setVerArchivados(e.target.checked)} />
          Mostrar archivados
        </label>
        <p className="text-xs text-[#9aafc3] flex-1 min-w-[220px]">
          Cada proyecto agrupa uno o más repositorios de GitHub. Los repos con issues aparecen solos; agrega aquí uno que aún no tenga.
        </p>
        <button type="button" className={btnPrimary} onClick={() => setEditando({})}>
          <Plus className="w-4 h-4" /> Agregar proyecto
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibles.map((p) => {
          const s = stats(p.id);
          return (
            <div key={p.id} className={`${card} p-4 flex flex-col gap-3 ${p.archivado ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => onVerProyecto(p.id)} className="text-left">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                    <span className="text-white font-semibold hover:underline">{p.nombre}</span>
                  </div>
                  {p.descripcion && <p className="text-xs text-[#9aafc3] mt-1">{p.descripcion}</p>}
                </button>
                <button type="button" onClick={() => setEditando(p)} className="text-[#9aafc3] hover:text-white" aria-label={`Editar ${p.nombre}`}>
                  <Pencil className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.es_interno && <Pill color="#67c8f3">Interno</Pill>}
                {clientesDe(p.id).map((c) => <Pill key={c.id} color={c.color}>Cliente: {c.nombre}</Pill>)}
                {p.es_cliente && !clientesDe(p.id).length && <Pill color="#e0a64b">Cliente</Pill>}
                {p.archivado && <Pill color="#64748b">Archivado</Pill>}
                {(p.etiquetas || []).map((t) => <Pill key={t} color="#9aafc3">{t}</Pill>)}
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-white">{s.abiertas} <span className="text-[#9aafc3]">abiertas</span></span>
                {s.vencidas > 0 && <span className="text-red-300">{s.vencidas} vencidas</span>}
                <span className="text-[#9aafc3]">{s.total} en total</span>
              </div>
              {reposDe(p).length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {reposDe(p).map((r) => <span key={r} className="text-xs text-[#9aafc3] break-all">{r}</span>)}
                </div>
              )}
              {!p.archivado && p.github_repo && (
                <button type="button" className={`${btnGhost} self-start`} onClick={() => onNuevaTarea(p.id)}>
                  <Plus className="w-4 h-4" /> Tarea en este proyecto
                </button>
              )}
            </div>
          );
        })}
      </div>

      {editando && (
        <ProyectoForm
          proyecto={editando}
          reposActuales={editando.id ? reposDe(editando) : []}
          totalTareas={editando.id ? stats(editando.id).total : 0}
          clientes={clientes}
          vinculados={editando.id ? clientesDe(editando.id) : []}
          onClose={() => setEditando(null)}
        />
      )}
    </div>
  );
}

function ProyectoForm({ proyecto, reposActuales, totalTareas, clientes, vinculados, onClose }) {
  const guardar = useGuardarProyecto();
  const guardarRepos = useGuardarRepos();
  const borrar = useBorrarProyecto();
  // Si el guardado falla a medias en un proyecto nuevo, el reintento actualiza el ya creado.
  const [creadoId, setCreadoId] = useState(null);
  const [repos, setRepos] = useState(() => (reposActuales.length ? reposActuales : ['']));
  const [errorRepos, setErrorRepos] = useState(null);
  const crearCliente = useGuardarCliente();
  const vincular = useVincularClientes();
  const [seleccion, setSeleccion] = useState(() => vinculados.map((c) => ({ id: c.id, nombre: c.nombre })));
  const [f, setF] = useState({
    nombre: proyecto.nombre || '',
    descripcion: proyecto.descripcion || '',
    color: proyecto.color || '#248bde',
    etiquetas: (proyecto.etiquetas || []).join(', '),
    es_cliente: Boolean(proyecto.es_cliente),
    archivado: Boolean(proyecto.archivado),
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const cambiarRepo = (i, valor) => setRepos((r) => r.map((x, j) => (j === i ? valor : x)));
  const quitarRepo = (i) => setRepos((r) => (r.length > 1 ? r.filter((_, j) => j !== i) : ['']));
  const hacerPrincipal = (i) => setRepos((r) => [r[i], ...r.filter((_, j) => j !== i)]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setErrorRepos(null);
    const escritos = repos.map((r) => r.trim()).filter(Boolean);
    const invalido = escritos.find((r) => !normalizarRepo(r));
    if (invalido) return setErrorRepos(`«${invalido}» no es un repositorio válido. Usa dueño/repo o la URL de GitHub.`);
    const lista = [...new Set(escritos.map(normalizarRepo))];
    if (!lista.length) return setErrorRepos('Agrega al menos un repositorio de GitHub.');

    const id = proyecto.id || creadoId;
    const guardado = await guardar.mutateAsync(
      {
        id,
        nombre: f.nombre.trim(),
        descripcion: f.descripcion.trim() || null,
        color: f.color,
        etiquetas: f.etiquetas.split(',').map((s) => s.trim()).filter(Boolean),
        // Al crear, el principal viaja con el insert; el resto y los cambios, por proyecto_guardar_repos.
        ...(id ? {} : { github_repo: lista[0] }),
        es_cliente: f.es_cliente || seleccion.length > 0,
        archivado: f.archivado,
      },
    );
    if (!id) setCreadoId(guardado.id);
    await guardarRepos.mutateAsync({ proyecto_id: guardado.id, repos: lista });
    const elegidos = await resolverClientes(seleccion, crearCliente);
    const antes = new Set(vinculados.map((c) => c.id));
    const ahora = new Set(elegidos.map((c) => c.id));
    await vincular.mutateAsync({
      agregar: [...ahora].filter((id) => !antes.has(id)).map((cliente_id) => ({ proyecto_id: guardado.id, cliente_id })),
      quitar: [...antes].filter((id) => !ahora.has(id)).map((cliente_id) => ({ proyecto_id: guardado.id, cliente_id })),
    });
    onClose();
  };
  const ocupado = guardar.isPending || guardarRepos.isPending || crearCliente.isPending || vincular.isPending || borrar.isPending;

  const onBorrar = async () => {
    if (!window.confirm(`¿Borrar el proyecto «${proyecto.nombre}»? No se puede deshacer.`)) return;
    await borrar.mutateAsync(proyecto.id);
    onClose();
  };

  return (
    <Modal titulo={proyecto.id ? `Editar ${proyecto.nombre}` : 'Nuevo proyecto'} onClose={onClose} ancho="max-w-lg">
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label className={labelClass} htmlFor="p-nombre">Nombre</label>
            <input id="p-nombre" className={inputClass} value={f.nombre} onChange={set('nombre')} required autoFocus />
          </div>
          <div>
            <label className={labelClass} htmlFor="p-color">Color</label>
            <input id="p-color" type="color" className="h-[38px] w-14 rounded-lg bg-transparent border border-white/10" value={f.color} onChange={set('color')} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="p-desc">Descripción</label>
          <input id="p-desc" className={inputClass} value={f.descripcion} onChange={set('descripcion')} />
        </div>
        <div>
          <span className={labelClass}>Clientes</span>
          <ClienteSelector clientes={clientes} seleccion={seleccion} onChange={setSeleccion} />
        </div>
        <div>
          <label className={labelClass} htmlFor="p-tags">Otras etiquetas (separadas por coma)</label>
          <input id="p-tags" className={inputClass} value={f.etiquetas} onChange={set('etiquetas')} />
        </div>
        <div>
          <span className={labelClass}>Repositorios de GitHub</span>
          <div className="space-y-2">
            {repos.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <input className={inputClass} value={r} onChange={(e) => cambiarRepo(i, e.target.value)}
                  placeholder="novautomatic/mi-repo o URL de GitHub" aria-label={`Repositorio ${i + 1}`} />
                {i === 0 ? (
                  <span className="text-[11px] text-[#67c8f3] whitespace-nowrap" title="Aquí se crean las tareas nuevas">Principal</span>
                ) : (
                  <button type="button" className="text-[11px] text-[#9aafc3] hover:text-white whitespace-nowrap underline-offset-2 hover:underline"
                    onClick={() => hacerPrincipal(i)} disabled={!normalizarRepo(r)}>
                    Hacer principal
                  </button>
                )}
                <button type="button" className="text-[#9aafc3] hover:text-red-300 disabled:opacity-30" onClick={() => quitarRepo(i)}
                  disabled={repos.length === 1 && !r} aria-label={`Quitar repositorio ${i + 1}`}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className={`${btnGhost} mt-2`} onClick={() => setRepos((r) => [...r, ''])}>
            <Plus className="w-4 h-4" /> Agregar otro repositorio
          </button>
          <p className="text-xs text-[#9aafc3] mt-1.5">
            Las tareas de todos estos repos aparecen en el proyecto. Las tareas nuevas se crean en el principal.
            Un repo con tareas ya sincronizadas no se puede quitar.
          </p>
        </div>
        <div className="flex gap-6 text-sm text-[#9aafc3]">
          <label className="flex items-center gap-2"><input type="checkbox" checked={f.es_cliente} onChange={set('es_cliente')} /> Es de un cliente</label>
          {proyecto.id && (
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.archivado} onChange={set('archivado')} /> <Archive className="w-3.5 h-3.5" /> Archivado</label>
          )}
        </div>
        <ErrorBox error={errorRepos ? new Error(errorRepos) : guardar.error || guardarRepos.error || crearCliente.error || vincular.error || borrar.error} />
        <div className="flex items-center justify-between gap-2">
          <div>
            {proyecto.id && !proyecto.es_interno && (
              <button type="button" className={`${btnGhost} text-red-300`} onClick={onBorrar} disabled={ocupado || totalTareas > 0}
                title={totalTareas > 0 ? `Tiene ${totalTareas} tarea(s): márcalo como Archivado en vez de borrarlo` : 'Borrar el proyecto'}>
                <Trash2 className="w-4 h-4" /> Borrar
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button className={btnPrimary} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
