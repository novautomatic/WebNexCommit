-- Bóveda · Buzón de claves, parte 1/2: llaves y tabla.
--
-- Problema: guardar una clave exige código al correo + contraseña maestra, así que el
-- equipo termina pasándose las claves por WhatsApp. El buzón separa GUARDAR de VER:
--  * La bóveda tiene un par de llaves (ECDH P-256). La pública se entrega a cualquiera del
--    equipo; la privada vive en la bóveda, sellada con la llave de datos (DEK), igual que
--    cada clave guardada.
--  * Cualquiera del equipo deja una clave en el buzón SIN abrir la bóveda: el navegador (o
--    el conector de Claude) la cifra con la llave pública. En la base nunca hay texto plano.
--  * Al abrir la bóveda (código + contraseña maestra) el navegador descifra el buzón y
--    archiva cada clave en la bóveda normal (boveda_buzon_archivar), que la borra del buzón.
--  * Quien deja una clave no puede leerla de vuelta: el buzón es de solo escritura.
--
-- Las tablas no tienen permisos para el navegador: todo pasa por funciones boveda_buzon_*.
-- Orden: parte 1, parte 2. Requiere la bóveda del equipo (migraciones boveda_*). Idempotente.

ALTER TABLE public.boveda_config ADD COLUMN IF NOT EXISTS clave_publica text;
ALTER TABLE public.boveda_config ADD COLUMN IF NOT EXISTS clave_privada_sellada text;

CREATE TABLE IF NOT EXISTS public.boveda_buzon (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipo_id   uuid REFERENCES public.equipo(id) ON DELETE SET NULL,
  -- «sobre» = clave cifrada con la llave pública (formato en src/lib/boveda.js).
  sobre       text NOT NULL CHECK (char_length(sobre) BETWEEN 40 AND 20000),
  -- El proyecto no es secreto (igual que boveda_entradas.proyecto_id).
  proyecto_id uuid REFERENCES public.proyectos(id) ON DELETE SET NULL,
  via         text NOT NULL DEFAULT 'pagina' CHECK (via IN ('pagina', 'claude', 'whatsapp')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS boveda_buzon_created_idx ON public.boveda_buzon (created_at);

ALTER TABLE public.boveda_buzon ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.boveda_buzon FROM anon, authenticated;
