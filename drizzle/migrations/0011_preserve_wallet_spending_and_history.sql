GRANT UPDATE ON public.wallets TO authenticated;
CREATE POLICY "Users can update their own wallet"
  ON public.wallets FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.prevent_customer_wallet_credits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.balance > OLD.balance
       OR NEW.available_balance > OLD.available_balance
       OR NEW.pending_balance > OLD.pending_balance
       OR NEW.lifetime_earnings > OLD.lifetime_earnings
       OR NEW.balance < 0 OR NEW.available_balance < 0
       OR NEW.pending_balance < 0 OR NEW.lifetime_earnings < 0 THEN
      RAISE EXCEPTION 'Wallet balances can only be credited by trusted payment operations';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS prevent_customer_wallet_credits ON public.wallets;
CREATE TRIGGER prevent_customer_wallet_credits
  BEFORE UPDATE ON public.wallets
  FOR EACH ROW EXECUTE FUNCTION public.prevent_customer_wallet_credits();

GRANT INSERT ON public.wallet_transactions TO authenticated;
CREATE POLICY "Users can insert their own transactions"
  ON public.wallet_transactions FOR INSERT TO authenticated
  WITH CHECK (wallet_id IN (
    SELECT id FROM public.wallets WHERE user_id = (select auth.uid())
  ));