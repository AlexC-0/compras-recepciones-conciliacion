SET search_path = compras;
-- El bloqueo de sesión no concede al rol de ejecución permisos para modificar cuentas.
CREATE FUNCTION lock_session(session_hash text) RETURNS TABLE(id uuid,username text,display_name text,role text,csrf text) LANGUAGE sql SECURITY DEFINER SET search_path=compras,pg_temp AS $$
 SELECT u.id,u.username,u.display_name,u.role,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=session_hash AND s.expires_at>clock_timestamp() AND u.active FOR SHARE OF s,u;
$$;
REVOKE ALL ON FUNCTION lock_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_session(text) TO compras_runtime;
