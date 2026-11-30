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
       OR NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
       OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at THEN
      RAISE EXCEPTION 'Protected referral and subscription fields require a trusted operation';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;