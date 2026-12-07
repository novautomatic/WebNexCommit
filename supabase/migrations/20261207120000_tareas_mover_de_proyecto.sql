-- ============================================================================
-- Tareas de GitHub: cambiar de proyecto = TRANSFERIR el issue en GitHub
--
-- Antes el selector «Proyecto o área» estaba bloqueado en las tareas de GitHub
-- («transfiere el issue en GitHub»). Ahora el panel lo hace: RPC
-- `tarea_mover_proyecto(p_tarea, p_proyecto)` pide a GitHub (GraphQL
-- `transferIssue`) pasar el issue al repo principal del proyecto elegido.
--
--  * GitHub crea el issue en el repo nuevo con OTRO número y otra URL. Para no
--    duplicar la tarea (y no perder cliente asociado, «grupal» ni historial),
--    la tarea guarda `traslado_a` (repo destino) y `traslado_at`; cuando la
--    sincronización ve aparecer en ese repo un issue con el mismo título,
--    ADOPTA la fila existente en vez de crear una nueva y le cambia la URL.
--  * GraphQL necesita el id (node_id) del repo destino: se aprende solo de la
--    sincronización (`proyecto_repos.node_id`) y esta migración la relee una vez
--    (cursor = NULL, sin avisos) para llenarlo.
--  * Solo entre proyectos con repo de GitHub (no hacia un área). Las tareas de
--    área siguen moviéndose entre áreas con `tarea_actualizar`.
--  * Se parcha EN SU LUGAR `github_aplicar_issue` (pg_get_functiondef), igual
--    que 20261203140000. Si se vuelve a correr una migración antigua que la
--    redefina, correr esta de nuevo. La RPC avisa si el parche no está.
-- Idempotente. Correr después de 20261203140000.
-- ============================================================================

ALTER TABLE public.proyecto_repos ADD COLUMN IF NOT EXISTS node_id text;
ALTER TABLE public.tareas ADD COLUMN IF NOT EXISTS traslado_a  text;
ALTER TABLE public.tareas ADD COLUMN IF NOT EXISTS traslado_at timestamptz;

-- ─── Parches en el lugar (cada uno aislado; devuelve qué pasó) ─────────────
CREATE OR REPLACE FUNCTION pg_temp.parchar(p_firma text, p_viejo text, p_nuevo text, p_marca text)
RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  d text;
  n text;
BEGIN
  BEGIN
    d := pg_get_functiondef(p_firma::regprocedure);
    IF position(p_marca IN d) > 0 THEN RETURN 'ya estaba'; END IF;
    n := replace(d, p_viejo, p_nuevo);
    IF n = d THEN RETURN 'ERROR: no se encontró el texto a parchar'; END IF;
    EXECUTE n;
    RETURN 'aplicado';
  EXCEPTION WHEN others THEN
    RETURN 'ERROR: ' || SQLERRM;
  END;
END $fn$;

-- 1) Aprender el node_id del repo (los issues del poll traen `repository`).
SELECT 'node_id del repo' AS parche, pg_temp.parchar(
  'public.github_aplicar_issue(text,jsonb)',
  'SELECT array_agg(l ->> ''name'' ORDER BY l ->> ''name'') INTO v_labels FROM jsonb_array_elements(i -> ''labels'') l;',
  'IF i #>> ''{repository,node_id}'' IS NOT NULL THEN
    UPDATE public.proyecto_repos SET node_id = i #>> ''{repository,node_id}''
     WHERE lower(repo) = lower(p_repo) AND node_id IS DISTINCT FROM i #>> ''{repository,node_id}'';
  END IF;
  SELECT array_agg(l ->> ''name'' ORDER BY l ->> ''name'') INTO v_labels FROM jsonb_array_elements(i -> ''labels'') l;',
  'proyecto_repos SET node_id') AS resultado
UNION ALL

-- 2) Adoptar la tarea trasladada en vez de crear otra.
SELECT 'adoptar tarea trasladada' AS parche, pg_temp.parchar(
  'public.github_aplicar_issue(text,jsonb)',
  'SELECT * INTO v_tarea FROM public.tareas WHERE github_issue_url = v_url;',
  'SELECT * INTO v_tarea FROM public.tareas WHERE github_issue_url = v_url;
  IF v_tarea.id IS NULL THEN
    SELECT * INTO v_tarea FROM public.tareas
     WHERE traslado_a IS NOT NULL AND lower(traslado_a) = lower(p_repo)
       AND traslado_at > now() - interval ''2 hours''
       AND titulo = left(coalesce(nullif(trim(i ->> ''title''), ''''), ''(sin título)''), 200)
     ORDER BY traslado_at LIMIT 1;
  END IF;',
  'traslado_a IS NOT NULL AND lower(traslado_a)') AS resultado
UNION ALL

-- 3) Al actualizar, quedarse con la URL nueva y cerrar el traslado.
SELECT 'URL nueva tras el traslado' AS parche, pg_temp.parchar(
  'public.github_aplicar_issue(text,jsonb)',
  'proyecto_id       = v_proyecto,',
  'proyecto_id       = v_proyecto,
    github_issue_url  = v_url,
    traslado_a        = NULL,
    traslado_at       = NULL,',
  'github_issue_url  = v_url') AS resultado;

-- ─── RPC: mover una tarea de GitHub a otro proyecto (transfiere el issue) ──
CREATE OR REPLACE FUNCTION public.tarea_mover_proyecto(p_tarea uuid, p_proyecto uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t       public.tareas;
  origen  public.proyectos;
  destino public.proyectos;
  v_repo  text;
  v_nodo  text;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'no autorizado'; END IF;
  SELECT * INTO t FROM public.tareas WHERE id = p_tarea;
  IF t.id IS NULL THEN RAISE EXCEPTION 'La tarea no existe.'; END IF;
  SELECT * INTO origen  FROM public.proyectos WHERE id = t.proyecto_id;
  SELECT * INTO destino FROM public.proyectos WHERE id = p_proyecto;
  IF destino.id IS NULL THEN RAISE EXCEPTION 'El proyecto no existe.'; END IF;
  IF destino.id = t.proyecto_id THEN RETURN; END IF;
  IF origen.tipo = 'area' THEN
    RAISE EXCEPTION 'Una tarea de área se mueve entre áreas desde el selector normal.';
  END IF;
  IF destino.tipo = 'area' THEN
    RAISE EXCEPTION 'Una tarea de GitHub no se puede pasar a un área: elige un proyecto con repositorio.';
  END IF;
  IF t.github_numero IS NULL OR t.github_node_id IS NULL THEN
    RAISE EXCEPTION 'La tarea todavía no está sincronizada con GitHub. Espera unos segundos y reintenta.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.github_peticiones
              WHERE tarea_id = t.id AND NOT procesada AND tipo IN ('crear', 'actualizar', 'comentar')) THEN
    RAISE EXCEPTION 'Hay cambios de esta tarea todavía viajando a GitHub. Espera unos segundos y vuelve a mover el proyecto.';
  END IF;
  IF position('traslado_a IS NOT NULL' IN pg_get_functiondef('public.github_aplicar_issue(text,jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Falta parchar github_aplicar_issue: corre de nuevo la migración 20261207120000 y revisa el resultado de cada parche.';
  END IF;

  SELECT repo, node_id INTO v_repo, v_nodo FROM public.proyecto_repos
   WHERE proyecto_id = destino.id ORDER BY orden LIMIT 1;
  v_repo := coalesce(v_repo, destino.github_repo);
  IF v_repo IS NULL THEN RAISE EXCEPTION 'El proyecto «%» no tiene repositorio de GitHub.', destino.nombre; END IF;
  IF v_nodo IS NULL THEN
    RAISE EXCEPTION 'Todavía no conozco el repositorio % en GitHub (se aprende al sincronizar). Espera un par de minutos y reintenta.', v_repo;
  END IF;

  PERFORM public.github_graphql(
    'mutation($i:ID!,$r:ID!){transferIssue(input:{issueId:$i,repositoryId:$r,createLabelsIfMissing:true}){issue{id url}}}',
    jsonb_build_object('i', t.github_node_id, 'r', v_nodo), t.id);

  -- Copia optimista: aparece ya en el proyecto nuevo; si GitHub rechaza, la
  -- relectura del issue (en el repo original) la devuelve a su sitio.
  UPDATE public.tareas
     SET proyecto_id = destino.id, traslado_a = v_repo, traslado_at = now(),
         sync_estado = 'pendiente', sync_error = NULL, sync_desde = now()
   WHERE id = t.id;
END $$;

REVOKE ALL ON FUNCTION public.tarea_mover_proyecto(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tarea_mover_proyecto(uuid, uuid) TO authenticated;

-- Llena proyecto_repos.node_id: relee GitHub una vez (la primera pasada no manda avisos).
UPDATE public.github_sync_estado SET cursor = NULL, ultimo_poll = NULL WHERE id;

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261207120000', 'tareas_mover_de_proyecto')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
