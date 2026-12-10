-- ============================================================================
-- SECRETARIA VIRTUAL IAD v2.0 - POLITICAS RLS & RPCs POST-ONLY (PROXY UFJF)
-- ============================================================================
-- Execute APOS sql/01_v2_schema.sql no SQL Editor do Supabase.
-- Todas as operacoes do frontend v2.0 utilizam exclusivamente GET e POST
-- (via upsert Prefer: resolution=merge-duplicates ou POST /rest/v1/rpc/...),
-- garantindo imunidade a bloqueios de PATCH/DELETE em proxies institucionais.
-- ============================================================================

-- 1. Habilitar RLS em todas as tabelas v2_*
DO $$
DECLARE
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'v2_settings', 'v2_organs', 'v2_rooms', 'v2_semesters',
        'v2_classes', 'v2_class_exceptions', 'v2_bookings', 'v2_loans',
        'v2_requisitions', 'v2_inventory', 'v2_inventory_logs',
        'v2_contracts', 'v2_internships', 'v2_scholars', 'v2_interruptions',
        'v2_employees', 'v2_labs', 'v2_keys', 'v2_meetings',
        'v2_notes', 'v2_audit_logs'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS "v2_anon_select" ON public.%I;', tbl);
        EXECUTE format('CREATE POLICY "v2_anon_select" ON public.%I FOR SELECT USING (true);', tbl);

        EXECUTE format('DROP POLICY IF EXISTS "v2_anon_insert" ON public.%I;', tbl);
        EXECUTE format('CREATE POLICY "v2_anon_insert" ON public.%I FOR INSERT WITH CHECK (true);', tbl);

        EXECUTE format('DROP POLICY IF EXISTS "v2_anon_update" ON public.%I;', tbl);
        EXECUTE format('CREATE POLICY "v2_anon_update" ON public.%I FOR UPDATE USING (true) WITH CHECK (true);', tbl);

        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO anon, authenticated;', tbl);
    END LOOP;
END $$;

-- 2. RPCs auxiliares POST-only para moderacao de usuarios em secretaria_usuarios
--    (mantem 100% compatibilidade com DFD sem usar PATCH/DELETE direto)
CREATE OR REPLACE FUNCTION public.aprovar_usuario_secretaria(user_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.secretaria_usuarios
  SET status = 'aprovado', updated_at = now()
  WHERE id = user_id;
$$;

CREATE OR REPLACE FUNCTION public.rejeitar_usuario_secretaria(user_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.secretaria_usuarios
  SET status = 'rejeitado', updated_at = now()
  WHERE id = user_id;
$$;

CREATE OR REPLACE FUNCTION public.v2_alternar_admin_usuario(user_id UUID, tornar_admin BOOLEAN)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.secretaria_usuarios
  SET is_admin = tornar_admin, updated_at = now()
  WHERE id = user_id;
$$;

CREATE OR REPLACE FUNCTION public.v2_excluir_usuario_secretaria(user_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.secretaria_usuarios
  WHERE id = user_id;
$$;

CREATE OR REPLACE FUNCTION public.v2_resetar_senha_usuario(user_id UUID, nova_senha_hash TEXT)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.secretaria_usuarios
  SET senha_hash = nova_senha_hash, updated_at = now()
  WHERE id = user_id;
$$;

-- 3. RPC POST-only para Google Calendar Pull-Verify (atualiza google_event_id)
CREATE OR REPLACE FUNCTION public.v2_mark_booking_synced(
    p_booking_id TEXT,
    p_google_event_id TEXT,
    p_calendar_key TEXT
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.v2_bookings
  SET google_event_id = p_google_event_id,
      google_calendar_key = p_calendar_key,
      updated_at = now()
  WHERE id = p_booking_id;
$$;

-- 4. RPC POST-only para definir semestre ativo de forma atomica
CREATE OR REPLACE FUNCTION public.v2_set_active_semester(p_semester_id TEXT)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.v2_semesters SET is_active = (id = p_semester_id), updated_at = now();
$$;

GRANT EXECUTE ON FUNCTION public.aprovar_usuario_secretaria(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rejeitar_usuario_secretaria(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_alternar_admin_usuario(UUID, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_excluir_usuario_secretaria(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_resetar_senha_usuario(UUID, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_mark_booking_synced(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v2_set_active_semester(TEXT) TO anon, authenticated;
