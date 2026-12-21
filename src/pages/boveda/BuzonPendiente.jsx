import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, Smartphone } from 'lucide-react';
import {
  useActivarBuzon,
  useArchivarDelBuzon,
  useBuzonContenido,
  useBuzonEstado,
  useDescartarDelBuzon,
} from '../../hooks/boveda';
import { cifrarDatos, generarParBuzon, prepararAperturaBuzon } from '../../lib/boveda';
import { ErrorBox, Pill, btnGhost, btnPrimary, card } from '../tareas/ui';

// «Por archivar»: claves que alguien dejó en el buzón (/guardar-clave o el conector de Claude)
// sin abrir la bóveda. Aquí, con la bóveda abierta, se descifran y se pasan a la bóveda normal.
// También activa el buzón la primera vez que alguien abre la bóveda (genera el par de llaves).
// Migraciones 20261221120100 / 20261221120200_boveda_buzon_*.sql. Docs: docs/boveda-buzon.md.

const VIA = { pagina: 'página', claude: 'Claude', whatsapp: 'WhatsApp' };
const fechaCorta = (iso) => new Date(iso).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function BuzonPendiente({ llave, nombreProyecto }) {
  const { data: estado, error: errorEstado } = useBuzonEstado();
  const { data: contenido, error: errorContenido } = useBuzonContenido(!errorEstado);
  const activar = useActivarBuzon();
  const archivar = useArchivarDelBuzon();
  const descartar = useDescartarDelBuzon();
  const [descifrados, setItems] = useState([]);
  const [errorLocal, setErrorLocal] = useState(null);
  const [trabajando, setTrabajando] = useState(false);
  const activando = useRef(false);

  // First unlock after the migration: create the key pair here, in the browser.
  useEffect(() => {
    if (!estado || !estado.existe || estado.activo || activando.current) return;
    activando.current = true;
    generarParBuzon(llave)
      .then((par) => activar.mutateAsync({ p_publica: par.publica, p_privada_sellada: par.privada_sellada }))
      .catch((e) => {
        activando.current = false;
        setErrorLocal(e);
      });
  }, [estado, llave, activar]);

  // Decrypt what is waiting.
  useEffect(() => {
    let vigente = true;
    if (!contenido?.privada_sellada) return undefined;
    prepararAperturaBuzon(llave, contenido.privada_sellada)
      .then((abrir) =>
        Promise.all(
          contenido.items.map(async (it) => {
            try {
              return { ...it, ...(await abrir(it.sobre)) };
            } catch {
              return { ...it, sitio: '(no se pudo descifrar)', usuario: '', clave: '', notas: '', error: true };
            }
          }),
        ),
      )
      .then((r) => vigente && setItems(r))
      .catch((e) => vigente && setErrorLocal(e));
    return () => {
      vigente = false;
    };
  }, [contenido, llave]);

  // Nothing to show until the sealed private key exists (buzón not active yet).
  const items = contenido?.privada_sellada ? descifrados : [];

  const archivarUno = async (it) => {
    const datos = await cifrarDatos(llave, { sitio: it.sitio, usuario: it.usuario || '', clave: it.clave || '', notas: it.notas || '' });
    await archivar.mutateAsync({ p_id: it.id, p_datos: datos, p_proyecto: it.proyecto_id || null });
  };

  const correr = async (fn) => {
    setErrorLocal(null);
    setTrabajando(true);
    try {
      await fn();
    } catch (e) {
      setErrorLocal(e);
    }
    setTrabajando(false);
  };

  const archivables = items.filter((it) => !it.error);
  const enlace = (
    <p className="text-xs text-[#9aafc3] mb-3 flex items-center gap-1.5">
      <Smartphone className="w-3.5 h-3.5" /> Para guardar una clave sin abrir la bóveda (también desde el celular):{' '}
      <Link to="/guardar-clave" className="text-[#67c8f3] hover:text-white underline">/guardar-clave</Link>
    </p>
  );

  if (errorEstado || errorContenido) return enlace; // migration not run yet: just the link
  if (items.length === 0) {
    return (
      <>
        {enlace}
        <ErrorBox error={errorLocal} />
      </>
    );
  }

  return (
    <section className={`${card} p-3 mb-4 border-amber-400/30`} aria-label="Claves por archivar">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-medium text-white flex items-center gap-2">
          <Inbox className="w-4 h-4 text-amber-300" /> Por archivar <Pill color="#f0b429">{items.length}</Pill>
        </h3>
        {archivables.length > 1 && (
          <button
            type="button"
            className={btnPrimary}
            disabled={trabajando}
            onClick={() => correr(async () => { for (const it of archivables) await archivarUno(it); })}
          >
            Archivar todas
          </button>
        )}
      </div>
      <p className="text-xs text-[#9aafc3] mb-3">
        Las dejó alguien del equipo sin abrir la bóveda. Al archivarlas pasan a la lista normal (con su proyecto); las puedes editar después.
      </p>
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.id} className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm text-white font-medium truncate">{it.sitio}</p>
              <p className="text-xs text-[#9aafc3] truncate">
                {it.usuario || 'sin usuario'}
                {it.proyecto_id && nombreProyecto(it.proyecto_id) ? ` · ${nombreProyecto(it.proyecto_id)}` : ' · sin proyecto'}
                {` · ${it.dejado_por || 'alguien'} (${VIA[it.via] || it.via}, ${fechaCorta(it.created_at)})`}
              </p>
              {it.notas && <p className="text-xs text-[#9aafc3] truncate">{it.notas}</p>}
            </div>
            <div className="flex gap-2 shrink-0">
              {!it.error && (
                <button type="button" className={btnPrimary} disabled={trabajando} onClick={() => correr(() => archivarUno(it))}>
                  Archivar
                </button>
              )}
              <button
                type="button"
                className={btnGhost}
                disabled={trabajando}
                onClick={() => window.confirm(`¿Descartar la clave de "${it.sitio}" sin guardarla?`) && correr(() => descartar.mutateAsync({ p_id: it.id }))}
              >
                Descartar
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2"><ErrorBox error={errorLocal} /></div>
      <div className="mt-3">{enlace}</div>
    </section>
  );
}
