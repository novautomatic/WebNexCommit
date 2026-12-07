-- ============================================================================
-- Reuniones desde Google Calendar · parte 4 de 4: acciones del equipo.
-- Requiere las partes 1-3 y 20261207130000. Idempotente.
--
--   cliente_reunion_guardar   ahora acepta reuniones del calendario sin notas aún
--                             (la fecha de una reunión del calendario no se edita).
--   cliente_reunion_borrar    una reunión del calendario borrada queda «ignorada»
--                             para que la siguiente lectura no la vuelva a crear.
--   calendario_asignar        elige el cliente de un evento sin cliente (y recuerda
--                             sus correos para la próxima).
--   calendario_ignorar        descarta un evento (o esos correos para siempre).
--   calendario_reunion_mover  pasa una reunión del calendario a otro cliente.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cliente_reunion_guardar(p_id uuid, p_cliente uuid, p_fecha date,
  p_titulo text, p_asistentes text, p_notas text, p_acuerdos text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;  o text;
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente) THEN RAISE EXCEPTION 'Ese cliente no existe.'; END IF;
  IF p_id IS NULL THEN
    IF coalesce(length(trim(p_notas)), 0) = 0 THEN RAISE EXCEPTION 'Escribe qué se habló en la reunión.'; END IF;
    INSERT INTO public.cliente_reuniones (cliente_id, fecha, titulo, asistentes, notas, acuerdos, creada_por, actualizada_por)
    VALUES (p_cliente, coalesce(p_fecha, (now() AT TIME ZONE 'America/Santiago')::date),
            nullif(trim(p_titulo), ''), nullif(trim(p_asistentes), ''), trim(p_notas), nullif(trim(p_acuerdos), ''),
            public.tcliente_actor(), public.tcliente_actor())
    RETURNING id INTO r;
  ELSE
    SELECT origen INTO o FROM public.cliente_reuniones WHERE id = p_id AND cliente_id = p_cliente;
    IF o IS NULL THEN RAISE EXCEPTION 'Esa reunión no existe.'; END IF;
    IF o = 'manual' AND coalesce(length(trim(p_notas)), 0) = 0 THEN RAISE EXCEPTION 'Escribe qué se habló en la reunión.'; END IF;
    UPDATE public.cliente_reuniones
       SET fecha = CASE WHEN o = 'calendario' THEN fecha ELSE coalesce(p_fecha, fecha) END,
           titulo = nullif(trim(p_titulo), ''), asistentes = nullif(trim(p_asistentes), ''),
           notas = nullif(trim(p_notas), ''), acuerdos = nullif(trim(p_acuerdos), ''),
           actualizada_por = public.tcliente_actor(), updated_at = now()
     WHERE id = p_id AND cliente_id = p_cliente
     RETURNING id INTO r;
  END IF;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.cliente_reunion_borrar(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE x record;
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  SELECT * INTO x FROM public.cliente_reuniones WHERE id = p_id;
  IF x.id IS NOT NULL AND x.evento_id IS NOT NULL THEN
    INSERT INTO public.calendario_pendientes (evento_id, titulo, inicio, fin, meet_url, invitados, estado)
    VALUES (x.evento_id, x.titulo_calendario, coalesce(x.inicio, x.created_at), x.fin, x.meet_url, coalesce(x.invitados, '[]'), 'ignorado')
    ON CONFLICT (evento_id) DO UPDATE SET estado = 'ignorado', updated_at = now();
  END IF;
  DELETE FROM public.cliente_reuniones WHERE id = p_id;
END $$;

-- Un evento sin cliente pasa a ser reunión de ese cliente.
CREATE OR REPLACE FUNCTION public.calendario_asignar(p_evento text, p_cliente uuid, p_recordar boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;  r uuid;
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente) THEN RAISE EXCEPTION 'Ese cliente no existe.'; END IF;
  SELECT * INTO p FROM public.calendario_pendientes WHERE evento_id = p_evento;
  IF p.evento_id IS NULL THEN RAISE EXCEPTION 'Ese evento ya no está pendiente.'; END IF;
  r := public.calendario_crear_reunion(p_cliente, p.evento_id, p.titulo, p.inicio, p.fin, p.meet_url, p.invitados);
  DELETE FROM public.calendario_pendientes WHERE evento_id = p_evento;
  IF coalesce(p_recordar, false) THEN
    INSERT INTO public.calendario_correos (email, cliente_id)
    SELECT DISTINCT lower(x ->> 'email'), p_cliente FROM jsonb_array_elements(p.invitados) x
     WHERE x ->> 'email' IS NOT NULL
    ON CONFLICT (email) DO NOTHING;
  END IF;
  RETURN r;
END $$;

-- p_siempre = ignorar también los próximos eventos de esos mismos correos.
CREATE OR REPLACE FUNCTION public.calendario_ignorar(p_evento text, p_siempre boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  SELECT * INTO p FROM public.calendario_pendientes WHERE evento_id = p_evento;
  IF p.evento_id IS NULL THEN RAISE EXCEPTION 'Ese evento ya no está pendiente.'; END IF;
  UPDATE public.calendario_pendientes SET estado = 'ignorado', updated_at = now() WHERE evento_id = p_evento;
  IF coalesce(p_siempre, false) THEN
    INSERT INTO public.calendario_correos (email, ignorar)
    SELECT DISTINCT lower(x ->> 'email'), true FROM jsonb_array_elements(p.invitados) x
     WHERE x ->> 'email' IS NOT NULL
    ON CONFLICT (email) DO NOTHING;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.calendario_reunion_mover(p_reunion uuid, p_cliente uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente) THEN RAISE EXCEPTION 'Ese cliente no existe.'; END IF;
  UPDATE public.cliente_reuniones SET cliente_id = p_cliente, actualizada_por = public.tcliente_actor(), updated_at = now()
   WHERE id = p_reunion AND origen = 'calendario';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo se pueden mover las reuniones que vienen del calendario.'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.cliente_reunion_guardar(uuid, uuid, date, text, text, text, text),
  public.cliente_reunion_borrar(uuid), public.calendario_asignar(text, uuid, boolean),
  public.calendario_ignorar(text, boolean), public.calendario_reunion_mover(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cliente_reunion_guardar(uuid, uuid, date, text, text, text, text),
  public.cliente_reunion_borrar(uuid), public.calendario_asignar(text, uuid, boolean),
  public.calendario_ignorar(text, boolean), public.calendario_reunion_mover(uuid, uuid) TO authenticated;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207170400', 'calendario_reuniones_4_acciones') ON CONFLICT DO NOTHING;
  END IF;
END $$;
