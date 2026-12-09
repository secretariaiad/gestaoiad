# Configuração dos 4 Calendários Google Agenda — Secretaria Virtual IAD v2.0

A v2.0 separa a agenda institucional em **4 calendários temáticos no Google Agenda**, permitindo que docentes, discentes e equipe da Secretaria assinem apenas o que precisarem e evitando poluição visual:

1. **IAD — Grade de Aulas** (`CALENDAR_ID_AULAS`) — Disciplinas recorrentes do semestre ativo.
2. **IAD — Reservas Pontuais de Salas** (`CALENDAR_ID_RESERVAS`) — Reservas de salas comuns, reposições, bancas e estudos.
3. **IAD — Espaços Especiais** (`CALENDAR_ID_ESPECIAIS`) — Galeria Guaçuí (`F01`), Estúdio (`F02`), Est. Áudio (`F04`), Auditório (`F05`), Ilha (`F06`), Sala de Reunião (`J03`), Sala de Cinema (`K02`), Infocentro (`K08`).
4. **IAD — Reuniões de Órgãos e Eventos Institucionais** (`CALENDAR_ID_REUNIOES`) — Conselhos, Departamentos, Colegiados, NDEs e eventos da Unidade.

---

## Passo 1 — Criar os 4 Calendários no Google Agenda

1. Acesse [calendar.google.com](https://calendar.google.com) com a conta institucional da Secretaria do IAD.
2. No menu lateral esquerdo, clique em **Outras agendas (`+`) → Criar nova agenda** e crie as 4 agendas com os nomes sugeridos acima.
3. Em cada uma delas, abra **Configurações e compartilhamento → Integrar agenda** e copie o **ID da agenda** (formato `xxxxx@group.calendar.google.com`).
4. Se desejar exibição pública (somente leitura) para professores e alunos, marque **"Disponibilizar ao público"** em Permissões de acesso.

---

## Passo 2 — Criar o Projeto Google Apps Script

1. Acesse [script.google.com](https://script.google.com) com a mesma conta Google e clique em **Novo projeto**.
2. Renomeie o projeto para `IAD_Secretaria_v2_AgendaSync`.
3. Apague o conteúdo padrão de `Código.gs` e cole integralmente o conteúdo de `apps-script/google_calendar_sync.gs`.
4. Salve (`Ctrl+S`).

---

## Passo 3 — Configurar Propriedades do Script (Sem Chaves no Código!)

1. No menu lateral do Apps Script, clique em **Configurações do projeto** (ícone de engrenagem) → role até **Propriedades de script** → **Adicionar propriedade de script**.
2. Cadastre as 6 propriedades abaixo:
   - `SUPABASE_URL`: `https://ctjntgierhsjxuwkiyzz.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY`: *(chave `service_role` do projeto Supabase — encontrada em Project Settings → API)*
   - `CALENDAR_ID_AULAS`: *(ID do calendário 1)*
   - `CALENDAR_ID_RESERVAS`: *(ID do calendário 2)*
   - `CALENDAR_ID_ESPECIAIS`: *(ID do calendário 3)*
   - `CALENDAR_ID_REUNIOES`: *(ID do calendário 4)*

---

## Passo 4 — Implantar como Web App (Padrão Pull-Verify)

1. No Apps Script, clique em **Implantar → Nova implantação**.
2. Tipo: **App da Web**.
3. Descrição: `Webhook Pull-Verify IAD v2.0`.
4. Executar como: **Eu (conta da Secretaria)**.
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

1. Faça login como Administrador da Secretaria na Secretaria Virtual v2.0.
2. Acesse **Sistema → Configurações → Integração Google Agenda**.
3. Cole a **URL do app da Web**, marque a opção **Ativar sincronização automática** e salve.
4. Use o botão **Sincronizar Grade do Semestre** quando atualizar a grade de aulas (`v2_classes`).
