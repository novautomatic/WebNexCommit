import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound, Mic, Wand2 } from 'lucide-react';
import SEO from '../components/SEO';
import ProtectedRoute from '../components/ProtectedRoute';
import { useBuzonEstado, useDejarEnBuzon } from '../hooks/boveda';
import { useClientes, useProyectoClientes, useProyectos } from '../hooks/tareas';
import { sellarParaBuzon } from '../lib/boveda';
import { parsearAcceso } from '../lib/parsearAcceso';
import { ErrorBox, btnGhost, btnPrimary, card, inputClass, labelClass } from './tareas/ui';

// Quick capture for the team (phone-friendly, add it to the home screen): leave a key in the
// vault's drop-box WITHOUT the email code or the master password. The key is encrypted in this
// browser with the vault's public key, so only someone who opens the vault can read it.
// Migrations: 20261221120100 / 20261221120200_boveda_buzon_*.sql. Docs: docs/boveda-buzon.md.

const VACIO = { sitio: '', usuario: '', clave: '', notas: '', proyecto_id: '' };

function Formulario() {
  const { data: estado, isLoading, error } = useBuzonEstado();
  const dejar = useDejarEnBuzon();
  const { data: proyectos = [] } = useProyectos();
  const { data: clientes = [] } = useClientes();
  const { data: vinculos = [] } = useProyectoClientes();
  const [texto, setTexto] = useState('');
  const [f, setF] = useState(VACIO);
  const [verClave, setVerClave] = useState(false);
  const [errorLocal, setErrorLocal] = useState(null);
  const [guardadas, setGuardadas] = useState(0);
  const [recienGuardada, setRecienGuardada] = useState(false);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const opciones = useMemo(() => {
    const clientesDe = (id) =>
      vinculos.filter((v) => v.proyecto_id === id).map((v) => clientes.find((c) => c.id === v.cliente_id)?.nombre).filter(Boolean);
    return proyectos
      .filter((p) => !p.archivado)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      .map((p) => ({ id: p.id, texto: `${p.nombre}${clientesDe(p.id).length ? ` · ${clientesDe(p.id).join(', ')}` : ''}` }));
  }, [proyectos, clientes, vinculos]);

  const ordenar = () => {
    const r = parsearAcceso(texto);
    setF((x) => ({ ...x, sitio: r.sitio || x.sitio, usuario: r.usuario || x.usuario, clave: r.clave || x.clave, notas: r.notas || x.notas }));
    setVerClave(true);
  };

  const enviar = async (e) => {
    e.preventDefault();
    setErrorLocal(null);
    if (!f.sitio.trim() || !f.clave) return setErrorLocal(new Error('Faltan la web o servicio y la clave.'));
    try {
      const sobre = await sellarParaBuzon(estado.publica, {
        sitio: f.sitio.trim(),
        usuario: f.usuario.trim(),
        clave: f.clave,
        notas: f.notas.trim(),
      });
      await dejar.mutateAsync({ p_sobre: sobre, p_proyecto: f.proyecto_id || null, p_via: 'pagina' });
      setGuardadas((n) => n + 1);
      setRecienGuardada(true);
      setTexto('');
      setF({ ...VACIO, proyecto_id: f.proyecto_id }); // the next key is usually for the same client
      setVerClave(false);
    } catch (err) {
      setErrorLocal(err);
    }
  };

  let cuerpo;
  if (isLoading) cuerpo = <p className="text-sm text-[#9aafc3]">Cargando…</p>;
  else if (error) {
    cuerpo = (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
        El buzón no está disponible todavía (falta correr las migraciones <code>boveda_buzon_1</code> y <code>boveda_buzon_2</code>).
      </div>
    );
  } else if (!estado?.existe) {
    cuerpo = <p className="text-sm text-[#9aafc3]">Aún no existe la bóveda del equipo. Créala primero en el panel → Bóveda.</p>;
  } else if (!estado.activo) {
    cuerpo = (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
        Falta un paso único: alguien del equipo debe abrir la <Link to="/admin?tab=boveda" className="underline">Bóveda</Link> una vez (con su código y la contraseña maestra). Eso activa el buzón.
      </div>
    );
  } else {
    cuerpo = (
      <form onSubmit={enviar} className="space-y-4">
        {recienGuardada && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200 flex items-center gap-2" role="status">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> Guardada en el buzón ({guardadas} en esta visita). Quedará en la Bóveda la próxima vez que alguien la abra.
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="gc-texto">Pega o dicta todo aquí (opcional)</label>
          <textarea
            id="gc-texto"
            className={inputClass}
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ej: Shopify de Dye Tales, usuario contacto@dyetales.cl, clave Abc1234"
            autoComplete="off"
            spellCheck={false}
          />
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="text-[11px] text-[#9aafc3] flex items-center gap-1"><Mic className="w-3 h-3" /> En el celular, usa el micrófono del teclado.</span>
            <button type="button" className={btnGhost} onClick={ordenar} disabled={!texto.trim()}>
              <Wand2 className="w-4 h-4" /> Rellenar campos
            </button>
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="gc-proyecto">Proyecto o cliente</label>
          <select id="gc-proyecto" className={inputClass} value={f.proyecto_id} onChange={set('proyecto_id')}>
            <option value="">Sin proyecto</option>
            {opciones.map((o) => <option key={o.id} value={o.id}>{o.texto}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="gc-sitio">Web o servicio</label>
          <input id="gc-sitio" className={inputClass} value={f.sitio} onChange={set('sitio')} maxLength={200} autoComplete="off" placeholder="shopify.com" />
        </div>
        <div>
          <label className={labelClass} htmlFor="gc-usuario">Usuario o correo</label>
          <input id="gc-usuario" className={inputClass} value={f.usuario} onChange={set('usuario')} maxLength={200} autoComplete="off" autoCapitalize="none" />
        </div>
        <div>
          <label className={labelClass} htmlFor="gc-clave">Clave</label>
          <div className="flex gap-2">
            <input
              id="gc-clave"
              type={verClave ? 'text' : 'password'}
              className={`${inputClass} font-mono`}
              value={f.clave}
              onChange={set('clave')}
              maxLength={500}
              autoComplete="new-password"
              autoCapitalize="none"
            />
            <button type="button" className={btnGhost} onClick={() => setVerClave((v) => !v)} aria-label={verClave ? 'Ocultar clave' : 'Mostrar clave'}>
              {verClave ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="gc-notas">Notas (opcional)</label>
          <textarea id="gc-notas" className={inputClass} rows={2} value={f.notas} onChange={set('notas')} maxLength={2000} />
        </div>
        <ErrorBox error={errorLocal || dejar.error} />
        <button type="submit" className={`${btnPrimary} w-full py-3`} disabled={dejar.isPending}>
          {dejar.isPending ? 'Guardando…' : 'Guardar en el buzón'}
        </button>
      </form>
    );
  }

  return (
    <main className="min-h-screen bg-[#071b31] px-4 py-8">
      <SEO title="Guardar clave | NexCommit" description="Buzón de claves del equipo." canonicalUrl="https://www.nexcommit.com/guardar-clave" noIndex />
      <div className="max-w-md mx-auto">
        <h1 className="text-white text-lg font-semibold flex items-center gap-2 mb-1">
          <KeyRound className="w-5 h-5 text-[#67c8f3]" /> Guardar una clave
        </h1>
        <p className="text-xs text-[#9aafc3] mb-4">
          Se cifra en este equipo antes de enviarse: nadie la puede leer hasta que alguien abra la Bóveda. No hace falta código ni contraseña maestra.
        </p>
        <div className={`${card} p-4`}>{cuerpo}</div>
        <p className="text-xs text-[#9aafc3] mt-4 text-center">
          <Link to="/admin?tab=boveda" className="hover:text-white underline">Ir a la Bóveda</Link>
        </p>
      </div>
    </main>
  );
}

export default function GuardarClave() {
  return (
    <ProtectedRoute>
      <Formulario />
    </ProtectedRoute>
  );
}
