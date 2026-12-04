-- ============================================================================
-- Proyectos: varios repositorios de GitHub por proyecto + borrar proyectos
--
--  * Tabla `proyecto_repos`: TODOS los repos del proyecto (el primero, `orden` 0,
--    es el principal y se copia a `proyectos.github_repo`: ahí se crean las
--    tareas nuevas y de ahí lo leen el conector MCP y el resto del sistema).
--    Un repo pertenece a un solo proyecto. Se escribe solo con
--    `proyecto_guardar_repos` (o por el trigger cuando algo antiguo escribe
--    `proyectos.github_repo`, p. ej. la sincronización al ver un repo nuevo).
--  * `github_aplicar_issue` busca el proyecto por cualquiera de sus repos.
--  * Las tareas ya no asumen que el repo del issue es el del proyecto: lo sacan
--    de la URL del issue (`repo_de_tarea`). Se parchan EN SU LUGAR (pg_get_functiondef)
--    `tarea_actualizar_github`, `tarea_comentar_github`, `tarea_resincronizar_github`
--    y `github_sync_tick`, para no pisar parches de migraciones posteriores. Si se
--    vuelve a correr una migración antigua que los redefina, correr esta de nuevo.
--  * `proyecto_borrar(p_proyecto)`: solo proyectos sin tareas, no internos y sin
--    claves en la bóveda (para eso existe «Archivado»).
--  * Los valores antiguos de `github_repo` con URLs o varios repos separados por
--    coma («https://github.com/x/a, https://github.com/x/b») se normalizan y se
--    reparten en la tabla.
-- Idempotente. Correr después de 20261203130000.
-- ============================================================================

-- ─── Normalizar «https://github.com/dueño/repo(.git)/» → «dueño/repo» ─────
CREATE OR REPLACE FUNCTION public.normalizar_repo(p_texto text)
RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN r ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' THEN r END
    FROM (
      SELECT regexp_replace(
               regexp_replace(
                 regexp_replace(trim(coalesce(p_texto, '')), '^(https?://)?(www\.)?github\.com/', '', 'i'),
                 '^([^/]+/[^/]+)/(issues|pulls?|tree|blob|wiki|actions|releases)(/.*)?$', '\1', 'i'),
               '(\.git)?/*$', '') AS r
    ) x
$fn$;

-- ─── Tabla de repos por proyecto ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.proyecto_repos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proyecto_id  uuid NOT NULL REFERENCES public.proyectos(id) ON DELETE CASCADE,
  repo         text NOT NULL CHECK (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  orden        integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS proyecto_repos_repo_unico ON public.proyecto_repos (lower(repo));
CREATE INDEX IF NOT EXISTS proyecto_repos_proyecto_idx ON public.proyecto_repos (proyecto_id, orden);

ALTER TABLE public.proyecto_repos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.proyecto_repos FROM anon, authenticated;
GRANT SELECT ON public.proyecto_repos TO authenticated;
DROP POLICY IF EXISTS proyecto_repos_leer ON public.proyecto_repos;
CREATE POLICY proyecto_repos_leer ON public.proyecto_repos FOR SELECT TO authenticated USING (public.es_equipo());

-- Datos existentes: reparte lo que haya en proyectos.github_repo (también las URLs y las listas).
INSERT INTO public.proyecto_repos (proyecto_id, repo, orden)
SELECT p.id, n.repo, (n.pos - 1)::int
  FROM public.proyectos p
  CROSS JOIN LATERAL (
    SELECT public.normalizar_repo(x.parte) AS repo, x.pos
      FROM regexp_split_to_table(p.github_repo, '[,;\s]+') WITH ORDINALITY AS x(parte, pos)
  ) n
 WHERE p.github_repo IS NOT NULL AND n.repo IS NOT NULL
ON CONFLICT DO NOTHING;

-- El principal deja de ser el texto sucio y pasa a ser el primer repo válido.
UPDATE public.proyectos p
   SET github_repo = r.repo
  FROM (SELECT DISTINCT ON (proyecto_id) proyecto_id, repo FROM public.proyecto_repos ORDER BY proyecto_id, orden, created_at) r
 WHERE r.proyecto_id = p.id AND p.github_repo IS DISTINCT FROM r.repo
   AND NOT EXISTS (SELECT 1 FROM public.proyectos o WHERE o.id <> p.id AND lower(o.github_repo) = lower(r.repo));

-- Quien escriba proyectos.github_repo directamente (sincronización, conector) queda reflejado.
CREATE OR REPLACE FUNCTION public.proyecto_repo_principal_en_tabla()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_repo text := public.normalizar_repo(NEW.github_repo);
BEGIN
  IF v_repo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.proyecto_repos WHERE lower(repo) = lower(v_repo)) THEN
    INSERT INTO public.proyecto_repos (proyecto_id, repo, orden)
    VALUES (NEW.id, v_repo, coalesce((SELECT max(orden) + 1 FROM public.proyecto_repos WHERE proyecto_id = NEW.id), 0));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS proyecto_repo_principal ON public.proyectos;
CREATE TRIGGER proyecto_repo_principal AFTER INSERT OR UPDATE OF github_repo ON public.proyectos
  FOR EACH ROW WHEN (NEW.github_repo IS NOT NULL) EXECUTE FUNCTION public.proyecto_repo_principal_en_tabla();

-- ─── Guardar la lista de repos de un proyecto ──────────────────────────────
CREATE OR REPLACE FUNCTION public.proyecto_guardar_repos(p_proyecto uuid, p_repos text[])
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  pr       public.proyectos;
  v_lista  text[] := '{}';
  v_item   text;
  v_repo   text;
  v_otro   text;
  v_tareas integer;
  fila     record;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'no autorizado'; END IF;
  SELECT * INTO pr FROM public.proyectos WHERE id = p_proyecto;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'El proyecto no existe.'; END IF;
  IF pr.tipo = 'area' THEN RAISE EXCEPTION 'Las áreas no tienen repositorios de GitHub.'; END IF;

  FOREACH v_item IN ARRAY coalesce(p_repos, '{}') LOOP
    CONTINUE WHEN length(trim(coalesce(v_item, ''))) = 0;
    v_repo := public.normalizar_repo(v_item);
    IF v_repo IS NULL THEN
      RAISE EXCEPTION '«%» no es un repositorio válido. Usa dueño/repo o la URL de GitHub.', trim(v_item);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM unnest(v_lista) x WHERE lower(x) = lower(v_repo)) THEN
      v_lista := v_lista || v_repo;
    END IF;
  END LOOP;
  IF cardinality(v_lista) = 0 THEN RAISE EXCEPTION 'El proyecto necesita al menos un repositorio.'; END IF;

  -- Un repo pertenece a un solo proyecto.
  SELECT o.nombre INTO v_otro
    FROM public.proyecto_repos r JOIN public.proyectos o ON o.id = r.proyecto_id
   WHERE r.proyecto_id <> p_proyecto AND lower(r.repo) = ANY (SELECT lower(x) FROM unnest(v_lista) x)
   LIMIT 1;
  IF v_otro IS NULL THEN
    SELECT o.nombre INTO v_otro FROM public.proyectos o
     WHERE o.id <> p_proyecto AND lower(o.github_repo) = ANY (SELECT lower(x) FROM unnest(v_lista) x) LIMIT 1;
  END IF;
  IF v_otro IS NOT NULL THEN
    RAISE EXCEPTION 'Uno de esos repositorios ya está en el proyecto «%».', v_otro;
  END IF;

  -- No se puede quitar un repo que ya tiene tareas en este proyecto: la sincronización
  -- las movería a otro proyecto nuevo.
  FOR fila IN SELECT repo FROM public.proyecto_repos
               WHERE proyecto_id = p_proyecto AND lower(repo) <> ALL (SELECT lower(x) FROM unnest(v_lista) x) LOOP
    SELECT count(*) INTO v_tareas FROM public.tareas
     WHERE proyecto_id = p_proyecto AND lower(github_issue_url) LIKE lower('https://github.com/' || fila.repo || '/issues/%');
    IF v_tareas > 0 THEN
      RAISE EXCEPTION 'El repositorio % tiene % tarea(s) en este proyecto y no se puede quitar.', fila.repo, v_tareas;
    END IF;
  END LOOP;

  DELETE FROM public.proyecto_repos
   WHERE proyecto_id = p_proyecto AND lower(repo) <> ALL (SELECT lower(x) FROM unnest(v_lista) x);

  -- Libera el principal actual antes de reordenar (el índice único es por repo, no por orden).
  FOR i IN 1 .. cardinality(v_lista) LOOP
    INSERT INTO public.proyecto_repos (proyecto_id, repo, orden) VALUES (p_proyecto, v_lista[i], i - 1)
    ON CONFLICT (lower(repo)) DO UPDATE SET orden = EXCLUDED.orden, repo = EXCLUDED.repo
      WHERE public.proyecto_repos.proyecto_id = p_proyecto;
  END LOOP;

  UPDATE public.proyectos SET github_repo = v_lista[1] WHERE id = p_proyecto AND github_repo IS DISTINCT FROM v_lista[1];
  RETURN v_lista;
END $$;

-- ─── Borrar un proyecto ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.proyecto_borrar(p_proyecto uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  pr       public.proyectos;
  v_tareas integer;
  v_claves integer := 0;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'no autorizado'; END IF;
  SELECT * INTO pr FROM public.proyectos WHERE id = p_proyecto;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'El proyecto no existe.'; END IF;
  IF pr.es_interno THEN RAISE EXCEPTION 'El proyecto interno no se puede borrar.'; END IF;

  SELECT count(*) INTO v_tareas FROM public.tareas WHERE proyecto_id = p_proyecto;
  IF v_tareas > 0 THEN
    RAISE EXCEPTION 'El proyecto tiene % tarea(s). Para sacarlo de la vista márcalo como Archivado.', v_tareas;
  END IF;

  IF to_regclass('public.boveda_entradas') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.boveda_entradas WHERE proyecto_id = $1' INTO v_claves USING p_proyecto;
    IF v_claves > 0 THEN
      RAISE EXCEPTION 'El proyecto tiene % clave(s) en la bóveda. Muévelas a otro proyecto antes de borrarlo.', v_claves;
    END IF;
  END IF;

  -- proyecto_repos y proyecto_clientes caen en cascada.
  DELETE FROM public.proyectos WHERE id = p_proyecto;
END $$;

REVOKE ALL ON FUNCTION public.proyecto_guardar_repos(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.proyecto_borrar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proyecto_guardar_repos(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.proyecto_borrar(uuid) TO authenticated;

-- ─── Repo real de una tarea (el del issue, no el principal del proyecto) ───
CREATE OR REPLACE FUNCTION public.repo_de_tarea(p_tarea uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT coalesce(
    substring(t.github_issue_url FROM 'github\.com/([^/]+/[^/]+)/issues/'),
    pr.github_repo)
    FROM public.tareas t JOIN public.proyectos pr ON pr.id = t.proyecto_id
   WHERE t.id = p_tarea
$fn$;
REVOKE ALL ON FUNCTION public.repo_de_tarea(uuid) FROM PUBLIC, anon, authenticated;

-- ─── Parches en el lugar ───────────────────────────────────────────────────
-- Cada parche corre aislado (subtransacción): si uno no aplica, los demás siguen y el
-- resultado dice cuál falló y por qué. Devuelve 'aplicado', 'ya estaba' o 'ERROR: …'.
CREATE OR REPLACE FUNCTION pg_temp.parchar(p_firma text, p_viejo text, p_nuevo text)
RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  d text;
  n text;
BEGIN
  d := pg_get_functiondef(p_firma::regprocedure);
  IF position(p_nuevo IN d) > 0 THEN RETURN 'ya estaba'; END IF;
  n := replace(d, p_viejo, p_nuevo);
  IF n = d THEN RETURN 'ERROR: no se encontró el texto a parchar'; END IF;
  EXECUTE n;
  RETURN 'aplicado';
EXCEPTION WHEN others THEN
  RETURN 'ERROR: ' || SQLERRM;
END $fn$;

SELECT 'github_aplicar_issue' AS funcion, pg_temp.parchar(
  'public.github_aplicar_issue(text,jsonb)',
  'SELECT id INTO v_proyecto FROM public.proyectos WHERE lower(github_repo) = lower(p_repo);',
  'SELECT proyecto_id INTO v_proyecto FROM public.proyecto_repos WHERE lower(repo) = lower(p_repo);
  IF v_proyecto IS NULL THEN
    SELECT id INTO v_proyecto FROM public.proyectos WHERE lower(github_repo) = lower(p_repo);
  END IF;') AS resultado
UNION ALL SELECT 'tarea_actualizar_github', pg_temp.parchar(
  'public.tarea_actualizar_github(uuid,jsonb)',
  'SELECT github_repo INTO v_repo FROM public.proyectos WHERE id = t.proyecto_id;',
  'v_repo := public.repo_de_tarea(t.id);')
UNION ALL SELECT 'tarea_comentar_github', pg_temp.parchar(
  'public.tarea_comentar_github(uuid,text)',
  'SELECT ta.id, ta.github_numero, pr.github_repo INTO t',
  'SELECT ta.id, ta.github_numero, public.repo_de_tarea(ta.id) AS github_repo INTO t')
UNION ALL SELECT 'tarea_resincronizar_github', pg_temp.parchar(
  'public.tarea_resincronizar_github(uuid)',
  'SELECT ta.*, pr.github_repo INTO t',
  'SELECT ta.*, public.repo_de_tarea(ta.id) AS github_repo INTO t')
-- Opcional (solo la relectura tras un error de GitHub en repos secundarios). Dos reemplazos de una
-- sola línea para no depender de la indentación; en producción esta función fue editada a mano.
UNION ALL SELECT 'github_sync_tick (1/2)', pg_temp.parchar(
  'public.github_sync_tick()',
  '''/repos/'' || pr.github_repo || ''/issues/'' || t.github_numero, NULL, ''leer_issue''',
  '''/repos/'' || public.repo_de_tarea(t.id) || ''/issues/'' || t.github_numero, NULL, ''leer_issue''')
UNION ALL SELECT 'github_sync_tick (2/2)', pg_temp.parchar(
  'public.github_sync_tick()',
  'jsonb_build_object(''repo'', pr.github_repo))',
  'jsonb_build_object(''repo'', public.repo_de_tarea(t.id)))');

DO $$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    INSERT INTO supabase_migrations.schema_migrations (version, name)
    VALUES ('20261203140000', 'proyectos_varios_repos_y_borrar')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
