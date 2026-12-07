-- ============================================================================
-- Reuniones desde Google Calendar · parte 2 de 4: asociar cada evento a un cliente.
-- Requiere la parte 1. Idempotente.
-- ============================================================================

-- Cliente al que pertenece un evento según sus invitados (NULL = ninguno).
-- Manda primero lo que el equipo ya enseñó (calendario_correos), luego contactos y cliente.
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
    IF r IS NOT NULL THEN RETURN r; END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- ¿Todos los invitados externos están marcados «ignorar siempre»?
CREATE OR REPLACE FUNCTION public.calendario_todo_ignorado(p_invitados jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(bool_and(EXISTS (SELECT 1 FROM public.calendario_correos c
                                    WHERE c.email = lower(x ->> 'email') AND c.ignorar)), false)
    FROM jsonb_array_elements(coalesce(p_invitados, '[]')) x
$$;

CREATE OR REPLACE FUNCTION public.calendario_crear_reunion(p_cliente uuid, p_evento text, p_titulo text,
  p_inicio timestamptz, p_fin timestamptz, p_meet text, p_invitados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r uuid;
BEGIN
  INSERT INTO public.cliente_reuniones (cliente_id, fecha, titulo, titulo_calendario, asistentes, origen, evento_id,
                                        inicio, fin, meet_url, invitados, creada_por, actualizada_por)
  VALUES (p_cliente, (p_inicio AT TIME ZONE 'America/Santiago')::date, left(p_titulo, 200), left(p_titulo, 200),
          nullif(left((SELECT string_agg(coalesce(nullif(x ->> 'nombre', ''), x ->> 'email'), ', ')
                         FROM jsonb_array_elements(coalesce(p_invitados, '[]')) x), 500), ''),
          'calendario', p_evento, p_inicio, p_fin, p_meet, p_invitados, 'Google Calendar', 'Google Calendar')
  ON CONFLICT (evento_id) WHERE evento_id IS NOT NULL DO NOTHING
  RETURNING id INTO r;
  RETURN r;
END $$;

-- Procesa la lista de eventos que devolvió el back (ver /avisos/leer-calendario).
CREATE OR REPLACE FUNCTION public.calendario_aplicar(p_eventos jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ev jsonb;  eid text;  ini timestamptz;  fn timestamptz;  tit text;  meet text;  inv jsonb;
  cli uuid;  pend record;  n integer := 0;
BEGIN
  FOR ev IN SELECT * FROM jsonb_array_elements(coalesce(p_eventos, '[]')) LOOP
    eid := left(ev ->> 'evento_id', 300);
    CONTINUE WHEN eid IS NULL;
    IF ev ->> 'estado' = 'cancelled' THEN
      DELETE FROM public.calendario_pendientes WHERE evento_id = eid;
      DELETE FROM public.cliente_reuniones WHERE evento_id = eid AND notas IS NULL AND acuerdos IS NULL;
      UPDATE public.cliente_reuniones SET cancelada_at = coalesce(cancelada_at, now()), updated_at = now()
       WHERE evento_id = eid AND cancelada_at IS NULL;
      CONTINUE;
    END IF;
    ini := (ev ->> 'inicio')::timestamptz;  fn := (ev ->> 'fin')::timestamptz;
    CONTINUE WHEN ini IS NULL;
    tit := left(coalesce(nullif(ev ->> 'titulo', ''), 'Reunión'), 200);
    meet := left(ev ->> 'meet', 500);
    inv := coalesce(ev -> 'invitados', '[]');

    UPDATE public.cliente_reuniones
       SET fecha = (ini AT TIME ZONE 'America/Santiago')::date, inicio = ini, fin = fn, meet_url = meet,
           invitados = inv, cancelada_at = NULL,
           titulo = CASE WHEN titulo IS NULL OR titulo = titulo_calendario THEN tit ELSE titulo END,
           titulo_calendario = tit,
           updated_at = CASE WHEN inicio IS DISTINCT FROM ini OR cancelada_at IS NOT NULL THEN now() ELSE updated_at END
     WHERE evento_id = eid;
    CONTINUE WHEN FOUND;

    SELECT * INTO pend FROM public.calendario_pendientes WHERE evento_id = eid;
    IF pend.evento_id IS NOT NULL AND pend.estado = 'ignorado' THEN
      UPDATE public.calendario_pendientes SET titulo = tit, inicio = ini, fin = fn, meet_url = meet, invitados = inv, updated_at = now()
       WHERE evento_id = eid;
      CONTINUE;
    END IF;
    CONTINUE WHEN pend.evento_id IS NULL AND public.calendario_todo_ignorado(inv);

    cli := public.calendario_cliente_de(inv);
    IF cli IS NOT NULL THEN
      PERFORM public.calendario_crear_reunion(cli, eid, tit, ini, fn, meet, inv);
      DELETE FROM public.calendario_pendientes WHERE evento_id = eid;
      n := n + 1;
    ELSE
      INSERT INTO public.calendario_pendientes (evento_id, titulo, inicio, fin, meet_url, invitados)
      VALUES (eid, tit, ini, fn, meet, inv)
      ON CONFLICT (evento_id) DO UPDATE SET titulo = EXCLUDED.titulo, inicio = EXCLUDED.inicio, fin = EXCLUDED.fin,
        meet_url = EXCLUDED.meet_url, invitados = EXCLUDED.invitados, updated_at = now();
    END IF;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.calendario_cliente_de(jsonb), public.calendario_todo_ignorado(jsonb),
  public.calendario_crear_reunion(uuid, text, text, timestamptz, timestamptz, text, jsonb),
  public.calendario_aplicar(jsonb) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207170200', 'calendario_reuniones_2_asociar') ON CONFLICT DO NOTHING;
  END IF;
END $$;
