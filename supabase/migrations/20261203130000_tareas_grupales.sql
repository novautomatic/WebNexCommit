-- ============================================================================
-- Tareas grupales (3-dic-2026).
--
-- Antes, «Responsable → Todos» creaba UNA TAREA POR PERSONA (con 3 personas, la
-- misma tarea ×3). Ahora crea UNA sola tarea marcada como grupal:
--   * `tareas.grupal = true` y `responsable_id` queda vacío.
--   * Un solo estado para todo el equipo: cualquiera la mueve o la cierra.
--   * Al crearla avisa a TODO el equipo activo (correo a todos; WhatsApp a
--     todos menos a quien la creó).
--   * Aparece en el resumen diario de las 08:00 y en la reunión de entrega de
--     las 09:00 de cada persona activa, marcada «(grupal)».
-- `grupal` es solo local, como `cliente_id`: no viaja a GitHub y el sync
-- (github_aplicar_issue) no lo toca. En GitHub el issue queda sin etiqueta de
-- persona.
--
-- Requiere 20261127120000 (nombre_pila). Las funciones de resumen se parchan en
-- el lugar (conserva nombre corto y ventana de 7 días); es idempotente. Si una
-- migración antigua redefine enviar_resumen_tareas, reunion_por_persona o
-- mcp_mis_tareas, volver a correr esta.
-- ============================================================================

ALTER TABLE public.tareas ADD COLUMN IF NOT EXISTS grupal boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.tareas.grupal IS
  'Tarea de todo el equipo: una sola tarea, sin responsable, que ven y avisan a todos. Local (no va a GitHub).';

-- ─── Aviso a todo el equipo ────────────────────────────────────────────────
-- Interno: lo llaman tarea_crear_grupal y tarea_marcar_grupal.
CREATE OR REPLACE FUNCTION public.avisar_tarea_grupal(p_tarea uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t         record;
  m         record;
  actor     uuid := public.mi_equipo_id();
  url_wsp   text;
  url_mail  text := public.avisos_url('tarea-correo');
  secreto   text;
  req_id    bigint;
  n         integer := 0;
  v_titulo  text;
  v_detalle text;
BEGIN
  SELECT ta.id, ta.numero, ta.titulo, ta.prioridad, ta.fecha_limite, ta.descripcion, ta.estado, p.nombre AS proyecto
    INTO t
    FROM public.tareas ta
    JOIN public.proyectos p ON p.id = ta.proyecto_id
   WHERE ta.id = p_tarea;
  IF t.id IS NULL OR t.estado IN ('completada', 'cancelada') THEN
    RETURN 0;
  END IF;

  SELECT decrypted_secret INTO url_wsp FROM vault.decrypted_secrets WHERE name = 'avisos_tareas_url';
  SELECT decrypted_secret INTO secreto FROM vault.decrypted_secrets WHERE name = 'avisos_tareas_secret';
  IF url_wsp IS NULL OR url_mail IS NULL OR secreto IS NULL THEN
    RAISE WARNING 'avisar_tarea_grupal: faltan avisos_tareas_url / avisos_tareas_secret en Vault';
    RETURN 0;
  END IF;

  v_titulo  := '#' || t.numero || ' ' || t.titulo || ' (tarea grupal)';
  v_detalle := 'Tarea de todo el equipo · Prioridad ' || t.prioridad
          || CASE WHEN t.fecha_limite IS NOT NULL
                  THEN ' · vence el ' || to_char(t.fecha_limite, 'DD-MM-YYYY')
                  ELSE ' · sin fecha límite' END;

  FOR m IN SELECT id, nombre, email, whatsapp, avisos_correo FROM public.equipo WHERE activo LOOP
    -- WhatsApp: a todos menos a quien la creó (misma regla que una asignación propia).
    IF m.whatsapp IS NOT NULL AND m.id IS DISTINCT FROM actor THEN
      SELECT net.http_post(
        url     := url_wsp,
        body    := jsonb_build_object(
                     'to', m.whatsapp,
                     'nombre', public.nombre_pila(m.nombre),
                     'titulo', v_titulo,
                     'proyecto', t.proyecto,
                     'detalle', v_detalle,
                     'enlace', 'https://www.nexcommit.com/admin?tab=tareas&tarea=' || t.numero,
                     'tipo', 'asignada'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secreto),
        timeout_milliseconds := 15000
      ) INTO req_id;
      INSERT INTO public.avisos_whatsapp (tarea_id, equipo_id, telefono, tipo, estado, request_id)
      VALUES (p_tarea, m.id, m.whatsapp, 'asignada', 'pendiente', req_id);
    END IF;

    -- Correo: a todos los que lo tienen activo (también a quien la creó).
    IF m.avisos_correo IS DISTINCT FROM false THEN
      SELECT net.http_post(
        url     := url_mail,
        body    := jsonb_build_object(
                     'to', m.email,
                     'nombre', public.nombre_pila(m.nombre),
                     'titulo', v_titulo,
                     'proyecto', t.proyecto,
                     'prioridad', t.prioridad,
                     'fecha_limite', t.fecha_limite,
                     'descripcion', left(coalesce(t.descripcion, ''), 1500),
                     'enlace', 'https://www.nexcommit.com/admin?tab=tareas&tarea=' || t.numero,
                     'tipo', 'asignada'),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secreto),
        timeout_milliseconds := 15000
      ) INTO req_id;
      INSERT INTO public.avisos_whatsapp (tarea_id, equipo_id, canal, email, tipo, estado, request_id)
      VALUES (p_tarea, m.id, 'correo', m.email, 'asignada', 'pendiente', req_id);
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.avisar_tarea_grupal(uuid) FROM PUBLIC, anon, authenticated;

-- ─── RPC del panel ─────────────────────────────────────────────────────────
-- Crea UNA tarea grupal (en un repo de GitHub o en un área) y avisa a todos.
-- Sin avisos individuales: en un área, tarea_crear la dejaría a cargo de quien
-- lidera el área y le llegaría un aviso extra.
CREATE OR REPLACE FUNCTION public.tarea_crear_grupal(
  p_proyecto uuid, p_titulo text, p_descripcion text DEFAULT NULL,
  p_prioridad text DEFAULT 'media', p_estado text DEFAULT 'pendiente', p_fecha date DEFAULT NULL,
  p_etiquetas text[] DEFAULT '{}'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id   uuid;
  previo text := coalesce(current_setting('app.sin_avisos', true), '');
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'no autorizado'; END IF;
  PERFORM set_config('app.sin_avisos', 'on', true);
  v_id := public.tarea_crear(p_proyecto, p_titulo, p_descripcion, NULL, p_prioridad, p_estado, p_fecha, p_etiquetas);
  PERFORM set_config('app.sin_avisos', previo, true);

  UPDATE public.tareas SET grupal = true, responsable_id = NULL WHERE id = v_id;
  IF previo <> 'on' THEN
    PERFORM public.avisar_tarea_grupal(v_id);
  END IF;
  RETURN v_id;
END $$;

-- Convierte una tarea existente en grupal (avisa a todos) o la devuelve a
-- individual. Al volver a individual, el panel asigna después a la persona.
-- Si la tarea tenía responsable en GitHub, el panel lo quita antes con tarea_actualizar.
CREATE OR REPLACE FUNCTION public.tarea_marcar_grupal(p_tarea uuid, p_grupal boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.tareas;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'no autorizado'; END IF;
  SELECT * INTO t FROM public.tareas WHERE id = p_tarea;
  IF t.id IS NULL THEN RAISE EXCEPTION 'La tarea no existe.'; END IF;
  IF t.grupal IS NOT DISTINCT FROM p_grupal THEN RETURN; END IF;

  UPDATE public.tareas
     SET grupal = p_grupal,
         responsable_id = CASE WHEN p_grupal THEN NULL ELSE responsable_id END
   WHERE id = p_tarea;

  IF p_grupal AND coalesce(current_setting('app.sin_avisos', true), '') <> 'on' THEN
    PERFORM public.avisar_tarea_grupal(p_tarea);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.tarea_crear_grupal(uuid, text, text, text, text, date, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tarea_marcar_grupal(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tarea_crear_grupal(uuid, text, text, text, text, date, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tarea_marcar_grupal(uuid, boolean) TO authenticated;

-- ─── Resúmenes: la tarea grupal le llega a cada persona activa ─────────────
DO $$
DECLARE
  f      record;
  def    text;
  nuevo  text;
  viejo  text;
  tocado integer := 0;
BEGIN
  -- 1) Resumen diario de las 08:00: tareas de la persona + las grupales.
  -- 2) Reunión de entrega de las 09:00: una fila por persona activa para cada grupal.
  FOR f IN
    SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
     WHERE s.nspname = 'public' AND p.proname IN ('enviar_resumen_tareas', 'reunion_por_persona', 'mcp_mis_tareas')
  LOOP
    def := pg_get_functiondef(f.oid);
    CONTINUE WHEN position('grupal' IN def) > 0;  -- ya parchada
    nuevo := def;

    IF f.proname = 'enviar_resumen_tareas' THEN
      viejo := 'WHERE ta.responsable_id = m.id';
      IF (length(nuevo) - length(replace(nuevo, viejo, ''))) / length(viejo) <> 1 THEN
        RAISE EXCEPTION 'No pude parchar enviar_resumen_tareas (filtro por responsable): revisar a mano';
      END IF;
      nuevo := replace(nuevo, viejo, 'WHERE (ta.responsable_id = m.id OR ta.grupal)');
    ELSIF f.proname = 'reunion_por_persona' THEN
      viejo := 'LEFT JOIN public.equipo e ON e.id = ta.responsable_id AND e.activo';
      IF (length(nuevo) - length(replace(nuevo, viejo, ''))) / length(viejo) <> 1 THEN
        RAISE EXCEPTION 'No pude parchar reunion_por_persona (join con equipo): revisar a mano';
      END IF;
      nuevo := replace(nuevo, viejo, 'LEFT JOIN public.equipo e ON e.activo AND (e.id = ta.responsable_id OR ta.grupal)');
    ELSE
      viejo := 'WHERE (t.responsable_id = p_equipo';
      IF (length(nuevo) - length(replace(nuevo, viejo, ''))) / length(viejo) <> 1 THEN
        RAISE EXCEPTION 'No pude parchar mcp_mis_tareas: revisar a mano';
      END IF;
      nuevo := replace(nuevo, viejo, 'WHERE (t.grupal OR t.responsable_id = p_equipo');
    END IF;

    -- En los correos se distingue la tarea grupal en el título.
    IF f.proname IN ('enviar_resumen_tareas', 'reunion_por_persona') THEN
      viejo := '''titulo'', ''#'' || ta.numero || '' '' || ta.titulo,';
      IF (length(nuevo) - length(replace(nuevo, viejo, ''))) / length(viejo) <> 1 THEN
        RAISE EXCEPTION 'No pude parchar el título en %: revisar a mano', f.proname;
      END IF;
      nuevo := replace(nuevo, viejo,
        '''titulo'', ''#'' || ta.numero || '' '' || ta.titulo || CASE WHEN ta.grupal THEN '' (grupal)'' ELSE '''' END,');
    END IF;

    EXECUTE nuevo;
    tocado := tocado + 1;
  END LOOP;
  RAISE NOTICE 'Funciones parchadas: %', tocado;
END $$;
