DROP POLICY IF EXISTS "Users can update their own orders" ON public.orders;
CREATE POLICY "Owners and admins can update orders"
  ON public.orders FOR UPDATE TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select public.has_role((select auth.uid()), 'admin'))
  )
  WITH CHECK (
    (select auth.uid()) = user_id
    OR (select public.has_role((select auth.uid()), 'admin'))
  );