ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS inventory_consumed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS referral_processed boolean NOT NULL DEFAULT false;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method = ANY (ARRAY['online'::text, 'cod'::text, 'wallet'::text, 'paypal'::text, 'cod_advance'::text]));

DROP POLICY IF EXISTS "Owners and admins can update orders" ON public.orders;
DROP POLICY IF EXISTS "Owners and admins can update orders" ON public.orders;
CREATE POLICY "Admins can update orders"
  ON public.orders FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION public.sanitize_customer_order_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Invalid order owner';
    END IF;
    NEW.status := 'pending';
    NEW.paypal_order_id := NULL;
    NEW.paypal_capture_id := NULL;
    NEW.vendor_id := NULL;
    NEW.vendor_share := 0;
    NEW.platform_fee := 0;
    NEW.cod_settled := false;
    NEW.inventory_consumed := false;
    NEW.referral_processed := false;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS sanitize_customer_order_insert ON public.orders;
CREATE TRIGGER sanitize_customer_order_insert
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sanitize_customer_order_insert();

DROP POLICY IF EXISTS "System updates topups" ON public.wallet_topups;
DROP POLICY IF EXISTS "Users create own topups" ON public.wallet_topups;
REVOKE INSERT, UPDATE ON public.wallet_topups FROM anon, authenticated;

DROP POLICY IF EXISTS "Users can update their own wallet" ON public.wallets;
REVOKE UPDATE ON public.wallets FROM anon, authenticated;
REVOKE INSERT ON public.wallet_transactions FROM anon, authenticated;
DROP POLICY IF EXISTS "Users can insert their own transactions" ON public.wallet_transactions;

CREATE OR REPLACE FUNCTION public.debit_own_wallet(
  _amount numeric,
  _transaction_type text,
  _description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _wallet_id uuid;
  _balance numeric;
BEGIN
  IF _uid IS NULL OR _amount IS NULL OR _amount <= 0
     OR _transaction_type NOT IN ('purchase', 'subscription')
     OR length(COALESCE(_description, '')) > 250 THEN
    RAISE EXCEPTION 'Invalid wallet payment';
  END IF;

  SELECT id, balance INTO _wallet_id, _balance
  FROM public.wallets WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND OR _balance < _amount THEN
    RAISE EXCEPTION 'Insufficient wallet balance';
  END IF;

  UPDATE public.wallets
  SET balance = balance - _amount, updated_at = now()
  WHERE id = _wallet_id
  RETURNING balance INTO _balance;

  INSERT INTO public.wallet_transactions (wallet_id, amount, transaction_type, description)
  VALUES (_wallet_id, -_amount, _transaction_type, COALESCE(_description, 'Wallet payment'));

  RETURN jsonb_build_object('success', true, 'balance', _balance);
END;
$function$;
REVOKE ALL ON FUNCTION public.debit_own_wallet(numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.debit_own_wallet(numeric, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_wallet_topup(
  _topup_id uuid,
  _capture_id text,
  _actual_amount numeric,
  _currency text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _topup public.wallet_topups%ROWTYPE;
  _wallet_id uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO _topup FROM public.wallet_topups WHERE id = _topup_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Top-up not found'; END IF;
  IF _topup.status = 'completed' THEN
    RETURN jsonb_build_object('success', true, 'already_completed', true);
  END IF;
  IF _topup.status <> 'pending'
     OR round(_topup.amount, 2) <> round(_actual_amount, 2)
     OR upper(_topup.currency) <> upper(_currency)
     OR length(COALESCE(_capture_id, '')) = 0 THEN
    RAISE EXCEPTION 'Payment does not match pending top-up';
  END IF;

  UPDATE public.wallet_topups
  SET status = 'completed', paypal_capture_id = _capture_id, updated_at = now()
  WHERE id = _topup_id;

  UPDATE public.wallets
  SET balance = balance + _topup.amount, updated_at = now()
  WHERE user_id = _topup.user_id
  RETURNING id INTO _wallet_id;
  IF _wallet_id IS NULL THEN
    INSERT INTO public.wallets (user_id, balance)
    VALUES (_topup.user_id, _topup.amount)
    RETURNING id INTO _wallet_id;
  END IF;

  INSERT INTO public.wallet_transactions (wallet_id, amount, transaction_type, description)
  VALUES (_wallet_id, _topup.amount, 'topup', 'PayPal top-up ' || _topup.id::text);

  RETURN jsonb_build_object('success', true, 'already_completed', false);
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_wallet_topup(uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_wallet_topup(uuid, text, numeric, text) TO service_role;
REVOKE ALL ON FUNCTION public.credit_wallet_from_topup(uuid, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_from_topup(uuid, numeric, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.consume_inventory_for_order(_order_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _order public.orders%ROWTYPE;
  _line jsonb;
  _product_id text;
  _quantity integer;
  _available integer;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _order
  FROM public.orders
  WHERE order_id = _order_id AND user_id = _uid
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF _order.inventory_consumed THEN RETURN; END IF;
  IF jsonb_typeof(_order.items) <> 'array' THEN RAISE EXCEPTION 'Invalid order items'; END IF;

  FOR _line IN SELECT value FROM jsonb_array_elements(_order.items) AS value LOOP
    _product_id := _line->>'id';
    IF _product_id IS NULL OR length(_product_id) > 100
       OR COALESCE(_line->>'quantity', '') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Invalid order item';
    END IF;
    _quantity := (_line->>'quantity')::integer;
    IF _quantity < 1 THEN RAISE EXCEPTION 'Invalid order quantity'; END IF;

    SELECT quantity INTO _available
    FROM public.product_inventory WHERE product_id = _product_id FOR UPDATE;
    IF FOUND THEN
      IF _available < _quantity THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
      UPDATE public.product_inventory
      SET quantity = quantity - _quantity, updated_at = now()
      WHERE product_id = _product_id;
    END IF;
  END LOOP;

  UPDATE public.orders SET inventory_consumed = true WHERE id = _order.id;
END;
$function$;
REVOKE ALL ON FUNCTION public.consume_inventory_for_order(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_inventory_for_order(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.consume_inventory(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_inventory(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_profile_security_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() = OLD.user_id
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.referred_by IS DISTINCT FROM OLD.referred_by
       OR NEW.referred_product_id IS DISTINCT FROM OLD.referred_product_id
       OR NEW.referred_units_counter IS DISTINCT FROM OLD.referred_units_counter
       OR NEW.referral_product_rewarded IS DISTINCT FROM OLD.referral_product_rewarded
       OR NEW.referral_code IS DISTINCT FROM OLD.referral_code
       OR NEW.account_type IS DISTINCT FROM OLD.account_type
       OR NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
       OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at
       OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.document_url IS DISTINCT FROM OLD.document_url THEN
      RAISE EXCEPTION 'Protected profile fields cannot be changed directly';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS guard_profile_security_fields ON public.profiles;
CREATE TRIGGER guard_profile_security_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_security_fields();

CREATE OR REPLACE FUNCTION public.claim_referral_code(_code text, _product_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _referrer uuid;
  _product text := NULLIF(btrim(_product_id), '');
  _updated uuid;
BEGIN
  IF _uid IS NULL OR length(COALESCE(_code, '')) > 32 THEN
    RAISE EXCEPTION 'Invalid referral request';
  END IF;
  _referrer := public.resolve_referral_code(upper(btrim(_code)));
  IF _referrer IS NULL OR _referrer = _uid THEN
    RETURN jsonb_build_object('success', false);
  END IF;
  IF _product IS NOT NULL AND length(_product) > 100 THEN
    RAISE EXCEPTION 'Invalid referral product';
  END IF;

  UPDATE public.profiles p
  SET referred_by = _referrer, referred_product_id = _product
  WHERE p.user_id = _uid AND p.referred_by IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.user_id = _uid)
  RETURNING p.user_id INTO _updated;
  RETURN jsonb_build_object('success', _updated IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_referral_code(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_referral_code(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.award_referral_rewards_for_order(_order_uuid uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _order public.orders%ROWTYPE;
  _prof public.profiles%ROWTYPE;
  _line jsonb;
  _product_ids text[] := ARRAY[]::text[];
  _unit_count integer := 0;
  _qty integer;
  _before integer;
  _after integer;
  _milestones integer;
  _payout numeric := 0;
  _wallet_id uuid;
BEGIN
  SELECT * INTO _order FROM public.orders WHERE id = _order_uuid FOR UPDATE;
  IF NOT FOUND OR _order.referral_processed THEN RETURN 0; END IF;
  IF (_order.payment_method IN ('cod', 'cod_advance') AND _order.status NOT IN ('delivered', 'received'))
     OR (_order.payment_method NOT IN ('cod', 'cod_advance') AND _order.status NOT IN ('processing', 'shipped', 'delivered', 'received')) THEN
    RETURN 0;
  END IF;

  UPDATE public.orders SET referral_processed = true WHERE id = _order.id;
  SELECT * INTO _prof FROM public.profiles WHERE user_id = _order.user_id FOR UPDATE;
  IF NOT FOUND OR _prof.referred_by IS NULL THEN RETURN 0; END IF;
  IF jsonb_typeof(_order.items) <> 'array' THEN RETURN 0; END IF;

  FOR _line IN SELECT value FROM jsonb_array_elements(_order.items) AS value LOOP
    IF COALESCE(_line->>'quantity', '') ~ '^[0-9]+$' THEN
      _qty := (_line->>'quantity')::integer;
      IF _qty > 0 AND _line->>'id' IS NOT NULL THEN
        _unit_count := _unit_count + _qty;
        _product_ids := array_append(_product_ids, _line->>'id');
      END IF;
    END IF;
  END LOOP;
  IF _unit_count <= 0 THEN RETURN 0; END IF;

  _before := COALESCE(_prof.referred_units_counter, 0);
  _after := _before + _unit_count;
  IF _prof.referred_product_id IS NOT NULL
     AND NOT _prof.referral_product_rewarded
     AND _prof.referred_product_id = ANY(_product_ids) THEN
    _payout := _payout + 1;
    INSERT INTO public.referral_rewards (referrer_id, referred_user_id, order_id, reward_type, amount)
    VALUES (_prof.referred_by, _order.user_id, _order.order_id, 'product_invite', 1);
    UPDATE public.profiles SET referral_product_rewarded = true WHERE user_id = _order.user_id;
  END IF;

  _milestones := (_after / 20) - (_before / 20);
  IF _milestones > 0 THEN
    _payout := _payout + _milestones;
    INSERT INTO public.referral_rewards (referrer_id, referred_user_id, order_id, reward_type, amount)
    VALUES (_prof.referred_by, _order.user_id, _order.order_id, 'platform_invite', _milestones);
  END IF;
  UPDATE public.profiles SET referred_units_counter = _after WHERE user_id = _order.user_id;

  IF _payout > 0 THEN
    SELECT id INTO _wallet_id FROM public.wallets WHERE user_id = _prof.referred_by FOR UPDATE;
    IF _wallet_id IS NULL THEN
      INSERT INTO public.wallets (user_id, balance, available_balance)
      VALUES (_prof.referred_by, _payout, _payout)
      RETURNING id INTO _wallet_id;
    ELSE
      UPDATE public.wallets
      SET balance = balance + _payout,
          available_balance = available_balance + _payout,
          updated_at = now()
      WHERE id = _wallet_id;
    END IF;
    INSERT INTO public.wallet_transactions (wallet_id, amount, transaction_type, description)
    VALUES (_wallet_id, _payout, 'referral_reward', 'Invite reward for order ' || COALESCE(_order.order_id, ''));
  END IF;
  RETURN _payout;
END;
$function$;
REVOKE ALL ON FUNCTION public.award_referral_rewards_for_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_referral_rewards_for_order(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.process_referral_rewards(_order_id text, _product_ids text[], _unit_count integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _order public.orders%ROWTYPE;
  _reward numeric := 0;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _order FROM public.orders WHERE order_id = _order_id AND user_id = _uid;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'rewarded', 0); END IF;
  _reward := public.award_referral_rewards_for_order(_order.id);
  RETURN jsonb_build_object('ok', true, 'rewarded', _reward);
END;
$function$;
REVOKE ALL ON FUNCTION public.process_referral_rewards(text, text[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_referral_rewards(text, text[], integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.process_order_referral_reward_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.award_referral_rewards_for_order(NEW.id);
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS process_order_referral_reward ON public.orders;
CREATE TRIGGER process_order_referral_reward
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.process_order_referral_reward_trigger();

DROP POLICY IF EXISTS "Products are publicly readable" ON public.products;
CREATE POLICY "Valid catalog products are publicly readable"
  ON public.products FOR SELECT TO anon, authenticated
  USING (price >= 0 AND length(btrim(name)) > 0);

DROP POLICY IF EXISTS "Anyone can read currency rates" ON public.currency_rates;
CREATE POLICY "Valid public currency rates"
  ON public.currency_rates FOR SELECT TO anon, authenticated
  USING (id ~ '^[A-Z]{3}(_[A-Z]{3})?$' AND rate > 0 AND rate < 10000);

DROP POLICY IF EXISTS "Profile photos are publicly accessible" ON storage.objects;
CREATE POLICY "Owners and admins can list profile photos"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-photos'
    AND (
      (storage.foldername(name))[1] = (select auth.uid())::text
      OR (select public.has_role((select auth.uid()), 'admin'::public.app_role))
    )
  );