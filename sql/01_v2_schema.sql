-- ============================================================================
-- SECRETARIA VIRTUAL IAD v2.0 - SCHEMA ISOLADO (TABELAS v2_*)
-- ============================================================================
-- Execute no SQL Editor do Supabase (projeto ctjntgierhsjxuwkiyzz).
-- Nenhuma tabela v1 (loans, schedules, requisitions, classes, etc.) e alterada.
-- Autenticacao continua compartilhada via public.secretaria_usuarios.
-- ============================================================================

-- 1. Configuracoes institucionais (substitui dados hardcoded em termos/atas)
CREATE TABLE IF NOT EXISTS public.v2_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.v2_settings (key, value, description)
VALUES
    ('institutional', '{
        "unit_name": "Instituto de Artes e Design",
        "unit_acronym": "IAD",
        "university": "Universidade Federal de Juiz de Fora",
        "city": "Juiz de Fora",
        "direction_name": "Direção do IAD (Configurar)",
        "direction_role": "Diretor(a) do Instituto de Artes e Design",
        "direction_siape": "0000000",
        "secretariat_email": "secretaria.iad@ufjf.br",
        "secretariat_phone": "(32) 2102-3353"
    }'::jsonb, 'Dados institucionais usados em termos de empréstimo e atas'),
    ('integrations', '{
        "google_calendar_webhook_url": "",
        "google_calendar_enabled": false,
        "gemini_enabled": false
    }'::jsonb, 'Configurações de integrações externas (Apps Script / Gemini)')
ON CONFLICT (key) DO NOTHING;

-- 2. Orgaos do IAD (hierarquia oficial completa)
CREATE TABLE IF NOT EXISTS public.v2_organs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_name TEXT,
    organ_type TEXT NOT NULL, -- 'Direção', 'Conselho', 'Secretaria', 'Departamento', 'Colegiado', 'NDE', 'Outro'
    parent_id TEXT REFERENCES public.v2_organs(id) ON DELETE SET NULL,
    department TEXT NOT NULL,
    course TEXT,
    head_role TEXT,
    email TEXT,
    sei_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 100,
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.v2_organs (id, name, short_name, organ_type, parent_id, department, course, head_role, email, sei_url, sort_order)
VALUES
    ('conselho-unidade', 'Conselho de Unidade do IAD', 'Conselho de Unidade', 'Conselho', NULL, 'Direção do IAD', NULL, 'Presidente do Conselho / Diretor(a)', 'secretaria.iad@ufjf.br', 'https://sei.ufjf.br/sei/controlador.php?acao=procedimento_trabalhar&id_procedimento=3126436', 10),
    ('direcao-iad', 'Direção do Instituto de Artes e Design', 'Direção IAD', 'Direção', 'conselho-unidade', 'Direção do IAD', NULL, 'Diretor(a)', 'direcao.iad@ufjf.br', '', 20),
    ('sec-graduacao', 'Secretaria da Graduação do IAD', 'Sec. Graduação', 'Secretaria', 'direcao-iad', 'Secretaria da Graduação', NULL, 'Secretário(a)', 'secretaria.iad@ufjf.br', '', 30),
    ('sec-pos', 'Secretaria da Pós-Graduação do IAD (PPG)', 'Sec. Pós-Graduação', 'Secretaria', 'direcao-iad', 'Secretaria da Pós-Graduação', NULL, 'Secretário(a) de Pós-Graduação', 'ppg.artes@ufjf.br', '', 40),

    ('dept-musica', 'Departamento de Música (DMU)', 'DMU', 'Departamento', 'direcao-iad', 'Departamento de Música', NULL, 'Chefe de Departamento', 'depto.musica@ufjf.br', '', 50),
    ('col-musica-lic', 'Colegiado da Licenciatura em Música', 'Col. Lic. Música', 'Colegiado', 'dept-musica', 'Departamento de Música', 'Licenciatura em Música', 'Coordenador(a) de Curso', 'coord.licmusica@ufjf.br', 'https://sei.ufjf.br/sei/controlador.php?acao=procedimento_trabalhar&id_procedimento=3141351', 51),
    ('nde-musica-lic', 'NDE da Licenciatura em Música', 'NDE Lic. Música', 'NDE', 'col-musica-lic', 'Departamento de Música', 'Licenciatura em Música', 'Presidente do NDE / Coordenador(a)', 'coord.licmusica@ufjf.br', '', 52),
    ('col-musica-bach', 'Colegiado do Bacharelado em Música', 'Col. Bach. Música', 'Colegiado', 'dept-musica', 'Departamento de Música', 'Bacharelado em Música', 'Coordenador(a) de Curso', 'coord.bachmusica@ufjf.br', '', 53),
    ('nde-musica-bach', 'NDE do Bacharelado em Música', 'NDE Bach. Música', 'NDE', 'col-musica-bach', 'Departamento de Música', 'Bacharelado em Música', 'Presidente do NDE / Coordenador(a)', 'coord.bachmusica@ufjf.br', '', 54),

    ('dept-artes-design', 'Departamento de Artes e Design (DAD)', 'DAD', 'Departamento', 'direcao-iad', 'Departamento de Artes e Design', NULL, 'Chefe de Departamento', 'depto.artesdesign@ufjf.br', '', 60),
    ('col-moda', 'Colegiado da Graduação em Moda', 'Col. Moda', 'Colegiado', 'dept-artes-design', 'Departamento de Artes e Design', 'Graduação em Moda', 'Coordenador(a) de Curso', 'coord.moda@ufjf.br', '', 61),
    ('nde-moda', 'NDE da Graduação em Moda', 'NDE Moda', 'NDE', 'col-moda', 'Departamento de Artes e Design', 'Graduação em Moda', 'Presidente do NDE / Coordenador(a)', 'coord.moda@ufjf.br', '', 62),
    ('col-cinema', 'Colegiado de Cinema e Audiovisual', 'Col. Cinema', 'Colegiado', 'dept-artes-design', 'Departamento de Artes e Design', 'Cinema e Audiovisual', 'Coordenador(a) de Curso', 'coord.cinema@ufjf.br', '', 63),
    ('nde-cinema', 'NDE de Cinema e Audiovisual', 'NDE Cinema', 'NDE', 'col-cinema', 'Departamento de Artes e Design', 'Cinema e Audiovisual', 'Presidente do NDE / Coordenador(a)', 'coord.cinema@ufjf.br', '', 64),
    ('col-design', 'Colegiado da Graduação em Design', 'Col. Design', 'Colegiado', 'dept-artes-design', 'Departamento de Artes e Design', 'Graduação em Design', 'Coordenador(a) de Curso', 'coord.design@ufjf.br', '', 65),
    ('nde-design', 'NDE da Graduação em Design', 'NDE Design', 'NDE', 'col-design', 'Departamento de Artes e Design', 'Graduação em Design', 'Presidente do NDE / Coordenador(a)', 'coord.design@ufjf.br', '', 66),

    ('dept-artes-visuais', 'Departamento de Artes Visuais (DAV)', 'DAV', 'Departamento', 'direcao-iad', 'Departamento de Artes Visuais', NULL, 'Chefe de Departamento', 'depto.artesvisuais@ufjf.br', '', 70),
    ('col-av-lic', 'Colegiado da Licenciatura em Artes Visuais', 'Col. Lic. Artes Visuais', 'Colegiado', 'dept-artes-visuais', 'Departamento de Artes Visuais', 'Licenciatura em Artes Visuais', 'Coordenador(a) de Curso', 'coord.licartesvisuais@ufjf.br', '', 71),
    ('nde-av-lic', 'NDE da Licenciatura em Artes Visuais', 'NDE Lic. Artes Visuais', 'NDE', 'col-av-lic', 'Departamento de Artes Visuais', 'Licenciatura em Artes Visuais', 'Presidente do NDE / Coordenador(a)', 'coord.licartesvisuais@ufjf.br', '', 72),
    ('col-av-bach', 'Colegiado do Bacharelado em Artes Visuais', 'Col. Bach. Artes Visuais', 'Colegiado', 'dept-artes-visuais', 'Departamento de Artes Visuais', 'Bacharelado em Artes Visuais', 'Coordenador(a) de Curso', 'coord.bachartesvisuais@ufjf.br', '', 73),
    ('nde-av-bach', 'NDE do Bacharelado em Artes Visuais', 'NDE Bach. Artes Visuais', 'NDE', 'col-av-bach', 'Departamento de Artes Visuais', 'Bacharelado em Artes Visuais', 'Presidente do NDE / Coordenador(a)', 'coord.bachartesvisuais@ufjf.br', '', 74)
ON CONFLICT (id) DO NOTHING;

-- 3. Salas e espacos (101+ espacos do IAD)
CREATE TABLE IF NOT EXISTS public.v2_rooms (
    code TEXT PRIMARY KEY,
    old_name TEXT,
    block TEXT NOT NULL DEFAULT 'Geral',
    location TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Sala de Aula',
    department TEXT DEFAULT 'IAD',
    capacity INTEGER DEFAULT 0,
    resources JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_special_space BOOLEAN NOT NULL DEFAULT false,
    reservavel BOOLEAN NOT NULL DEFAULT true,
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.v2_rooms (code, old_name, block, location, category, department, capacity, resources, is_special_space, reservavel, active)
VALUES
    ('A01', '102', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('A02', '104', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('A03', '106', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('A04', '108', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('A05', '110', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('A06', '112', 'Bloco A', '1º Andar - Bloco A', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('B01', 'D.A', 'Bloco B', '1º Andar - Bloco B (Diretório Acadêmico)', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('B02', 'Funcionários', 'Bloco B', 'Copinha que eles almoçam.', 'Apoio / Copa', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('B03', 'DML 1º Andar', 'Bloco B', 'Depósito de Material de Limpeza - 1º Andar', 'DML / Serviço', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('B04', 'Copa Funcionários', 'Bloco B', 'Cozinha do pessoal da limpeza', 'Apoio / Copa', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('C01', '101', 'Bloco C', '1º Andar - Bloco C', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('C02', 'Sala de Estudos', 'Bloco C', 'Sala de estudos da música', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('C03', 'Acesso Restrito', 'Bloco C', 'Salinha embaixo da escada', 'Acesso Restrito / Manutenção', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('C04', 'NUVEN Design LAB', 'Bloco C', '1º Andar - Bloco C', 'Laboratório / Ateliê', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('C05', '107', 'Bloco C', '1º Andar - Bloco C', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('C06', '109', 'Bloco C', '1º Andar - Bloco C', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('C07', '111', 'Bloco C', '1º Andar - Bloco C', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('D01', 'Lab MODA', 'Bloco D', '1º Andar - Bloco D', 'Laboratório / Ateliê', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('D02', 'Lab Design', 'Bloco D', '1º Andar - Bloco D', 'Laboratório / Ateliê', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('D03', 'Cantina', 'Bloco D', '1º Andar - Bloco D', 'Apoio / Copa', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('E01', 'LAPHI', 'Bloco E', 'Bloco E - Música', 'Laboratório / Ateliê', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E02', 'Vigilância', 'Bloco E', 'Copinha dos vigilantes', 'Apoio / Copa', 'Departamento de Música', 0, '[]'::jsonb, false, false, true),
    ('E03', 'Manutenção', 'Bloco E', 'Em frente a Maestro', 'Acesso Restrito / Manutenção', 'Departamento de Música', 0, '[]'::jsonb, false, false, true),
    ('E04', 'Maestro', 'Bloco E', 'Bloco E - Música', 'Sala de Aula', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E05', '113', 'Bloco E', 'Bloco E - Música', 'Sala de Aula', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E06', '114', 'Bloco E', 'Musicalização Infantil', 'Sala de Aula', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E07', '116', 'Bloco E', 'Musicalização Infantil', 'Sala de Aula', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E08', '115', 'Bloco E', 'Bloco E - Música', 'Sala de Aula', 'Departamento de Música', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E09', 'DML Música', 'Bloco E', 'Quartinho entre os banheiros da Música', 'DML / Serviço', 'Departamento de Música', 0, '[]'::jsonb, false, false, true),
    ('E10', 'Música 01', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E11', 'Música 02', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E12', 'Música 03', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E13', 'Música 04', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E14', 'Música 05', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E15', 'Música 06', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E16', 'Música 07', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E17', 'Música 08', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E18', 'Música 09', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('E19', 'Música 10', 'Bloco E', 'Bloco E - Música', 'Sala de Música', 'Departamento de Música', 10, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('F01', 'Galeria Guaçuí', 'Bloco F', 'Bloco F - Espaço Cultural', 'Espaço Especial', 'IAD', 80, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('F02', 'Estúdio', 'Bloco F', 'Bloco F - Estúdio de Audiovisual', 'Espaço Especial', 'Departamento de Artes e Design', 30, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('F03', 'Sala de Apoio', 'Bloco F', 'Salinha de apoio ao estúdio/auditório', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('F04', 'Est. Áudio', 'Bloco F', 'Bloco F - Estúdio de Áudio', 'Espaço Especial', 'Departamento de Artes e Design', 30, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('F05', 'Auditório', 'Bloco F', 'Bloco F - Auditório do IAD', 'Espaço Especial', 'IAD', 120, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('F06', 'Ilha', 'Bloco F', 'Bloco F - Ilha de Edição', 'Espaço Especial', 'Departamento de Artes e Design', 30, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('F07', 'Copa Galera', 'Bloco F', 'Copinha dos Terceirizados da Galeria', 'Apoio / Copa', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('G01', 'Sala dos Professores', 'Bloco G', 'Bloco G', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G02', 'Bach. Artes', 'Bloco G', 'Bloco G - Colegiado/Coordenação', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G03', 'História das Artes', 'Bloco G', 'Bloco G', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G04', 'Design', 'Bloco G', 'Bloco G', 'Sala de Aula', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G05', 'Moda', 'Bloco G', 'Bloco G', 'Sala de Aula', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G06', 'Cinema', 'Bloco G', 'Bloco G', 'Sala de Aula', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('G07', 'Licenc. Artes', 'Bloco G', 'Bloco G', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('H01', '204', 'Bloco H', '2º Andar - Bloco H', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('H02', '206', 'Bloco H', 'Sala fundida com a 204', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('H03', '208', 'Bloco H', '2º Andar - Bloco H', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('H04', '210', 'Bloco H', '2º Andar - Bloco H', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I02', 'Coordenação', 'Bloco I', '2º Andar - Bloco I', 'Administrativo', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('I03', 'B.I', 'Bloco I', '2º Andar - Bloco I', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I04', 'Artes Visuais', 'Bloco I', '2º Andar - Bloco I', 'Sala de Aula', 'Departamento de Artes Visuais', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I05', 'Moda', 'Bloco I', '2º Andar - Bloco I', 'Sala de Aula', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I06', 'Design e Cinema', 'Bloco I', '2º Andar - Bloco I', 'Sala de Aula', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I07', 'Lab. Cinema', 'Bloco I', '2º Andar - Bloco I', 'Laboratório / Ateliê', 'Departamento de Artes e Design', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I08', 'INTEGRA', 'Bloco I', '2º Andar - Bloco I', 'Laboratório / Ateliê', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('I09', 'LAVIDOC', 'Bloco I', '2º Andar - Bloco I', 'Laboratório / Ateliê', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('J01', 'Secretaria', 'Bloco J', '2º Andar - Bloco J (Secretaria Geral IAD)', 'Administrativo', 'Secretaria da Graduação', 0, '[]'::jsonb, false, false, true),
    ('J02', 'T.I', 'Bloco J', '2º Andar - Bloco J', 'Administrativo', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('J03', 'Sala de Reunião', 'Bloco J', '2º Andar - Bloco J', 'Espaço Especial', 'IAD', 18, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('J04', '207', 'Bloco J', '2º Andar - Bloco J', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('J05', '209', 'Bloco J', '2º Andar - Bloco J', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('J06', '211', 'Bloco J', '2º Andar - Bloco J', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('K01', '212', 'Bloco K', '2º Andar - Bloco K', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('K02', 'Sala de Cinema', 'Bloco K', '2º Andar - Bloco K', 'Espaço Especial', 'Departamento de Artes e Design', 45, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('K03', 'Manutenção', 'Bloco K', 'Em frente à sala de cinema', 'Acesso Restrito / Manutenção', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('K04', 'NUVEN', 'Bloco K', '2º Andar - Bloco K', 'Laboratório / Ateliê', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('K05', 'ASPECTO', 'Bloco K', '2º Andar - Bloco K', 'Laboratório / Ateliê', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('K06', 'Secretaria PPG', 'Bloco K', '2º Andar - Bloco K', 'Administrativo', 'Secretaria da Pós-Graduação', 0, '[]'::jsonb, false, false, true),
    ('K07', 'Sala de Produção', 'Bloco K', '2º Andar - Bloco K', 'Sala de Aula', 'IAD', 30, '["Quadro","Tomadas"]'::jsonb, false, true, true),
    ('K08', 'Infocentro', 'Bloco K', '2º Andar - Bloco K', 'Espaço Especial', 'IAD', 30, '["Projetor / Multimídia","Sonorização"]'::jsonb, true, true, true),
    ('K09', 'DML 2º Andar', 'Bloco K', '2º Andar - Bloco K', 'DML / Serviço', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('K10', 'Biblioteca', 'Bloco K', '2º Andar - Bloco K', 'Administrativo', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC1', 'WC1', 'Sanitários', 'Masculino Bloco A', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC2', 'WC2', 'Sanitários', 'Feminino Bloco A', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC3', 'WC3', 'Sanitários', 'Adaptado Bloco A', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC4', 'WC4', 'Sanitários', 'Masculino Bloco C', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC5', 'WC5', 'Sanitários', 'Feminino Bloco C', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC6', 'WC6', 'Sanitários', 'Adaptado Bloco C', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC7', 'WC7', 'Sanitários', 'Feminino Música', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC8', 'WC8', 'Sanitários', 'Feminino Adaptado Música', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC9', 'WC9', 'Sanitários', 'Masculino Música', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC10', 'WC10', 'Sanitários', 'Masculino Adaptado Música', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC11', 'WC11', 'Sanitários', 'Estúdio de Cinema', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC12', 'WC12', 'Sanitários', 'Auditório', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC13', 'WC13', 'Sanitários', 'Sala dos Professores', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC14', 'WC14', 'Sanitários', 'Professoras', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC15', 'WC15', 'Sanitários', 'Professores e TAES', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC16', 'WC16', 'Sanitários', 'Secretaria', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC17', 'WC17', 'Sanitários', 'Feminino 2º andar', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC18', 'WC18', 'Sanitários', 'Feminino Adaptado 2º andar', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC19', 'WC19', 'Sanitários', 'Masculino Adaptado 2º andar', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true),
    ('WC20', 'WC20', 'Sanitários', 'Masculino 2º andar', 'Sanitário', 'IAD', 0, '[]'::jsonb, false, false, true)
ON CONFLICT (code) DO NOTHING;

-- 4. Semestres letivos configuraveis
CREATE TABLE IF NOT EXISTS public.v2_semesters (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    holidays JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.v2_semesters (id, title, start_date, end_date, holidays, is_active)
VALUES (
    'sem-2026-2',
    '2026.2',
    '2026-08-03',
    '2026-12-12',
    '["2026-09-07", "2026-10-12", "2026-11-02", "2026-11-15", "2026-11-20"]'::jsonb,
    true
) ON CONFLICT (id) DO NOTHING;

-- 5. Grade semanal de aulas
CREATE TABLE IF NOT EXISTS public.v2_classes (
    id TEXT PRIMARY KEY,
    semester_id TEXT REFERENCES public.v2_semesters(id) ON DELETE CASCADE,
    day_of_week TEXT NOT NULL, -- 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'
    period TEXT NOT NULL,      -- 'Manhã', 'Tarde', 'Noite'
    start_time TEXT NOT NULL,  -- 'HH:MM'
    end_time TEXT NOT NULL,    -- 'HH:MM'
    subject TEXT NOT NULL,
    professor TEXT DEFAULT '',
    room_code TEXT NOT NULL,
    department TEXT DEFAULT 'Departamento de Artes e Design',
    course TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_classes_day_room ON public.v2_classes (day_of_week, room_code);

-- 6. Excecoes pontuais da grade (libera sala em feriados/cancelamentos)
CREATE TABLE IF NOT EXISTS public.v2_class_exceptions (
    id TEXT PRIMARY KEY,
    class_id TEXT NOT NULL,
    room_code TEXT NOT NULL,
    exception_date DATE NOT NULL,
    reason TEXT DEFAULT 'Aula cancelada / Feriado',
    status TEXT NOT NULL DEFAULT 'liberada', -- 'liberada' | 'revertida'
    created_by TEXT DEFAULT 'Secretaria',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_class_exceptions_date ON public.v2_class_exceptions (exception_date, room_code);

-- 7. Reservas pontuais, series curtas e eventos institucionais
CREATE TABLE IF NOT EXISTS public.v2_bookings (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL,
    booking_date DATE NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    requester_name TEXT NOT NULL,
    requester_email TEXT DEFAULT '',
    requester_user_id TEXT DEFAULT '',
    organ_id TEXT DEFAULT '',
    event_category TEXT NOT NULL DEFAULT 'reserva_pontual', -- 'reserva_pontual' | 'espaco_especial' | 'reuniao_orgao' | 'evento_institucional' | 'aula_extra'
    status TEXT NOT NULL DEFAULT 'pendente', -- 'pendente' | 'confirmado' | 'rejeitado' | 'cancelado'
    recurrence_group_id TEXT DEFAULT '',
    google_event_id TEXT DEFAULT '',
    google_calendar_key TEXT DEFAULT '',
    approved_by TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_bookings_date_room ON public.v2_bookings (booking_date, room_code);
CREATE INDEX IF NOT EXISTS idx_v2_bookings_status ON public.v2_bookings (status);

-- 8. Emprestimos e Pre-solicitacoes de equipamentos
CREATE TABLE IF NOT EXISTS public.v2_loans (
    id TEXT PRIMARY KEY,
    material TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    destination TEXT NOT NULL,
    requester_name TEXT NOT NULL,
    requester_email TEXT DEFAULT '',
    requester_user_id TEXT DEFAULT '',
    resp_sec_out TEXT DEFAULT '',
    date_out TIMESTAMPTZ,
    expected_return_date DATE,
    resp_sec_in TEXT DEFAULT '',
    date_in TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'ativo', -- 'pre_solicitado' | 'ativo' | 'devolvido' | 'rejeitado' | 'cancelado'
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_loans_status ON public.v2_loans (status);

-- 9. Requisicoes PROINFRA / Manutencao (com fila de triagem para usuarios simples)
CREATE TABLE IF NOT EXISTS public.v2_requisitions (
    id TEXT PRIMARY KEY,
    number TEXT DEFAULT '',
    sector TEXT NOT NULL,
    room_code TEXT DEFAULT '',
    description TEXT NOT NULL,
    requester_name TEXT NOT NULL,
    requester_email TEXT DEFAULT '',
    requester_user_id TEXT DEFAULT '',
    responsible_sec TEXT DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'Normal',
    status TEXT NOT NULL DEFAULT 'pendente', -- 'triagem' | 'pendente' | 'em_andamento' | 'concluido' | 'cancelado' | 'rejeitado'
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_requisitions_status ON public.v2_requisitions (status);

-- 10. Almoxarifado (Estoque + Movimentacoes granulares)
CREATE TABLE IF NOT EXISTS public.v2_inventory (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'expediente',
    qty INTEGER NOT NULL DEFAULT 0,
    min_qty INTEGER NOT NULL DEFAULT 3,
    unit TEXT NOT NULL DEFAULT 'Unidade',
    location TEXT DEFAULT 'Almoxarifado IAD',
    active BOOLEAN NOT NULL DEFAULT true,
    last_modified TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.v2_inventory_logs (
    id TEXT PRIMARY KEY,
    inventory_id TEXT NOT NULL,
    item_name TEXT NOT NULL,
    movement_type TEXT NOT NULL, -- 'entrada' | 'saida' | 'ajuste' | 'inventario'
    qty_delta INTEGER NOT NULL DEFAULT 0,
    qty_after INTEGER NOT NULL DEFAULT 0,
    user_name TEXT NOT NULL,
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 11. Contratos e Terceirizados
CREATE TABLE IF NOT EXISTS public.v2_contracts (
    id TEXT PRIMARY KEY,
    company TEXT NOT NULL,
    email TEXT DEFAULT '',
    number TEXT DEFAULT '',
    validity_date DATE,
    type TEXT NOT NULL DEFAULT 'F', -- 'F' (Fiscal) | 'G' (Gestor) | 'S' (Serviço)
    responsible TEXT DEFAULT '',
    alternate TEXT DEFAULT '',
    process_sei TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 12. Estagios (com suporte a OCR)
CREATE TABLE IF NOT EXISTS public.v2_internships (
    id TEXT PRIMARY KEY,
    student_name TEXT NOT NULL,
    matricula TEXT DEFAULT '',
    course TEXT DEFAULT '',
    subject TEXT DEFAULT '',
    process_sei TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ativo', -- 'ativo' | 'concluido' | 'cancelado'
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 13. Bolsistas autorizados
CREATE TABLE IF NOT EXISTS public.v2_scholars (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    matricula TEXT DEFAULT '',
    advisor TEXT DEFAULT '',
    lab_room TEXT DEFAULT '',
    secretary_name TEXT DEFAULT 'Secretaria',
    expiration_date DATE,
    status TEXT NOT NULL DEFAULT 'ativo', -- 'ativo' | 'revogado'
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 14. Interrupcoes de servicos (Luz, Internet, Elevador, Agua)
CREATE TABLE IF NOT EXISTS public.v2_interruptions (
    id TEXT PRIMARY KEY,
    interruption_date DATE NOT NULL,
    service TEXT NOT NULL,
    time_down TEXT NOT NULL,
    time_up TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    created_by TEXT DEFAULT 'Secretaria',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 15. Servidores e Pessoas do IAD (zero CPFs/SIAPEs sensiveis obrigatorios)
CREATE TABLE IF NOT EXISTS public.v2_employees (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'DOCENTE', -- 'DOCENTE' | 'TAE' | 'TERCEIRIZADO'
    cargo TEXT DEFAULT '',
    department TEXT DEFAULT '',
    organ_id TEXT DEFAULT '',
    email TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    registration TEXT DEFAULT '', -- matricula funcional opcional/administrativa
    gender TEXT DEFAULT 'N',      -- 'M' | 'F' | 'N' (para concordancia automatica em atas)
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 16. Laboratorios e Chaves
CREATE TABLE IF NOT EXISTS public.v2_labs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    acronym TEXT DEFAULT '',
    room_code TEXT DEFAULT '',
    area TEXT DEFAULT '',
    responsible TEXT DEFAULT '',
    email TEXT DEFAULT '',
    link TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.v2_keys (
    id TEXT PRIMARY KEY,
    room_code TEXT NOT NULL,
    old_name TEXT DEFAULT '',
    responsible TEXT DEFAULT 'Secretaria',
    status TEXT NOT NULL DEFAULT 'disponivel', -- 'disponivel' | 'emprestada'
    holder_name TEXT DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 17. Reunioes Unificadas: Etapa 1 (Convocacao) -> Etapa 2 (Ata)
CREATE TABLE IF NOT EXISTS public.v2_meetings (
    id TEXT PRIMARY KEY,
    stage TEXT NOT NULL DEFAULT 'convocacao', -- 'convocacao' | 'ata'
    organ_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_unified BOOLEAN NOT NULL DEFAULT false,
    title TEXT NOT NULL DEFAULT '',
    meeting_date DATE NOT NULL,
    start_time TEXT NOT NULL DEFAULT '14:00',
    end_time TEXT DEFAULT '',
    room_code TEXT DEFAULT '',
    convoker_name TEXT DEFAULT '',
    convoker_role TEXT DEFAULT '',
    convoker_gender TEXT DEFAULT 'N',
    pautas JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ numero, titulo, sei }]
    deliberations TEXT DEFAULT '',
    attendance JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ name, category: 'DOCENTE'|'TAE', present, justified }]
    students JSONB NOT NULL DEFAULT '[]'::jsonb,
    secretary_name TEXT DEFAULT '',
    booking_id TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'rascunho', -- 'rascunho' | 'convocada' | 'lavrada' | 'arquivada'
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 18. Mural de Recados e Log de Auditoria
CREATE TABLE IF NOT EXISTS public.v2_notes (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    author TEXT NOT NULL,
    pinned BOOLEAN NOT NULL DEFAULT false,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.v2_audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    user_name TEXT NOT NULL,
    user_email TEXT DEFAULT '',
    details TEXT NOT NULL,
    entity TEXT DEFAULT '',
    entity_id TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_v2_audit_created ON public.v2_audit_logs (created_at DESC);
