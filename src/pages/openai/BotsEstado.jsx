// Panel → OpenAI → «Bots»: por cada bot, qué modelo responde de verdad, cuál es su respaldo y si el
// «sin saldo» está en el principal, en el respaldo o en ambos. Datos: GET /nexcommit/openai/bots del
// back de Agente-Next (src/services/estadoBots.js). Solo dueños: el back responde 403 al resto.
//
// El modelo que figura en la configuración del bot (agentes.modelo) NO siempre es el que responde: Nexa
// figura con un modelo de OpenAI y conversa con DeepSeek. Por eso aquí se muestra el real.
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bot, CheckCircle2, CircleSlash, OctagonAlert, Pencil } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { CREADOR_API } from '../../config/creador';
import { ErrorBox, btnGhost, btnPrimary, card, inputClass } from '../tareas/ui';

const API = CREADOR_API.replace(/\/creador$/, '');
const DIAS = 30;

function useBots() {
  return useQuery({
    queryKey: ['openai-bots', DIAS],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${API}/nexcommit/openai/bots?dias=${DIAS}`, {
        headers: { Authorization: `Bearer ${session?.access_token || ''}` },
      });
      const cuerpo = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(cuerpo.error || `El servidor respondió ${res.status}`);
      return cuerpo;
    },
    refetchInterval: 5 * 60_000,
  });
}

// Cambia el modelo de OpenAI del bot y/o qué proveedores lo atienden (PATCH /nexcommit/openai/bots/:agenteId,
// cuerpo { modelo?, deepseek_modo? }). Solo dueños. Vale desde el siguiente mensaje del bot. Las claves de
// DeepSeek siguen en las variables de Vercel: aquí solo se elige entre proveedores ya configurados.
function useCambiarModelo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ agenteId, cambios }) => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${API}/nexcommit/openai/bots/${agenteId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${session?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cambios),
      });
      const cuerpo = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(cuerpo.error || `El servidor respondió ${res.status}`);
      return cuerpo;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['openai-bots'] }),
  });
}

// El estado se dice con texto e ícono, no solo con color.
const NIVEL = {
  ok: { texto: 'Normal', icon: CheckCircle2, clase: 'text-[#4ade80] border-[#4ade80]/30 bg-[#4ade80]/5' },
  atencion: { texto: 'Atención', icon: AlertTriangle, clase: 'text-[#fbbf24] border-[#fbbf24]/40 bg-[#fbbf24]/5' },
  critico: { texto: 'Crítico', icon: OctagonAlert, clase: 'text-[#f87171] border-[#f87171]/40 bg-[#f87171]/5' },
  sin_datos: { texto: 'Sin datos', icon: CircleSlash, clase: 'text-[#9aafc3] border-white/10 bg-white/[0.02]' },
};

// Estado del último intento de un modelo.
const SALDO = {
  ok: { texto: 'Funciona', clase: 'text-[#4ade80]' },
  sin_saldo: { texto: 'Sin saldo', clase: 'text-[#f87171] font-medium' },
  falla: { texto: 'Falla (no es de saldo)', clase: 'text-[#fbbf24]' },
  sin_datos: { texto: 'Sin datos recientes', clase: 'text-[#9aafc3]' },
};

const fmtUsd = (n) => {
  const v = Number(n) || 0;
  const dec = v > 0 && v < 1 ? 4 : 2;
  return `US$ ${v.toLocaleString('es-CL', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
};
const fmtNum = (n) => Math.round(Number(n) || 0).toLocaleString('es-CL');
const fmtFecha = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
function haceCuanto(iso) {
  if (!iso) return '—';
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

function Modelo({ rol, m }) {
  if (!m) {
    return (
      <div>
        <div className="text-[11px] text-[#5f7891]">{rol}</div>
        <div className="text-sm text-[#9aafc3]">Sin respaldo</div>
      </div>
    );
  }
  const s = SALDO[m.estado?.estado] || SALDO.sin_datos;
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-[#5f7891]">{rol}</div>
      <div className="text-sm text-white break-words">{m.modelo}</div>
      <div className="text-[11px] text-[#9aafc3]">{m.proveedor_nombre}</div>
      <div className={`text-xs mt-0.5 ${s.clase}`}>
        {s.texto}
        {m.estado?.ultimo_at && <span className="text-[#5f7891] font-normal"> · último intento {haceCuanto(m.estado.ultimo_at)}</span>}
      </div>
    </div>
  );
}

function Consumo({ c }) {
  if (!c?.disponible) {
    return <div className="text-xs text-[#5f7891]">Consumo no disponible{c?.motivo ? `: ${c.motivo}` : ''}</div>;
  }
  return (
    <div>
      <div className="text-sm text-white">{fmtUsd(c.costo_usd)} <span className="text-[#9aafc3]">· {fmtNum(c.llamadas)} llamadas</span></div>
      {c.sin_tarifa > 0 && (
        <div className="text-[11px] text-[#fbbf24]">
          Incompleto: {fmtNum(c.sin_tarifa)} llamadas sin tarifa cargada (no suman). El gasto de DeepSeek se paga a 50x, no a OpenAI.
        </div>
      )}
      {c.por_modelo?.length > 1 && (
        <ul className="mt-1 space-y-0.5">
          {c.por_modelo.map((p) => (
            <li key={p.modelo} className="text-[11px] text-[#9aafc3]">
              {p.modelo}: {fmtNum(p.llamadas)} llamadas · {p.sin_tarifa > 0 && p.costo_usd === 0 ? 'sin tarifa' : fmtUsd(p.costo_usd)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const fmtPrecio = (n) => Number(n).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Opciones de «quién responde». La clave 'servidor' se manda como null (= según DEEPSEEK_AGENTE_IDS en Vercel).
const MODOS = {
  servidor: { api: null, texto: 'Según el servidor' },
  principal: { api: 'principal', texto: 'DeepSeek responde y OpenAI es el respaldo' },
  respaldo: { api: 'respaldo', texto: 'OpenAI responde y DeepSeek es el respaldo' },
  apagado: { api: 'apagado', texto: 'Solo OpenAI, sin respaldo' },
};
const claveDeModo = (m) => (m == null ? 'servidor' : m);

function CambiarModelo({ b, modelos, deepseekDisponible, hayColumna, onCerrar }) {
  const cambiar = useCambiarModelo();
  const modoActual = claveDeModo(b.deepseek_modo);
  const [elegido, setElegido] = useState(b.modelo_en_columna);
  const [modo, setModo] = useState(modoActual);
  const [confirmando, setConfirmando] = useState(false);
  const [listo, setListo] = useState(null);

  const opciones = modelos.some((m) => m.modelo === b.modelo_en_columna)
    ? modelos
    : [{ modelo: b.modelo_en_columna, actual: true }, ...modelos];
  const cambioModelo = elegido !== b.modelo_en_columna;
  const cambioModo = modo !== modoActual;
  const cambio = cambioModelo || cambioModo;

  // Qué proveedor responderá de verdad con lo elegido (para explicar qué hace el modelo de OpenAI).
  const efectivo = modo === 'servidor' ? b.deepseek_por_servidor : modo;
  const etiquetaModelo = efectivo === 'principal'
    ? 'Modelo de OpenAI (el respaldo cuando DeepSeek falla)'
    : 'Modelo de OpenAI (el que responde)';
  const textoServidor = `Según el servidor (hoy: ${b.deepseek_por_servidor === 'principal' ? 'DeepSeek responde y OpenAI es el respaldo' : 'solo OpenAI, sin respaldo'})`;

  function guardar() {
    const cambios = {};
    if (cambioModelo) cambios.modelo = elegido;
    if (cambioModo) cambios.deepseek_modo = MODOS[modo].api;
    cambiar.mutate({ agenteId: b.agente_id, cambios }, {
      onSuccess: (r) => { setConfirmando(false); setListo(r); },
    });
  }

  if (listo) {
    const partes = [];
    if (listo.modelo_anterior !== listo.modelo_nuevo) partes.push(<span key="m">el modelo de OpenAI pasa de <b>{listo.modelo_anterior}</b> a <b>{listo.modelo_nuevo}</b></span>);
    if (listo.deepseek_modo_anterior !== listo.deepseek_modo_nuevo) {
      partes.push(<span key="p">los proveedores pasan de «{MODOS[claveDeModo(listo.deepseek_modo_anterior)].texto}» a «<b>{MODOS[claveDeModo(listo.deepseek_modo_nuevo)].texto}</b>»</span>);
    }
    return (
      <div className="rounded-lg border border-[#4ade80]/30 bg-[#4ade80]/5 px-3 py-2 text-sm text-[#cfe0f0] space-y-2">
        <div>
          <b className="text-[#4ade80]">Listo.</b> En {b.nombre}{' '}
          {partes.length ? partes.reduce((acc, p, i) => (i ? [...acc, ' y ', p] : [p]), []) : 'no hubo cambios'}, desde su próximo mensaje.
          {listo.anotado_en_que_hicimos
            ? ' Quedó anotado en «Qué hicimos» como «en prueba».'
            : ' Anótalo en «Qué hicimos» si corresponde: este bot no está en la auditoría.'}
        </div>
        <button type="button" className={btnGhost} onClick={onCerrar}>Cerrar</button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-3 space-y-3">
      <div>
        <label className="block text-xs font-medium text-[#9aafc3] mb-1" htmlFor={`proveedor-${b.agente_id}`}>Quién responde</label>
        <select
          id={`proveedor-${b.agente_id}`}
          className={inputClass}
          value={modo}
          disabled={cambiar.isPending || !hayColumna}
          onChange={(e) => { setModo(e.target.value); setConfirmando(false); }}
        >
          {Object.entries(MODOS).map(([clave, m]) => (
            <option key={clave} value={clave} className="bg-[#0d1e30]"
              disabled={(clave === 'principal' || clave === 'respaldo') && !deepseekDisponible}>
              {clave === 'servidor' ? textoServidor : m.texto}
              {clave === modoActual ? ' · actual' : ''}
            </option>
          ))}
        </select>
        {!hayColumna && (
          <p className="text-[11px] text-[#fbbf24] mt-1">
            Para elegir los proveedores falta ejecutar <code>db/agente-deepseek-modo.sql</code> en la base del chatbot. El modelo de OpenAI sí se puede cambiar.
          </p>
        )}
        {hayColumna && !deepseekDisponible && (
          <p className="text-[11px] text-[#9aafc3] mt-1">DeepSeek no está configurado en el servidor (faltan sus claves en Vercel), por eso no se ofrece.</p>
        )}
        {modo === 'respaldo' && (
          <p className="text-[11px] text-[#fbbf24] mt-1">
            Si OpenAI falla (por ejemplo, sin saldo), responde DeepSeek. Revisa que maneje bien las herramientas de este bot antes de dejarlo así.
          </p>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-[#9aafc3] mb-1" htmlFor={`modelo-${b.agente_id}`}>{etiquetaModelo}</label>
        <select
          id={`modelo-${b.agente_id}`}
          className={inputClass}
          value={elegido}
          disabled={cambiar.isPending}
          onChange={(e) => { setElegido(e.target.value); setConfirmando(false); }}
        >
          {opciones.map((m) => (
            <option key={m.modelo} value={m.modelo} className="bg-[#0d1e30]">
              {m.modelo}{m.actual ? ' (actual, ya no se ofrece)' : ` · US$ ${fmtPrecio(m.input_1m)} entrada / ${fmtPrecio(m.output_1m)} salida por millón de tokens`}
              {m.modelo === b.modelo_en_columna && !m.actual ? ' · actual' : ''}
            </option>
          ))}
        </select>
      </div>

      <p className="text-[11px] text-[#5f7891]">
        Cambia la calidad, la velocidad y el costo de las respuestas de {b.nombre}, y vale desde su próximo mensaje.
        El modelo de DeepSeek y las claves se manejan en las variables de Vercel.
      </p>
      <ErrorBox error={cambiar.error} />
      {confirmando ? (
        <div className="space-y-2">
          <p className="text-sm text-[#fbbf24]">
            ¿Confirmas? En {b.nombre}{b.empresa ? ` (${b.empresa})` : ''}:
            {cambioModelo && <> el modelo de OpenAI pasará de <b>{b.modelo_en_columna}</b> a <b>{elegido}</b>.</>}
            {cambioModo && <> Los proveedores pasarán de «{modoActual === 'servidor' ? textoServidor : MODOS[modoActual].texto}» a «<b>{modo === 'servidor' ? textoServidor : MODOS[modo].texto}</b>».</>}
          </p>
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} disabled={cambiar.isPending} onClick={guardar}>
              {cambiar.isPending ? 'Guardando…' : 'Sí, cambiar'}
            </button>
            <button type="button" className={btnGhost} disabled={cambiar.isPending} onClick={() => setConfirmando(false)}>Volver</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" className={btnPrimary} disabled={!cambio} onClick={() => setConfirmando(true)}>Guardar</button>
          <button type="button" className={btnGhost} onClick={onCerrar}>Cancelar</button>
        </div>
      )}
    </div>
  );
}

function FilaBot({ b, modelos, deepseekDisponible, hayColumna }) {
  const [editando, setEditando] = useState(false);
  const n = NIVEL[b.estado?.nivel] || NIVEL.sin_datos;
  const Icono = n.icon;
  const modeloCambiado = b.modelo_en_columna && b.modelo_en_columna !== b.principal.modelo;
  return (
    <div className="rounded-xl border border-white/10 p-3 md:p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-white font-medium">{b.nombre}</div>
          {b.empresa && <div className="text-[11px] text-[#5f7891]">{b.empresa}</div>}
        </div>
        <div className="flex items-center gap-2">
          {modelos.length > 0 && !editando && (
            <button type="button" className={`${btnGhost} !px-2.5 !py-1 text-xs`} onClick={() => setEditando(true)}>
              <Pencil className="w-3.5 h-3.5" /> Cambiar modelo
            </button>
          )}
          <span className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${n.clase}`}>
            <Icono className="w-3.5 h-3.5" /> {n.texto}
          </span>
        </div>
      </div>

      {editando && <CambiarModelo b={b} modelos={modelos} deepseekDisponible={deepseekDisponible} hayColumna={hayColumna} onCerrar={() => setEditando(false)} />}

      <p className="text-sm text-[#cfe0f0]">{b.estado?.mensaje}</p>

      <div className="grid sm:grid-cols-3 gap-3">
        <Modelo rol="Responde con" m={b.principal} />
        <Modelo rol="Respaldo" m={b.respaldo} />
        <div>
          <div className="text-[11px] text-[#5f7891]">Consumo, últimos {DIAS} días</div>
          <Consumo c={b.consumo} />
        </div>
      </div>

      <div className="text-[11px] text-[#5f7891] flex flex-wrap gap-x-4 gap-y-1">
        <span>Responde con este modelo desde {fmtFecha(b.responde_desde)}</span>
        <span>Último paso {haceCuanto(b.ultimo_paso)}</span>
        {modeloCambiado && (
          <span className="text-[#9aafc3]">
            En la configuración del bot figura «{b.modelo_en_columna}»; el modelo real es otro.
          </span>
        )}
      </div>
    </div>
  );
}

export default function BotsEstado() {
  const { data, isLoading, error } = useBots();
  const bots = data?.bots || [];
  return (
    <div className={`${card} p-4 md:p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
        <h3 className="text-white font-medium flex items-center gap-2"><Bot className="w-4 h-4 text-[#67c8f3]" /> Bots: modelo y estado</h3>
        <span className="text-[11px] text-[#5f7891]">Los más urgentes primero</span>
      </div>
      <p className="text-xs text-[#9aafc3] mb-3 max-w-3xl">
        Qué modelo responde de verdad en cada bot, cuál es su respaldo y si el «sin saldo» está en el principal, en el respaldo o en ambos.
        El estado de cada modelo es el de su último intento: si nadie escribió desde la última recarga, puede seguir marcando «sin saldo» hasta el próximo mensaje.
      </p>
      <ErrorBox error={error} />
      {isLoading && <p className="text-sm text-[#9aafc3]">Cargando…</p>}
      {data && !bots.length && <p className="text-sm text-[#9aafc3]">No hay bots activos.</p>}
      <div className="space-y-3">
        {bots.map((b) => (
          <FilaBot
            key={b.agente_id}
            b={b}
            modelos={data?.modelos_disponibles || []}
            deepseekDisponible={data?.deepseek_disponible !== false}
            hayColumna={data?.deepseek_modo_columna !== false}
          />
        ))}
      </div>
    </div>
  );
}
