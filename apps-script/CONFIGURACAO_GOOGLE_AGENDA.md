# Configuração da Agenda Única Google — Secretaria Virtual IAD v2.0

A Secretaria Virtual v2.0 utiliza **1 única Google Agenda institucional** (`secretaria.iad@ufjf.br`), unificando **aulas (recorrentes)**, **eventos/reservas** e **reuniões** sem dividir em múltiplas agendas.

Como `secretaria.iad@ufjf.br` é uma conta institucional delegada aos técnicos administrativos da Secretaria (via e-mails institucionais individuais), qualquer técnico com permissão de edição nessa agenda pode acompanhar ou gerenciar os eventos diretamente pelo Google Agenda.

---

## Passo 1 — Conferir a Agenda no Google Agenda

1. Acesse [calendar.google.com](https://calendar.google.com) com a conta `secretaria.iad@ufjf.br` (ou uma conta institucional com acesso delegado à agenda `secretaria.iad@ufjf.br`).
2. Abra **Configurações e compartilhamento → Integrar agenda** da agenda `secretaria.iad@ufjf.br` e anote o **ID da agenda** (normalmente `secretaria.iad@ufjf.br`).
3. Caso queira exibição pública (somente leitura), marque **"Disponibilizar ao público"** em Permissões de acesso.

---

## Passo 2 — Criar o Projeto Google Apps Script

1. Acesse [script.google.com](https://script.google.com) com a conta que possui acesso de edição na agenda `secretaria.iad@ufjf.br` e clique em **Novo projeto**.
2. Renomeie o projeto para `IAD_Secretaria_v2_AgendaSync`.
3. Apague o conteúdo padrão de `Código.gs` e cole integralmente o conteúdo de `apps-script/google_calendar_sync.gs`.
4. Salve (`Ctrl+S`).

---

## Passo 3 — Configurar Propriedades do Script (Sem Chaves no Código!)

1. No menu lateral do Apps Script, clique em **Configurações do projeto** (ícone de engrenagem) → role até **Propriedades de script** → **Adicionar propriedade de script**.
2. Cadastre as 3 propriedades abaixo:
   - `SUPABASE_URL`: `https://ctjntgierhsjxuwkiyzz.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY`: *(chave `service_role` do projeto Supabase — encontrada em Project Settings → API)*
   - `CALENDAR_ID`: `secretaria.iad@ufjf.br` *(ou o ID da agenda delegada; se omitido, usa `secretaria.iad@ufjf.br` / agenda padrão)*

---

## Passo 4 — Implantar como Web App (Padrão Pull-Verify)

1. No Apps Script, clique em **Implantar → Nova implantação**.
2. Tipo: **App da Web**.
3. Descrição: `Webhook Pull-Verify IAD v2.0 (Agenda Única)`.
4. Executar como: **Eu (conta autorizada na agenda secretaria.iad@ufjf.br)**.
5. Quem pode acessar: **Qualquer pessoa** *(seguro porque o endpoint recebe apenas `{ action, id }` e valida todos os dados diretamente no Supabase via Service Role)*.
6. Clique em **Implantar**, autorize as permissões do Google Agenda e copie a **URL do app da Web**.

---

## Passo 5 — Ativar Gatilho Automático de 5 Minutos

1. No menu lateral do Apps Script, clique em **Acionadores** (ícone de despertador).
2. Clique em **Adicionar acionador**:
   - Função a ser executada: `syncPendingFromSupabase`
   - Origem do evento: **Baseado no tempo**
   - Tipo de gatilho baseado em tempo: **Contador de minutos**
   - Intervalo de minutos: **A cada 5 minutos**
3. Salve.

---

## Passo 6 — Vincular na Secretaria Virtual v2.0

1. Faça login como Técnico da Secretaria na Secretaria Virtual v2.0.
2. Acesse **Secretaria → Configurações & Semestres → Integrações**.
3. Cole a **URL do app da Web**, marque a opção **Ativar sincronização automática** e salve.
4. Na tela **Agendamentos** ou **Horários**, clique em **Sincronizar Google Agenda** sempre que desejar reconciliar ou atualizar a grade de aulas do semestre.
