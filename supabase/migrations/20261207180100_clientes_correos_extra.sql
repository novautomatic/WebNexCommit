-- ============================================================================
-- Clientes · otros correos (para reconocer sus reuniones del calendario).
--
-- clientes.email es UN solo correo. Un cliente puede invitar desde varios (el de la
-- empresa, el personal…), así que `correos_extra` guarda los demás. SOLO sirve para
-- reconocer a qué cliente pertenece una reunión del Google Calendar: a estos correos
-- no se les envía nada (los envíos siguen yendo a `email` y a los contactos).
--
-- Requiere 20261207170200 (calendario_cliente_de). Idempotente.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.correos_extra_validos(p text[])
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(cardinality(p), 0) <= 10
     AND NOT EXISTS (SELECT 1 FROM unnest(p) x
                      WHERE x !~ '^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,24}$' OR length(x) > 254)
$$;

ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS correos_extra text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.clientes DROP CONSTRAINT IF EXISTS clientes_correos_extra_check;
ALTER TABLE public.clientes ADD CONSTRAINT clientes_correos_extra_check CHECK (public.correos_extra_validos(correos_extra));

-- Igual que antes (correos enseñados → contactos → correo principal) y al final los correos extra.
CREATE OR REPLACE FUNCTION public.calendario_cliente_de(p_invitados jsonb)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE e text; r uuid;
BEGIN
  FOR e IN SELECT lower(x ->> 'email') FROM jsonb_array_elements(coalesce(p_invitados, '[]')) x LOOP
    CONTINUE WHEN e IS NULL;
    SELECT cliente_id INTO r FROM public.calendario_correos WHERE email = e AND NOT ignorar;
    IF r IS NULL THEN
      SELECT cliente_id INTO r FROM public.cliente_contactos
       WHERE lower(email) = e AND anonimizado_at IS NULL ORDER BY activo DESC LIMIT 1;
    END IF;
    IF r IS NULL THEN
      SELECT id INTO r FROM public.clientes WHERE lower(email) = e ORDER BY activo DESC LIMIT 1;
    END IF;
    IF r IS NULL THEN
      SELECT id INTO r FROM public.clientes
       WHERE EXISTS (SELECT 1 FROM unnest(correos_extra) x WHERE lower(x) = e) ORDER BY activo DESC LIMIT 1;
    END IF;
    IF r IS NOT NULL THEN RETURN r; END IF;
  END LOOP;
  RETURN NULL;
END $$;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207180100', 'clientes_correos_extra') ON CONFLICT DO NOTHING;
  END IF;
END $$;
