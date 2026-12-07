-- ============================================================================
-- Reuniones desde Google Calendar · parte 3 de 4: leer el calendario cada 10 min.
-- Requiere las partes 1-2. Idempotente.
-- ============================================================================

-- Cada 10 min (y al abrir el dashboard): procesa la vuelta anterior y pide la siguiente.
-- Ventana: 14 días atrás a 120 adelante. pg_net es asíncrono: la respuesta se procesa en la vuelta siguiente.
CREATE OR REPLACE FUNCTION public.leer_calendario_reuniones()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record;  n integer := 0;  req bigint;  secreto text;
  url text := public.avisos_url('leer-calendario');
BEGIN
  IF auth.role() = 'authenticated' AND NOT coalesce(public.es_equipo(), false) THEN RAISE EXCEPTION 'no autorizado'; END IF;
  FOR l IN SELECT x.id, x.created_at, r.status_code, r.content, r.error_msg, r.timed_out
             FROM public.calendario_lecturas x LEFT JOIN net._http_response r ON r.id = x.request_id
            WHERE x.estado = 'pendiente' LOOP
    IF l.status_code BETWEEN 200 AND 299 AND l.content ~ '^\s*\{' THEN
      n := n + public.calendario_aplicar(l.content::jsonb -> 'eventos');
      UPDATE public.calendario_lecturas SET estado = 'ok', procesada_at = now(),
             eventos = jsonb_array_length(coalesce(l.content::jsonb -> 'eventos', '[]')) WHERE id = l.id;
    ELSIF l.status_code IS NOT NULL OR l.error_msg IS NOT NULL OR l.timed_out
          OR l.created_at < now() - interval '15 minutes' THEN
      UPDATE public.calendario_lecturas SET estado = 'error', procesada_at = now(),
             detalle = left(coalesce(CASE WHEN l.content ~ '^\s*\{' THEN l.content::jsonb ->> 'error' END,
                                     l.error_msg, 'HTTP ' || l.status_code, 'Sin respuesta en 15 minutos'), 500)
       WHERE id = l.id;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.calendario_lecturas WHERE estado = 'pendiente' OR created_at > now() - interval '3 minutes') THEN
    RETURN n;
  END IF;
  SELECT decrypted_secret INTO secreto FROM vault.decrypted_secrets WHERE name = 'avisos_tareas_secret';
  IF url IS NULL OR secreto IS NULL THEN RETURN n; END IF;
  SELECT net.http_post(
    url := url,
    body := jsonb_build_object('desde', now() - interval '14 days', 'hasta', now() + interval '120 days',
      'equipo', (SELECT coalesce(jsonb_agg(DISTINCT lower(email)), '[]') FROM public.equipo)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secreto),
    timeout_milliseconds := 60000) INTO req;
  INSERT INTO public.calendario_lecturas (request_id) VALUES (req);
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.leer_calendario_reuniones() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leer_calendario_reuniones() TO authenticated;

DO $$
DECLARE j text;
BEGIN
  FOREACH j IN ARRAY ARRAY['leer-calendario-reuniones', 'limpiar-calendario-lecturas'] LOOP
    PERFORM cron.unschedule(j) WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = j);
  END LOOP;
  PERFORM cron.schedule('leer-calendario-reuniones', '*/10 * * * *', 'SELECT public.leer_calendario_reuniones()');
  PERFORM cron.schedule('limpiar-calendario-lecturas', '55 4 * * *',
    $q$DELETE FROM public.calendario_lecturas WHERE created_at < now() - interval '30 days';
       DELETE FROM public.calendario_pendientes WHERE inicio < now() - interval '60 days'$q$);
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207170300', 'calendario_reuniones_3_lectura') ON CONFLICT DO NOTHING;
  END IF;
END $$;
