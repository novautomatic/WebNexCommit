-- Recordatorio de las tareas mensuales (Tareas → Mensual), después de 20261222120000.
-- Los días 1, 15 y 25 (si caen sábado o domingo, el lunes) a las 10:00 de Santiago,
-- cada persona recibe lo que sigue sin check este mes: lo suyo y lo de «cualquiera».
-- Sale por correo (si tiene avisos_correo) y WhatsApp (si tiene número), usando los
-- mismos avisos del resumen diario de tareas.
-- Prueba (manda de verdad, a todo el equipo): SELECT public.recordar_rutinas(true);

ALTER TABLE public.avisos_whatsapp DROP CONSTRAINT IF EXISTS avisos_whatsapp_tipo_check;
ALTER TABLE public.avisos_whatsapp ADD CONSTRAINT avisos_whatsapp_tipo_check
  CHECK (tipo IN ('asignada', 'reasignada', 'creada', 'resumen', 'reunion', 'mensual'));

CREATE OR REPLACE FUNCTION public.recordar_rutinas(p_forzar boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ahora   timestamp := now() AT TIME ZONE 'America/Santiago';
  hoy     date := ahora::date;
  v_mes     date := date_trunc('month', ahora)::date;
  fin     date := (date_trunc('month', ahora) + interval '1 month - 1 day')::date;
  secreto text;
  url     text := public.avisos_url('resumen-tareas');
  url_wsp text := public.avisos_url('resumen-tareas-wsp');
  fecha   text;
  m       record;
  v_canal   text;
  lista   jsonb;
  req_id  bigint;
  n       integer := 0;
BEGIN
  -- Día de aviso: 1, 15 o 25, corrido al lunes si cae en fin de semana.
  IF NOT p_forzar AND (extract(hour FROM ahora) <> 10 OR NOT EXISTS (
       SELECT 1 FROM unnest(ARRAY[1, 15, 25]) d
        WHERE hoy = v_mes + d - 1 + CASE extract(isodow FROM v_mes + d - 1)::int
                                    WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END)) THEN
    RETURN 0;
  END IF;
  SELECT decrypted_secret INTO secreto FROM vault.decrypted_secrets WHERE name = 'avisos_tareas_secret';
  IF url IS NULL OR secreto IS NULL THEN
    RAISE WARNING 'recordar_rutinas: faltan avisos_tareas_url / avisos_tareas_secret en Vault';
    RETURN 0;
  END IF;

  fecha := extract(day FROM hoy)::int || ' de '
        || (ARRAY['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
                  'septiembre', 'octubre', 'noviembre', 'diciembre'])[extract(month FROM hoy)::int];

  FOR m IN SELECT id, nombre, email, whatsapp, avisos_correo FROM public.equipo WHERE activo LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'titulo', 'Mensual: ' || r.titulo,
             'proyecto', CASE WHEN e.id IS NULL THEN 'La hace cualquiera' ELSE 'Asignada a ti' END,
             'estado', 'pendiente',
             'prioridad', 'media',
             'fecha_limite', fin,
             'dias', fin - hoy,
             'resumen', left(r.detalle, 160),
             'enlace', 'https://www.nexcommit.com/admin?tab=mensual'
           ) ORDER BY (e.id IS NULL), r.created_at), '[]'::jsonb)
      INTO lista
      FROM public.tareas_rutinas r
      -- Si el responsable ya no está activo, cuenta como de cualquiera (igual que en el panel).
      LEFT JOIN public.equipo e ON e.id = r.responsable_id AND e.activo
     WHERE r.desde <= v_mes AND (r.hasta IS NULL OR r.hasta >= v_mes)
       AND (e.id IS NULL OR e.id = m.id)
       AND NOT EXISTS (SELECT 1 FROM public.tareas_rutinas_hechas h WHERE h.rutina_id = r.id AND h.mes = v_mes);

    CONTINUE WHEN jsonb_array_length(lista) = 0;

    FOREACH v_canal IN ARRAY ARRAY['correo', 'whatsapp'] LOOP
      CONTINUE WHEN v_canal = 'correo' AND NOT coalesce(m.avisos_correo, false);
      CONTINUE WHEN v_canal = 'whatsapp' AND (m.whatsapp IS NULL OR url_wsp IS NULL);
      CONTINUE WHEN NOT p_forzar AND EXISTS (
        SELECT 1 FROM public.avisos_whatsapp a
         WHERE a.equipo_id = m.id AND a.tipo = 'mensual' AND a.canal = v_canal AND a.estado <> 'error'
           AND (a.created_at AT TIME ZONE 'America/Santiago')::date = hoy);

      SELECT net.http_post(
        url     := CASE v_canal WHEN 'correo' THEN url ELSE url_wsp END,
        body    := jsonb_build_object(
                     'to', CASE v_canal WHEN 'correo' THEN m.email ELSE m.whatsapp END,
                     'nombre', public.nombre_pila(m.nombre), 'fecha', fecha,
                     'mensual', true, 'tareas', lista),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secreto),
        timeout_milliseconds := 20000
      ) INTO req_id;
      INSERT INTO public.avisos_whatsapp (tarea_id, equipo_id, canal, email, telefono, tipo, estado, detalle, request_id)
      VALUES (NULL, m.id, v_canal,
              CASE v_canal WHEN 'correo' THEN m.email END, CASE v_canal WHEN 'whatsapp' THEN m.whatsapp END,
              'mensual', 'pendiente', jsonb_array_length(lista) || ' mensuales pendientes', req_id);
      n := n + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.recordar_rutinas(boolean) FROM PUBLIC, anon, authenticated;

-- Cada hora al minuto 12; la función solo actúa los días de aviso a las 10:00.
SELECT cron.schedule('recordar-rutinas', '12 * * * *', 'SELECT public.recordar_rutinas();');

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261222130000', 'tareas_rutinas_recordatorio') ON CONFLICT DO NOTHING;
  END IF;
END $$;
