# Secretaria Virtual IAD 2.0 — UFJF

Sistema de gestão administrativa, acadêmica e de agenda de espaços do **Instituto de Artes e Design (IAD)** da **Universidade Federal de Juiz de Fora (UFJF)**.

Construído em arquitetura **zero-build** (HTML5 + CSS3 + ES Modules nativos) pronta para publicação no **GitHub Pages**, com banco isolado no Supabase (`v2_*`), compatibilidade total com o proxy institucional da UFJF (apenas requisições `GET` e `POST`), integração de autenticação compartilhada com `secretaria_usuarios` (compatível com o módulo Requisições DFD) e sincronização de 4 calendários no Google Agenda via Apps Script (padrão *Pull-Verify*).

---

## Principais Funcionalidades

1. **Portal Público & Usuário Simples**
   - Consulta aberta da Agenda de Salas (Timeline Visual Dia/Semana + Grade Semanal + Busca de Salas Vagas) e Catálogo Telefônico.
   - Usuários autenticados (Docentes, Coordenações, Técnicos de Laboratório, Discentes, Bolsistas, Estagiários):
     - Solicitar reservas de salas (pontuais ou séries curtas) com detecção de conflitos em tempo real.
     - Solicitar manutenção / chamados PROINFRA (encaminhados para triagem da Secretaria).
     - Pré-solicitar empréstimos de equipamentos (retirada confirmada presencialmente na Secretaria).
     - Acompanhar e cancelar próprios pedidos em **Minhas Solicitações**.

2. **Painel Administrativo da Secretaria**
   - **Dashboard Executivo** e **Fila de Moderação Unificada** (reservas, requisições, pré-empréstimos e cadastros).
   - **Agenda Multi-Salas (101 espaços mapeados)**: Timeline visual, controle de semestres (`v2_semesters`), exceções de aula/feriados (`v2_class_exceptions`), importador CSV/Excel de grade, exportador `.ics` e sincronização para 4 calendários Google Agenda.
   - **Empréstimos & Termo Imprimível** (lendo dados institucionais de `v2_settings`, zero dados pessoais no código).
   - **PROINFRA (30 setores)** com filtros e exportação Excel.
   - **Almoxarifado** com histórico granular de entradas/saídas/inventário.
   - **Contratos & Terceirizados** com alerta de vencimento ≤ 120 dias e composição de e-mail de renovação.
   - **Reuniões (Convocações → Atas)** com suporte a Reuniões Unificadas de múltiplos órgãos do IAD, processos SEI, lista de presença por categoria (Docentes / TAEs / Discentes), atalhos de deliberação, exportação `.docx` e cópia de HTML limpo para o SEI.
   - **Estágios (com OCR Tesseract.js)**, **Bolsistas Autorizados**, **Interrupções de Serviços**, **Órgãos/Servidores/E-mails em Lote** e **Assistente IA Gemini (opcional)**.

3. **Modo Pré-Visualização Gracioso**
   - Enquanto o script `sql/01_v2_schema.sql` não for executado no Supabase, o sistema opera normalmente utilizando os seeds oficiais do IAD e persistência local (`localStorage`), exibindo um aviso discreto no topo, mantendo o login conectado à tabela `secretaria_usuarios`.

---

## Estrutura do Projeto

- `index.html` — Shell principal e modais.
- `css/` — Sistema de design IAD (`#FAAE2F`, `#CB5136`, `#EDCA93`, `#3B3A3B`), tema claro editorial + modo escuro.
- `js/data/` — Seeds oficiais do IAD (101 salas, estrutura completa de órgãos, 30 setores PROINFRA, catálogo telefônico).
- `js/services/` — Cliente Supabase `POST`-only, autenticação, sincronização Google Agenda + `.ics`, exportador `.docx`/SEI HTML, utilitários.
- `js/modules/` — Módulos funcionais independentes (Dashboard, Agenda, Portal do Usuário, Moderação, Reuniões, Empréstimos, PROINFRA, Almoxarifado, Contratos, Estágios, Bolsistas, Interrupções, Órgãos/Pessoas, Configurações, Assistente IA).
- `sql/` — `01_v2_schema.sql` e `02_v2_auth_and_rls.sql`.
- `apps-script/` — `google_calendar_sync.gs` e guia `CONFIGURACAO_GOOGLE_AGENDA.md`.
- `scripts/` — Scripts de publicação no GitHub Pages (`deploy-github.bat` e `deploy-github.ps1`).

---

## Implantação Rápida

1. **Banco de Dados (Supabase)**:
   - No SQL Editor do projeto Supabase, execute `sql/01_v2_schema.sql` e depois `sql/02_v2_auth_and_rls.sql`.
2. **Google Agenda (Opcional)**:
   - Siga as instruções em `apps-script/CONFIGURACAO_GOOGLE_AGENDA.md`.
3. **Publicação no GitHub Pages**:
   - Execute `scripts/deploy-github.bat` (ou `scripts/deploy-github.ps1`) e ative o GitHub Pages na branch `main` (pasta `/`).
4. **Verificação Local de Sintaxe & Testes**:
   - `node tests/run-tests.mjs`
