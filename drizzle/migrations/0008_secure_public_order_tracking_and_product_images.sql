DROP POLICY IF EXISTS "Anyone can view orders by order_id for tracking" ON public.orders;
DROP POLICY IF EXISTS "Users can view their own orders" ON public.orders;
CREATE POLICY "Owners and admins can view orders"
  ON public.orders FOR SELECT TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select public.has_role((select auth.uid()), 'admin'))
  );

DROP POLICY IF EXISTS "Anyone reads product images" ON storage.objects;
CREATE POLICY "Admins read product images for signed links"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (select public.has_role((select auth.uid()), 'admin'))
  );