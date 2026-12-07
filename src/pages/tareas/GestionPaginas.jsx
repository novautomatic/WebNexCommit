// Management sections of the panel (sidebar → Gestión). Each one loads its own data;
// react-query shares the cache with the tasks zone.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useClientes, useEquipo, useProyectoClientes, useProyectoRepos, useProyectos, useTareasLista } from '../../hooks/tareas';
import ProyectosVista from './ProyectosVista';
import ClientesVista from './ClientesVista';
import ClienteDashboard from './ClienteDashboard';
import EquipoVista from './EquipoVista';
import { ErrorBox } from './ui';

function Encabezado({ titulo, children }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-semibold text-white">{titulo}</h1>
      {children && <p className="text-sm text-[#9aafc3] mt-1">{children}</p>}
    </div>
  );
}

function Estado({ consultas, children }) {
  const error = consultas.find((q) => q.error)?.error;
  if (error) return <ErrorBox error={error} />;
  if (consultas.some((q) => q.isLoading)) return <p className="text-[#9aafc3]">Cargando…</p>;
  return children;
}

export function ProyectosPagina({ irA }) {
  const proyectos = useProyectos();
  const tareas = useTareasLista();
  const clientes = useClientes();
  const vinculos = useProyectoClientes();
  const repos = useProyectoRepos();
  return (
    <>
      <Encabezado titulo="Proyectos">Cada proyecto tiene uno o más repositorios de GitHub; sus tareas nacen y se mueven allá.</Encabezado>
      <Estado consultas={[proyectos, tareas, clientes, vinculos, repos]}>
        <ProyectosVista
          proyectos={proyectos.data ?? []}
          tareas={tareas.data ?? []}
          clientes={clientes.data ?? []}
          vinculos={vinculos.data ?? []}
          repos={repos.data ?? []}
          onNuevaTarea={(id) => irA('tablero', { proyecto: id, nueva: id })}
          onVerProyecto={(id) => irA('tablero', { proyecto: id })}
        />
      </Estado>
    </>
  );
}

export function ClientesPagina({ irA }) {
  const [params] = useSearchParams();
  const proyectos = useProyectos();
  const tareas = useTareasLista();
  const clientes = useClientes();
  const vinculos = useProyectoClientes();
  // ?cliente=<id> opens that client's dashboard.
  const abierto = (clientes.data ?? []).find((c) => c.id === params.get('cliente'));
  if (abierto) {
    return (
      <Estado consultas={[proyectos, tareas, clientes, vinculos]}>
        <ClienteDashboard
          key={abierto.id}
          cliente={abierto}
          proyectos={proyectos.data ?? []}
          vinculos={vinculos.data ?? []}
          tareas={tareas.data ?? []}
          irA={irA}
          onVolver={() => irA('clientes')}
        />
      </Estado>
    );
  }
  return (
    <>
      <Encabezado titulo="Clientes">Quién es cliente de qué proyecto, y cuánto trabajo tiene abierto. Haz clic en un cliente para ver su dashboard.</Encabezado>
      <Estado consultas={[proyectos, tareas, clientes, vinculos]}>
        <ClientesVista
          clientes={clientes.data ?? []}
          vinculos={vinculos.data ?? []}
          proyectos={proyectos.data ?? []}
          tareas={tareas.data ?? []}
          onVerProyecto={(id) => irA('tablero', { proyecto: id })}
          onAbrirCliente={(id) => irA('clientes', { cliente: id })}
        />
      </Estado>
    </>
  );
}

export function EquipoPagina() {
  const equipo = useEquipo();
  const tareas = useTareasLista();
  return (
    <>
      <Encabezado titulo="Equipo" />
      <Estado consultas={[equipo, tareas]}>
        <EquipoVista equipo={equipo.data ?? []} tareas={tareas.data ?? []} />
      </Estado>
    </>
  );
}
