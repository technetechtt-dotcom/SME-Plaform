-- Public verification exposes only a limited projection through a definer function.
CREATE OR REPLACE FUNCTION public.verify_completion(record_id uuid)
RETURNS TABLE(programme_name text,issuer text,issued_on date,status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT g.programme_name,o.name,g.issued_at::date,CASE WHEN g.revoked_at IS NULL THEN 'valid' ELSE 'revoked' END
 FROM public.incubation_graduations g JOIN public.organisations o ON o.id=g.organisation_id
 WHERE g.id=record_id
$$;
REVOKE ALL ON FUNCTION public.verify_completion(uuid) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sme_runtime') THEN GRANT EXECUTE ON FUNCTION public.verify_completion(uuid) TO sme_runtime; END IF;
END $$;
