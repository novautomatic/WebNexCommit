-- Cobros a clientes · parte 2 de 6: tabla `cobros` (montos netos + IVA, estado
-- deducido de lo pagado), trigger y permisos. Idempotente.

-- ─── Cobros ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cobros (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cobro_cliente_id  uuid REFERENCES public.cobros_clientes(id) ON DELETE SET NULL,
  cliente_id        uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  periodo           text,
  fecha_cobro       date,
  vence_el          date,
  concepto          text NOT NULL CHECK (length(trim(concepto)) > 0),
  monto_fijo        integer NOT NULL DEFAULT 0 CHECK (monto_fijo >= 0),
  tiene_extra       boolean NOT NULL DEFAULT false,
  extra_detalle     text,
  monto_extra       integer NOT NULL DEFAULT 0 CHECK (monto_extra >= 0),
  estado            text NOT NULL DEFAULT 'por_cobrar',
  pagado_at         timestamptz,
  notas             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- El trigger de la v1 usa columnas que se borran aquí: se rehace al final.
DROP TRIGGER IF EXISTS cobros_guardar ON public.cobros;

ALTER TABLE public.cobros
  ADD COLUMN IF NOT EXISTS pagado        integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS plan_id        uuid,
  ADD COLUMN IF NOT EXISTS cuota_orden    smallint,
  ADD COLUMN IF NOT EXISTS factura_numero text,
  ADD COLUMN IF NOT EXISTS factura_path   text;
ALTER TABLE public.cobros DROP COLUMN IF EXISTS cobrado_at;
ALTER TABLE public.cobros ALTER COLUMN periodo DROP NOT NULL,
                          ALTER COLUMN fecha_cobro DROP NOT NULL,
                          ALTER COLUMN vence_el DROP NOT NULL;

-- Neto / IVA 19 % / total (la v1 tenía solo `total` = fijo + extra).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'cobros' AND column_name = 'neto') THEN
    ALTER TABLE public.cobros DROP COLUMN IF EXISTS total;
    ALTER TABLE public.cobros
      ADD COLUMN neto  integer GENERATED ALWAYS AS (monto_fijo + monto_extra) STORED,
      ADD COLUMN iva   integer GENERATED ALWAYS AS (round((monto_fijo + monto_extra) * 0.19)::int) STORED,
      ADD COLUMN total integer GENERATED ALWAYS AS (monto_fijo + monto_extra + round((monto_fijo + monto_extra) * 0.19)::int) STORED;
  END IF;
END $$;

-- Estados: esperando_hito (cuota «al lanzar»), por_cobrar, pagado, anulado.
-- «Abonado» no es un estado: es por_cobrar con pagado > 0.
UPDATE public.cobros SET estado = 'por_cobrar' WHERE estado = 'cobrado';
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_estado_check;
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_estado;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_estado
  CHECK (estado IN ('esperando_hito', 'por_cobrar', 'pagado', 'anulado'));
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_periodo_check;
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_periodo;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_periodo CHECK (periodo IS NULL OR periodo ~ '^\d{4}-\d{2}$');
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_vence;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_vence CHECK (vence_el IS NULL OR fecha_cobro IS NULL OR vence_el >= fecha_cobro);
ALTER TABLE public.cobros DROP CONSTRAINT IF EXISTS cobros_fechas;
ALTER TABLE public.cobros ADD CONSTRAINT cobros_fechas
  CHECK (estado IN ('esperando_hito', 'anulado') OR (fecha_cobro IS NOT NULL AND vence_el IS NOT NULL AND periodo IS NOT NULL));

CREATE UNIQUE INDEX IF NOT EXISTS cobros_mensual_periodo
  ON public.cobros (cobro_cliente_id, periodo) WHERE cobro_cliente_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cobros_periodo_idx ON public.cobros (periodo, fecha_cobro);
CREATE INDEX IF NOT EXISTS cobros_cliente_idx ON public.cobros (cliente_id);

COMMENT ON TABLE public.cobros IS
  'Cobros a clientes, montos netos (registro contable: conservar 6 años por lo tributario). Solo dueños.';

-- updated_at; en cobros, el estado sale de lo pagado (salvo hito o anulado).
CREATE OR REPLACE FUNCTION public.cobros_antes_de_guardar()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_total int;
BEGIN
  NEW.updated_at := now();
  IF TG_TABLE_NAME = 'cobros' THEN
    v_total := NEW.monto_fijo + NEW.monto_extra + round((NEW.monto_fijo + NEW.monto_extra) * 0.19)::int;
    IF NEW.estado IN ('por_cobrar', 'pagado') THEN
      NEW.estado := CASE WHEN v_total > 0 AND NEW.pagado >= v_total THEN 'pagado' ELSE 'por_cobrar' END;
    END IF;
    NEW.pagado_at := CASE WHEN NEW.estado = 'pagado' THEN coalesce(NEW.pagado_at, now()) END;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS cobros_clientes_guardar ON public.cobros_clientes;
CREATE TRIGGER cobros_clientes_guardar BEFORE UPDATE ON public.cobros_clientes
  FOR EACH ROW EXECUTE FUNCTION public.cobros_antes_de_guardar();
DROP TRIGGER IF EXISTS cobros_guardar ON public.cobros;
CREATE TRIGGER cobros_guardar BEFORE INSERT OR UPDATE ON public.cobros
  FOR EACH ROW EXECUTE FUNCTION public.cobros_antes_de_guardar();

-- ─── RLS: solo dueños ───────────────────────────────────────────────────────
ALTER TABLE public.cobros_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cobros_clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cobros ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cobros_config, public.cobros_clientes, public.cobros FROM anon;

DROP POLICY IF EXISTS cobros_config_duenos ON public.cobros_config;
CREATE POLICY cobros_config_duenos ON public.cobros_config FOR ALL TO authenticated
  USING (coalesce(public.es_dueno(), false)) WITH CHECK (coalesce(public.es_dueno(), false));
DROP POLICY IF EXISTS cobros_clientes_duenos ON public.cobros_clientes;
CREATE POLICY cobros_clientes_duenos ON public.cobros_clientes FOR ALL TO authenticated
  USING (coalesce(public.es_dueno(), false)) WITH CHECK (coalesce(public.es_dueno(), false));
DROP POLICY IF EXISTS cobros_duenos ON public.cobros;
CREATE POLICY cobros_duenos ON public.cobros FOR ALL TO authenticated
  USING (coalesce(public.es_dueno(), false)) WITH CHECK (coalesce(public.es_dueno(), false));

GRANT SELECT, UPDATE ON public.cobros_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cobros_clientes, public.cobros TO authenticated;
-- `pagado` lo mantiene la parte 2 (abonos): el panel no lo escribe.
REVOKE INSERT, UPDATE ON public.cobros FROM authenticated;
GRANT INSERT (cobro_cliente_id, cliente_id, periodo, fecha_cobro, vence_el, concepto, monto_fijo, tiene_extra,
              extra_detalle, monto_extra, estado, notas, plan_id, cuota_orden, factura_numero, factura_path)
  ON public.cobros TO authenticated;
GRANT UPDATE (periodo, fecha_cobro, vence_el, concepto, monto_fijo, tiene_extra, extra_detalle, monto_extra,
              estado, notas, factura_numero, factura_path)
  ON public.cobros TO authenticated;
