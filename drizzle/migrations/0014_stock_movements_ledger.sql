CREATE TABLE public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL,
  delta integer NOT NULL,
  previous_quantity integer NOT NULL,
  new_quantity integer NOT NULL,
  movement_type text NOT NULL,
  reason text NOT NULL DEFAULT 'inventory_adjustment',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_movements TO authenticated;
GRANT ALL ON public.stock_movements TO service_role;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage stock movements" ON public.stock_movements
  FOR ALL TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE INDEX stock_movements_product_created_idx ON public.stock_movements (product_id, created_at DESC);
CREATE OR REPLACE FUNCTION public.log_stock_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  old_quantity integer;
  quantity_delta integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.quantity IS NOT DISTINCT FROM OLD.quantity THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    old_quantity := 0;
  ELSE
    old_quantity := OLD.quantity;
  END IF;

  quantity_delta := NEW.quantity - old_quantity;
  IF quantity_delta <> 0 THEN
    INSERT INTO public.stock_movements (
      product_id, delta, previous_quantity, new_quantity, movement_type, reason, created_by
    ) VALUES (
      NEW.product_id,
      quantity_delta,
      old_quantity,
      NEW.quantity,
      CASE WHEN quantity_delta > 0 THEN 'in' ELSE 'out' END,
      CASE WHEN TG_OP = 'INSERT' THEN 'initial_stock' ELSE 'inventory_adjustment' END,
      auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.log_stock_movement() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER product_inventory_stock_movement
  AFTER INSERT OR UPDATE ON public.product_inventory
  FOR EACH ROW
  EXECUTE FUNCTION public.log_stock_movement();