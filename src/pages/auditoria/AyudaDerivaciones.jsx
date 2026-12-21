// Nota de ayuda de la pestaña «Derivaciones»: cómo funciona y cómo usarla. Un botón abre una
// ventana con las instrucciones para el equipo (solo dueños ven esta pantalla). Wording neutro
// a propósito: este repo es público. Mantener en sintonía con docs/derivar-a-humano.md del back.
import { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Modal, btnGhost, btnPrimary } from '../tareas/ui';

const PASOS = [
  <>Llega un correo «derivaciones sin resultado» (por la mañana, entre las 9:00 y las 12:00 de Chile). Solo sale si hay algo que revisar.</>,
  <>Entra a esta pestaña: queda el filtro <strong className="text-white">Por revisar</strong> y el período <strong className="text-white">Ciclo anterior + en curso</strong> (del 20 anterior hasta hoy). Cambia el período con los atajos o con «Fechas…»; «Todo el historial» muestra todo.</>,
  <>En cada fila pulsa <strong className="text-white">Abrir conversación</strong> y lee qué pasó después de la derivación.</>,
  <>Verifica con la clienta o en la tienda (transferencia, pedido, reserva). La sugerencia de la IA no es una prueba.</>,
  <>Marca el resultado y deja una nota corta de cómo lo supiste.</>,
];

const BOTONES = [
  ['Se vendió', 'Hay pago, transferencia o reserva confirmada. Anota el monto si lo sabes.'],
  ['No se vendió', 'La clienta dijo que no, se perdió el contacto o era solo una consulta.'],
  ['No sé', 'No pudiste confirmarlo. Mejor esto que marcar por intuición.'],
  ['Volver a pendiente', 'Te equivocaste o apareció información nueva.'],
];

const REGLAS = [
  'Solo los dueños ven y marcan este dato. El cliente no lo ve ni recibe avisos.',
  'Nunca confirmes solo porque la IA dijo «venta probable»: ella lee la conversación y propone, pero no sabe si el pago llegó.',
  'Escribe siempre una nota de cómo lo supiste (por ejemplo: «la clienta confirmó la transferencia»).',
  'Si dudas, marca «No sé».',
  'El pago hecho con el link del carrito del bot se marca solo como venta, con su monto: no hay que tocarlo.',
];

const LIMITES = [
  'WhatsApp todavía no guarda lo que responde la persona: la IA no ve esos cierres y los deja como «dudosa».',
  'Lo que se cierra por teléfono o en persona no lo ve nadie: hay que preguntar.',
  'Las derivaciones anteriores al inicio del seguimiento (30-nov-2026) quedan como pendientes y sin sugerencia: están en el filtro «Pendientes».',
  'El texto de la conversación se envía a OpenAI para evaluarla, igual que el resumen de cada derivación. Aquí no se ven nombres ni textos de la clienta.',
];

const H = 'text-white text-sm font-semibold mt-5 mb-2 first:mt-0';
const LISTA = 'space-y-1.5 text-sm text-[#c3d1df] list-disc pl-5';

export function AyudaDerivaciones() {
  const [abierta, setAbierta] = useState(false);
  const boton = useRef(null);
  const cerrar = () => { setAbierta(false); boton.current?.focus(); };

  // Escape cierra la nota (el Modal compartido no lo hace).
  useEffect(() => {
    if (!abierta) return undefined;
    const alTeclear = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [abierta]);

  return (
    <>
      <button ref={boton} type="button" className={btnGhost} aria-haspopup="dialog" onClick={() => setAbierta(true)}>
        <BookOpen className="w-4 h-4" aria-hidden="true" /> Nota para el equipo
      </button>
      {abierta && (
        <Modal titulo="Cómo usar la pestaña Derivaciones" onClose={cerrar}>
          <h3 className={H}>Qué es</h3>
          <p className="text-sm text-[#c3d1df]">
            Aquí queda registrado si cada conversación que el bot pasó a una persona terminó en venta. Es un dato interno: lo
            confirma una persona del equipo, no el sistema.
          </p>

          <h3 className={H}>Cómo funciona</h3>
          <ul className={LISTA}>
            <li>Cada derivación queda anotada sola como <strong className="text-white">pendiente</strong>.</li>
            <li>Si la clienta paga con el link del carrito del bot, se marca sola como venta, con su monto.</li>
            <li>A los 3 y 7 días una IA lee la conversación y <strong className="text-white">sugiere</strong>: venta probable, sin venta o dudosa.</li>
            <li>Al equipo le llega un correo con las ventas probables y las dudosas. Las que parecen sin venta solo se cuentan.</li>
            <li>La IA nunca decide: el resultado final lo confirma una persona.</li>
          </ul>

          <h3 className={H}>Rutina diaria</h3>
          <ol className="space-y-1.5 text-sm text-[#c3d1df] list-decimal pl-5">
            {PASOS.map((p, i) => <li key={i}>{p}</li>)}
          </ol>

          <h3 className={H}>Qué hace cada botón</h3>
          <dl className="space-y-1.5 text-sm text-[#c3d1df]">
            {BOTONES.map(([nombre, texto]) => (
              <div key={nombre}><dt className="inline font-semibold text-white">{nombre}: </dt><dd className="inline">{texto}</dd></div>
            ))}
          </dl>

          <h3 className={H}>Reglas para que el dato sea confiable</h3>
          <ul className={LISTA}>{REGLAS.map((r) => <li key={r}>{r}</li>)}</ul>

          <h3 className={H}>Límites</h3>
          <ul className={LISTA}>{LIMITES.map((l) => <li key={l}>{l}</li>)}</ul>

          <p className="mt-5 text-xs text-[#9aafc3]">Si no llega el correo del día o algo no se ve bien, avisa a quien administra la plataforma.</p>
          <div className="mt-4 flex justify-end"><button type="button" className={btnPrimary} onClick={cerrar}>Entendido</button></div>
        </Modal>
      )}
    </>
  );
}
