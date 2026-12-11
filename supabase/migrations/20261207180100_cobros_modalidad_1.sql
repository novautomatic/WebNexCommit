-- Cobros a clientes · modalidad de pago, parte 1 de 2: cuentas de los socios,
-- columnas `modalidad` / `cuenta_id` e IVA según la modalidad.
--   directo   = paga la empresa: neto + IVA 19 %, transferencia a la cuenta de
--               la empresa (`cobros_config`). Es lo que había hasta hoy.
--   indirecto = sin IVA, transferencia a la cuenta de uno de los socios
--               (`cobros_cuentas`, obligatoria).
-- Los cobros que crea una mensualidad heredan su modalidad y cuenta.
-- Correr después de las 6 partes de cobros (20261207160100–160600). Idempotente.
-- Si se vuelve a correr la parte 2 de cobros, volver a correr esta.

-- ─── Cuentas de los socios (para pagos indirectos) ──────────────────────────
CREATE TABLE IF NOT EXISTS public.cobros_cuentas (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre        text NOT NULL CHECK (length(trim(nombre)) > 0),  -- cómo se ve en el panel
  titular       text,
  rut           text,
  banco         text,
  tipo_cuenta   text,
  numero_cuenta text,
  correo_pagos  text,
  activo        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.cobros_cuentas IS
  'Cuentas de los socios para cobros indirectos (sin IVA). Solo dueños; nunca en git.';
ALTER TABLE public.cobros_cuentas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cobros_cuentas FROM anon;
DROP POLICY IF EXISTS cobros_cuentas_duenos ON public.cobros_cuentas;
CREATE POLICY cobros_cuentas_duenos ON public.cobros_cuentas FOR ALL TO authenticated
  USING (coalesce(public.es_dueno(), false)) WITH CHECK (coalesce(public.es_dueno(), false));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cobros_cuentas TO authenticated;

-- ─── Modalidad en mensualidades y cobros ─────────────────────────────────────
ALTER TABLE public.cobros_clientes
  ADD COLUMN IF NOT EXISTS modalidad text NOT NULL DEFAULT 'directo',
  ADD COLUMN IF NOT EXISTS cuenta_id uuid REFERENCES public.cobros_cuentas(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'cobros' AND column_name = 'modalidad') THEN
    ALTER TABLE public.cobros
      ADD COLUMN modalidad text NOT NULL DEFAULT 'directo',
      ADD COLUMN cuenta_id uuid REFERENCES public.cobros_cuentas(id) ON DELETE RESTRICT;
    ALTER TABLE public.cobros DROP COLUMN IF EXISTS total, DROP COLUMN IF EXISTS iva;
    ALTER TABLE public.cobros
      ADD COLUMN iva   integer GENERATED ALWAYS AS
        (CASE WHEN modalidad = 'directo' THEN round((monto_fijo + monto_extra) * 0.19)::int ELSE 0 END) STORED,
      ADD COLUMN total integer GENERATED ALWAYS AS
        (monto_fijo + monto_extra
         + CASE WHEN modalidad = 'directo' THEN round((monto_fijo + monto_extra) * 0.19)::int ELSE 0 END) STORED;
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cobros', 'cobros_clientes'] LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_modalidad');
    EXECUTE format($f$ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (
      modalidad IN ('directo', 'indirecto') AND (modalidad = 'directo' OR cuenta_id IS NOT NULL))$f$, t, t || '_modalidad');
  END LOOP;
END $$;
CREATE INDEX IF NOT EXISTS cobros_cuenta_idx ON public.cobros (cuenta_id) WHERE cuenta_id IS NOT NULL;

GRANT INSERT (modalidad, cuenta_id), UPDATE (modalidad, cuenta_id) ON public.cobros TO authenticated;

-- Estado según lo pagado (con o sin IVA) y herencia desde la mensualidad.
CREATE OR REPLACE FUNCTION public.cobros_antes_de_guardar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_total int;
BEGIN
  NEW.updated_at := now();
  IF TG_TABLE_NAME = 'cobros' THEN
    IF TG_OP = 'INSERT' AND NEW.cobro_cliente_id IS NOT NULL THEN
      SELECT cc.modalidad, cc.cuenta_id INTO NEW.modalidad, NEW.cuenta_id
        FROM public.cobros_clientes cc WHERE cc.id = NEW.cobro_cliente_id;
      NEW.modalidad := coalesce(NEW.modalidad, 'directo');
    END IF;
    IF NEW.modalidad = 'directo' THEN NEW.cuenta_id := NULL; END IF;
    v_total := NEW.monto_fijo + NEW.monto_extra
             + CASE WHEN NEW.modalidad = 'directo' THEN round((NEW.monto_fijo + NEW.monto_extra) * 0.19)::int ELSE 0 END;
    IF NEW.estado IN ('por_cobrar', 'pagado') THEN
      NEW.estado := CASE WHEN v_total > 0 AND NEW.pagado >= v_total THEN 'pagado' ELSE 'por_cobrar' END;
    END IF;
    NEW.pagado_at := CASE WHEN NEW.estado = 'pagado' THEN coalesce(NEW.pagado_at, now()) END;
  ELSIF TG_TABLE_NAME = 'cobros_clientes' THEN
    IF NEW.modalidad = 'directo' THEN NEW.cuenta_id := NULL; END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS cobros_clientes_guardar ON public.cobros_clientes;
CREATE TRIGGER cobros_clientes_guardar BEFORE INSERT OR UPDATE ON public.cobros_clientes
  FOR EACH ROW EXECUTE FUNCTION public.cobros_antes_de_guardar();
DROP TRIGGER IF EXISTS cobros_cuentas_guardar ON public.cobros_cuentas;
CREATE TRIGGER cobros_cuentas_guardar BEFORE UPDATE ON public.cobros_cuentas
  FOR EACH ROW EXECUTE FUNCTION public.cobros_antes_de_guardar();

COMMENT ON COLUMN public.cobros.modalidad IS
  'directo = empresa, neto + IVA, cuenta de la empresa; indirecto = sin IVA, cuenta del socio `cuenta_id`.';
