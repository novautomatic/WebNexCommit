-- Bóveda · Buzón de claves, parte 2/2: funciones. Requiere la parte 1.
-- Con pg_safeupdate todo UPDATE/DELETE necesita WHERE.

-- Estado visible para todo el equipo SIN abrir la bóveda: ¿está activo?, llave pública
-- para cifrar y cuántas claves esperan. Nunca devuelve contenido.
CREATE OR REPLACE FUNCTION public.boveda_buzon_estado()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_publica text;
  v_existe  boolean;
  v_n       integer;
  v_antigua timestamptz;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  SELECT clave_publica, true INTO v_publica, v_existe FROM public.boveda_config LIMIT 1;
  SELECT count(*), min(created_at) INTO v_n, v_antigua FROM public.boveda_buzon;
  RETURN jsonb_build_object(
    'existe', coalesce(v_existe, false),
    'activo', v_publica IS NOT NULL,
    'publica', v_publica,
    'pendientes', v_n,
    'mas_antigua', v_antigua
  );
END $$;

-- Activa el buzón: la primera persona que abre la bóveda genera el par de llaves en su
-- navegador. Solo se puede una vez (cambiar la llave dejaría huérfano lo ya dejado).
CREATE OR REPLACE FUNCTION public.boveda_buzon_activar(p_publica text, p_privada_sellada text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.es_equipo() AND public.boveda_verificada()) THEN
    RAISE EXCEPTION 'Abre la bóveda (código por correo) para activar el buzón.';
  END IF;
  IF coalesce(char_length(p_publica), 0) NOT BETWEEN 80 AND 200
     OR coalesce(char_length(p_privada_sellada), 0) NOT BETWEEN 60 AND 2000 THEN
    RAISE EXCEPTION 'Llaves inválidas.';
  END IF;
  UPDATE public.boveda_config
     SET clave_publica = p_publica, clave_privada_sellada = p_privada_sellada
   WHERE clave_publica IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'El buzón ya estaba activo (o no hay bóveda).'; END IF;
END $$;

-- Deja una clave ya cifrada. No hace falta abrir la bóveda; sí ser del equipo.
CREATE OR REPLACE FUNCTION public.boveda_buzon_dejar(p_sobre text, p_proyecto uuid DEFAULT NULL, p_via text DEFAULT 'pagina')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.es_equipo() THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.boveda_config WHERE clave_publica IS NOT NULL) THEN
    RAISE EXCEPTION 'El buzón aún no está activo: alguien del equipo debe abrir la Bóveda una vez.';
  END IF;
  IF (SELECT count(*) FROM public.boveda_buzon) >= 300 THEN
    RAISE EXCEPTION 'El buzón está lleno: abre la Bóveda y archiva lo pendiente.';
  END IF;
  IF p_proyecto IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.proyectos WHERE id = p_proyecto) THEN
    p_proyecto := NULL;
  END IF;
  INSERT INTO public.boveda_buzon (equipo_id, sobre, proyecto_id, via)
  VALUES (public.mi_equipo_id(), p_sobre, p_proyecto, CASE WHEN p_via IN ('pagina', 'claude', 'whatsapp') THEN p_via ELSE 'pagina' END)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Con la bóveda abierta: la llave privada sellada y lo que hay en el buzón (todo cifrado).
CREATE OR REPLACE FUNCTION public.boveda_buzon_leer()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_priv text;
BEGIN
  IF NOT (public.es_equipo() AND public.boveda_verificada()) THEN
    RAISE EXCEPTION 'Abre la bóveda (código por correo) para ver el buzón.';
  END IF;
  SELECT clave_privada_sellada INTO v_priv FROM public.boveda_config LIMIT 1;
  RETURN jsonb_build_object(
    'privada_sellada', v_priv,
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', b.id, 'sobre', b.sobre, 'proyecto_id', b.proyecto_id, 'via', b.via,
               'created_at', b.created_at, 'dejado_por', e.nombre)
             ORDER BY b.created_at)
        FROM public.boveda_buzon b LEFT JOIN public.equipo e ON e.id = b.equipo_id
    ), '[]'::jsonb)
  );
END $$;

-- Pasa una clave del buzón a la bóveda (ya cifrada con la llave de datos) y la saca del
-- buzón en el mismo paso: si algo falla no se pierde ni se duplica.
CREATE OR REPLACE FUNCTION public.boveda_buzon_archivar(p_id uuid, p_datos text, p_proyecto uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.es_equipo() AND public.boveda_verificada()) THEN
    RAISE EXCEPTION 'Abre la bóveda (código por correo) para archivar.';
  END IF;
  DELETE FROM public.boveda_buzon WHERE id = p_id;
  IF NOT FOUND THEN RETURN false; END IF; -- otra pestaña ya la archivó
  INSERT INTO public.boveda_entradas (datos, proyecto_id)
  VALUES (p_datos, CASE WHEN EXISTS (SELECT 1 FROM public.proyectos WHERE id = p_proyecto) THEN p_proyecto END);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.boveda_buzon_descartar(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.es_equipo() AND public.boveda_verificada()) THEN
    RAISE EXCEPTION 'Abre la bóveda (código por correo) para descartar.';
  END IF;
  DELETE FROM public.boveda_buzon WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION
  public.boveda_buzon_estado(), public.boveda_buzon_activar(text, text), public.boveda_buzon_dejar(text, uuid, text),
  public.boveda_buzon_leer(), public.boveda_buzon_archivar(uuid, text, uuid), public.boveda_buzon_descartar(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.boveda_buzon_estado(), public.boveda_buzon_activar(text, text), public.boveda_buzon_dejar(text, uuid, text),
  public.boveda_buzon_leer(), public.boveda_buzon_archivar(uuid, text, uuid), public.boveda_buzon_descartar(uuid)
  TO authenticated;
