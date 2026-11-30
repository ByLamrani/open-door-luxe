DROP POLICY IF EXISTS "Users create own subscription payments" ON public.subscription_payments;
DROP POLICY IF EXISTS "Users update own subscription payments" ON public.subscription_payments;
REVOKE INSERT, UPDATE ON public.subscription_payments FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_profile_security_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND auth.uid() = OLD.user_id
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

CREATE OR REPLACE FUNCTION public.purchase_subscription_with_wallet(_tier text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _amount numeric;
  _wallet_id uuid;
  _balance numeric;
  _expires timestamptz;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  _amount := CASE _tier WHEN 'buyer_pro' THEN 9 WHEN 'seller_pro' THEN 20 ELSE NULL END;
  IF _amount IS NULL THEN RAISE EXCEPTION 'Invalid subscription tier'; END IF;

  SELECT id, balance INTO _wallet_id, _balance
  FROM public.wallets WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND OR _balance < _amount THEN RAISE EXCEPTION 'Insufficient wallet balance'; END IF;

  UPDATE public.wallets SET balance = balance - _amount, updated_at = now() WHERE id = _wallet_id;
  INSERT INTO public.wallet_transactions (wallet_id, amount, transaction_type, description)
  VALUES (_wallet_id, -_amount, 'subscription', 'Lamra Lux plan ' || _tier);

  _expires := now() + interval '1 month';
  UPDATE public.profiles SET subscription_tier = _tier, subscription_expires_at = _expires, updated_at = now()
  WHERE user_id = _uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  INSERT INTO public.subscription_payments (user_id, tier, amount, status, expires_at)
  VALUES (_uid, _tier, _amount, 'completed', _expires);
  RETURN jsonb_build_object('success', true, 'tier', _tier, 'expires_at', _expires);
END;
$function$;
REVOKE ALL ON FUNCTION public.purchase_subscription_with_wallet(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_subscription_with_wallet(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_subscription_payment(
  _payment_id uuid,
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
  _payment public.subscription_payments%ROWTYPE;
  _expected numeric;
  _expires timestamptz;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO _payment FROM public.subscription_payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription payment not found'; END IF;
  IF _payment.status = 'completed' THEN
    RETURN jsonb_build_object('success', true, 'already_completed', true);
  END IF;
  _expected := CASE _payment.tier WHEN 'buyer_pro' THEN 9 WHEN 'seller_pro' THEN 20 ELSE NULL END;
  IF _payment.status <> 'pending' OR _expected IS NULL
     OR round(_payment.amount, 2) <> _expected
     OR round(_actual_amount, 2) <> _expected
     OR upper(_currency) <> 'USD'
     OR length(COALESCE(_capture_id, '')) = 0 THEN
    RAISE EXCEPTION 'Payment does not match subscription';
  END IF;

  _expires := now() + interval '1 month';
  UPDATE public.subscription_payments
  SET status = 'completed', paypal_capture_id = _capture_id, expires_at = _expires, updated_at = now()
  WHERE id = _payment_id;
  UPDATE public.profiles
  SET subscription_tier = _payment.tier, subscription_expires_at = _expires, updated_at = now()
  WHERE user_id = _payment.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;
  RETURN jsonb_build_object('success', true, 'already_completed', false, 'tier', _payment.tier, 'expires_at', _expires);
END;
$function$;
REVOKE ALL ON FUNCTION public.complete_subscription_payment(uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_subscription_payment(uuid, text, numeric, text) TO service_role;