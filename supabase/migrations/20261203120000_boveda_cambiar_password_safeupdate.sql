-- boveda_cambiar_password fallaba con «UPDATE requires a WHERE clause» (pg_safeupdate):
-- al restaurar la contraseña maestra el código ya estaba gastado y el reintento decía
-- «El código venció o no existe». Misma causa que 20261020120000 (boveda_reiniciar).
CREATE OR REPLACE FUNCTION public.boveda_cambiar_password(p_sal text, p_iter integer, p_envuelta text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.es_equipo() AND public.boveda_admin() AND public.boveda_verificada()) THEN
    RAISE EXCEPTION 'Solo un dueño o quien creó la bóveda puede cambiar la contraseña maestra (y debe haber pasado el código).';
  END IF;
  -- WHERE true: pg_safeupdate rechaza UPDATE sin WHERE (hay una sola fila).
  UPDATE public.boveda_config SET sal = p_sal, iteraciones = p_iter, clave_envuelta = p_envuelta, updated_at = now() WHERE true;
  IF NOT FOUND THEN RAISE EXCEPTION 'No hay bóveda.'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.boveda_cambiar_password(text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.boveda_cambiar_password(text, integer, text) TO authenticated;
