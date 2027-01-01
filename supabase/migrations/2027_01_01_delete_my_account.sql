-- Permite que cada persona elimine su propia cuenta desde la app.
-- Se puede correr más de una vez. No borra nada al aplicarla.

-- Solo borra a quien llama. El resto de sus datos cae en cascada desde auth.users.
-- search_path incluye public porque la cascada activa update_goal_on_deposit, que lo necesita.
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS VOID AS $$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Inicia sesión para eliminar tu cuenta';
  END IF;

  -- Las invitaciones guardan el correo aunque no estén ligadas a la cuenta.
  DELETE FROM public.household_invitations
  WHERE lower(invited_email) = (SELECT lower(email) FROM auth.users WHERE id = v_user);

  -- Salir primero del hogar: así se aplican las mismas reglas que al salir desde la app.
  DELETE FROM public.household_members WHERE user_id = v_user;

  DELETE FROM auth.users WHERE id = v_user;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE EXECUTE ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

-- Comprobación: solo lee configuración, no datos de personas.
SELECT 'Eliminar mi cuenta' AS revision,
  CASE WHEN has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE')
        AND has_table_privilege((SELECT proowner FROM pg_proc WHERE oid = 'public.delete_my_account()'::regprocedure), 'auth.users', 'DELETE')
       THEN 'OK' ELSE 'REVISAR' END AS resultado;
