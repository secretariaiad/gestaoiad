/**
 * Motor de Inteligência da Secretaria Virtual IAD v2.0
 * Camada 1: Motor Analítico Local Instantâneo (funciona 100% offline/sem chave, zero falhas).
 * Camada 2: Integração Gemini com descoberta automática de modelos (/v1beta/models),
 *           contexto resumido enxuto, suporte multimodal (imagens) e fallback gracioso.
 */

import {
    computeAvailableRoomsForWindow,
    computeFreeSlotsForDate,
    getEffectiveClassesForDate
} from './calendar-sync.js';
import { addDaysISO, formatDateBR, getDayOfWeekPT, getLocalISODate, normalizeStr, toMinutes } from '../utils/dom.js';

const PREFERRED_MODEL_ORDER = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-2.0-flash-lite',
    'gemini-1.5-flash',
    'gemini-2.5-pro',
    'gemini-1.5-pro'
];

const modelCache = new Map(); // apiKey -> { models: string[], ts: number }

function parseNotePreview(raw) {
    if (!raw) return '';
    if (String(raw).startsWith('__IAD_NOTE_V2__:')) {
        try {
            const obj = JSON.parse(String(raw).slice('__IAD_NOTE_V2__:'.length));
            if (obj.kind === 'postit') return `[Post-it] ${obj.text || ''}`;
            if (obj.kind === 'handwriting') return `[Desenho à mão] ${obj.caption || 'Recado manuscrito'}`;
            if (obj.kind === 'voice') return `[Recado de voz ${obj.durationSec || 0}s] ${obj.caption || ''}`;
        } catch (_) {}
    }
    return String(raw);
}

// ----------------------------------------------------------------------------
// CAMADA 1: MOTOR ANALÍTICO LOCAL INSTANTÂNEO
// ----------------------------------------------------------------------------

function extractQueryDate(normText, now = new Date()) {
    const today = getLocalISODate(now);
    if (/\bamanha\b/.test(normText)) return addDaysISO(today, 1);
    if (/\bdepois de amanha\b/.test(normText)) return addDaysISO(today, 2);

    const brDateMatch = normText.match(/\b(\d{2})\/(\d{2})(?:\/(\d{4}))?\b/);
    if (brDateMatch) {
        const dd = brDateMatch[1];
        const mm = brDateMatch[2];
        const yyyy = brDateMatch[3] || String(now.getFullYear());
        return `${yyyy}-${mm}-${dd}`;
    }

    const weekdayMap = {
        segunda: 1,
        terca: 2,
        quarta: 3,
        quinta: 4,
        sexta: 5,
        sabado: 6
    };
    for (const [word, targetDay] of Object.entries(weekdayMap)) {
        if (new RegExp(`\\b${word}\\b`).test(normText)) {
            const cur = new Date(`${today}T12:00:00`);
            for (let i = 0; i < 7; i++) {
                const candidate = addDaysISO(today, i);
                const d = new Date(`${candidate}T12:00:00`);
                if (d.getDay() === targetDay) return candidate;
            }
            return getLocalISODate(cur);
        }
    }

    return today;
}

function extractQueryTimeWindow(normText, now = new Date()) {
    // Faixa explícita: "14h as 16h" ou "14:00 - 18:00"
    const rangeMatch = normText.match(/(\d{1,2})(?::(\d{2})|h(\d{2})?)\s*(?:as|a|ate|-)\s*(\d{1,2})(?::(\d{2})|h(\d{2})?)/);
    if (rangeMatch) {
        const sH = String(Math.min(23, Number(rangeMatch[1]))).padStart(2, '0');
        const sM = String(Number(rangeMatch[2] || rangeMatch[3] || 0)).padStart(2, '0');
        const eH = String(Math.min(23, Number(rangeMatch[4]))).padStart(2, '0');
        const eM = String(Number(rangeMatch[5] || rangeMatch[6] || 0)).padStart(2, '0');
        return { start: `${sH}:${sM}`, end: `${eH}:${eM}`, label: `${sH}:${sM}–${eH}:${eM}` };
    }

    if (/\bmanha\b/.test(normText)) return { start: '08:00', end: '12:00', label: 'Turno Manhã (08:00–12:00)' };
    if (/\btarde\b/.test(normText)) return { start: '14:00', end: '18:00', label: 'Turno Tarde (14:00–18:00)' };
    if (/\bnoite\b/.test(normText)) return { start: '18:00', end: '22:00', label: 'Turno Noite (18:00–22:00)' };

    const singleMatch = normText.match(/\b(\d{1,2})(?::(\d{2})|h(\d{2})?)\b/);
    if (singleMatch) {
        const h = Math.min(21, Math.max(8, Number(singleMatch[1])));
        const m = Number(singleMatch[2] || singleMatch[3] || 0);
        const start = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        const endH = Math.min(22, h + 2);
        const end = `${String(endH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        return { start, end, label: `${start}–${end}` };
    }

    const hh = now.getHours();
    const mm = now.getMinutes();
    if (hh >= 8 && hh < 22) {
        const start = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        const end = hh >= 21 ? '22:00' : `${String(hh + 1).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        return { start, end, label: `Agora (${start}–${end})` };
    }

    return { start: '08:00', end: '22:00', label: 'Horário de funcionamento (08:00–22:00)' };
}

export function answerLocally(question, state = {}, now = new Date()) {
    const q = String(question || '').trim();
    const norm = normalizeStr(q);
    const today = getLocalISODate(now);

    if (!norm) {
        return {
            source: 'local',
            intent: 'empty',
            text: 'Digite uma pergunta sobre salas vagas, aulas, empréstimos, almoxarifado, contratos, requisições PROINFRA ou contatos do IAD.'
        };
    }

    // Detecta menção direta a código de sala (ex: A01, F05, J03)
    const roomCodes = new Set((state.rooms || []).map(r => r.code.toUpperCase()));
    const roomMatch = q.toUpperCase().match(/\b([A-K]\d{2}|WC\d{1,2})\b/);
    const mentionedRoom = roomMatch && roomCodes.has(roomMatch[1]) ? roomMatch[1] : '';

    // 1. SALAS VAGAS / DISPONIBILIDADE
    if (/(vaga|vago|vagas|livre|livres|disponivel|disponiveis|desocupad)/.test(norm) || (mentionedRoom && /(sala|espaco|horario|agenda|ocupad)/.test(norm))) {
        const targetDate = extractQueryDate(norm, now);
        const win = extractQueryTimeWindow(norm, now);
        const dow = getDayOfWeekPT(targetDate);

        if (mentionedRoom) {
            const slots = computeFreeSlotsForDate(targetDate, state, mentionedRoom);
            const info = slots[0];
            if (!info) {
                return { source: 'local', intent: 'rooms', text: `Não encontrei a sala **${mentionedRoom}** como espaço reservável.` };
            }
            const freeText = info.free.length
                ? info.free.map(f => `• ${f.start} às ${f.end}`).join('\n')
                : '• Sem janelas livres entre 08:00 e 22:00.';
            const occText = info.occupied.length
                ? info.occupied.map(o => `• ${o.start}–${o.end}: ${o.label}`).join('\n')
                : '• Nenhuma aula ou evento registrado nesta data.';
            return {
                source: 'local',
                intent: 'rooms',
                text: `**Sala ${info.room.code} (${info.room.old_name || info.room.category})** — ${dow}, ${formatDateBR(targetDate)}\n\n**Janelas livres:**\n${freeText}\n\n**Ocupações:**\n${occText}`
            };
        }

        const { freeRooms, occupiedRooms } = computeAvailableRoomsForWindow({
            date: targetDate,
            startTime: win.start,
            endTime: win.end
        }, state);

        const topList = freeRooms.slice(0, 18).map(item =>
            `• **${item.room.code}** (${item.room.old_name || item.room.category}) — livre até ${item.freeUntil}`
        ).join('\n');
        const extra = freeRooms.length > 18 ? `\n_...e mais ${freeRooms.length - 18} sala(s) livre(s). Use "Encontrar Sala Vaga" para ver todas._` : '';

        return {
            source: 'local',
            intent: 'rooms',
            text: `**Salas vagas em ${dow}, ${formatDateBR(targetDate)} — ${win.label}:**\nTotal: **${freeRooms.length}** sala(s) livre(s) e ${occupiedRooms.length} ocupada(s).\n\n${topList || 'Nenhuma sala livre nesta janela.'}${extra}`
        };
    }

    // 2. AULAS / GRADE HORÁRIA
    if (/\b(aula|aulas|grade|disciplina|turma|professor|prof|docente|leciona)\b/.test(norm)) {
        const targetDate = extractQueryDate(norm, now);
        const dow = getDayOfWeekPT(targetDate);
        const effective = getEffectiveClassesForDate(targetDate, state);
        const allClasses = (state.classes || []).filter(c => c.active !== false);

        const asksWholeWeek = /\b(semana|semanal|completa|todas|todos)\b/.test(norm);
        const classStop = new Set([
            'aula', 'aulas', 'hoje', 'amanha', 'grade', 'quais', 'qual', 'tem', 'sao',
            'professor', 'prof', 'docente', 'sala', 'para', 'semana', 'semanal',
            'completa', 'todas', 'todos', 'manha', 'tarde', 'noite',
            'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'
        ]);
        const tokens = norm
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(t => t.length >= 3 && !classStop.has(t));
        let filtered = asksWholeWeek ? allClasses : effective;
        let scopeLabel = asksWholeWeek ? 'toda a grade semanal' : `${dow}, ${formatDateBR(targetDate)}`;

        if (/\bmanha\b/.test(norm)) {
            filtered = filtered.filter(c => c.period === 'Manhã' || (toMinutes(c.start_time) < 12 * 60));
        } else if (/\btarde\b/.test(norm)) {
            filtered = filtered.filter(c => c.period === 'Tarde' || (toMinutes(c.start_time) >= 12 * 60 && toMinutes(c.start_time) < 18 * 60));
        } else if (/\bnoite\b/.test(norm)) {
            filtered = filtered.filter(c => c.period === 'Noite' || toMinutes(c.start_time) >= 18 * 60);
        }

        if (tokens.length > 0) {
            const matchedInScope = filtered.filter(c => tokens.some(t => normalizeStr(`${c.subject} ${c.professor} ${c.room_code} ${c.department}`).includes(t)));
            if (matchedInScope.length > 0) {
                filtered = matchedInScope;
            } else {
                const matchedAll = allClasses.filter(c => tokens.some(t => normalizeStr(`${c.subject} ${c.professor} ${c.room_code} ${c.department}`).includes(t)));
                if (matchedAll.length > 0) {
                    filtered = matchedAll;
                    scopeLabel = 'toda a grade semanal';
                } else {
                    filtered = [];
                }
            }
        }

        if (filtered.length === 0) {
            return {
                source: 'local',
                intent: 'classes',
                text: `Nenhuma aula encontrada para **${scopeLabel}**${tokens.length ? ` (filtro: ${tokens.join(' ')})` : ''}.`
            };
        }

        const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const lines = filtered
            .slice()
            .sort((a, b) => `${a.day_of_week} ${a.start_time}`.localeCompare(`${b.day_of_week} ${b.start_time}`))
            .slice(0, 15)
            .map(c => {
                const liveTag = targetDate === today && c.day_of_week === dow && c.start_time <= nowHHMM && c.end_time > nowHHMM ? ' *(Em andamento)*' : '';
                return `• **${c.day_of_week} ${c.start_time}–${c.end_time}** | Sala **${c.room_code}** — ${c.subject} (${c.professor || 'Docente N/I'})${liveTag}`;
            });

        return {
            source: 'local',
            intent: 'classes',
            text: `**Aulas (${scopeLabel}) — ${filtered.length} encontrada(s):**\n${lines.join('\n')}`
        };
    }

    // 3. EMPRÉSTIMOS
    if (/(emprestimo|emprestimos|emprestado|equipamento|devolucao|devolver|retirada)/.test(norm)) {
        const active = (state.loans || []).filter(l => l.status === 'ativo');
        const pre = (state.loans || []).filter(l => l.status === 'pre_solicitado');
        const lines = active.slice(0, 12).map(l =>
            `• **${l.material}** (x${l.qty}) — ${l.requester_name} (${l.destination})${l.expected_return_date ? ` • Prev.: ${formatDateBR(l.expected_return_date)}` : ''}`
        );
        return {
            source: 'local',
            intent: 'loans',
            text: `**Empréstimos de Equipamentos:**\n• Em aberto: **${active.length}**\n• Pré-solicitações aguardando retirada: **${pre.length}**\n\n${lines.length ? lines.join('\n') : 'Nenhum equipamento emprestado no momento.'}`
        };
    }

    // 4. CONTRATOS
    if (/(contrato|contratos|terceirizad|vigencia|vencendo|vencer|renovacao)/.test(norm)) {
        const contracts = (state.contracts || []).filter(c => c.active !== false);
        const expiring = contracts.map(c => {
            if (!c.validity_date) return { ...c, diffDays: null };
            const diffDays = Math.ceil((new Date(`${c.validity_date}T12:00:00`) - now) / (1000 * 60 * 60 * 24));
            return { ...c, diffDays };
        }).filter(c => c.diffDays !== null && c.diffDays <= 120 && c.diffDays >= 0);

        const lines = (expiring.length ? expiring : contracts.slice(0, 10)).map(c =>
            `• **${c.company}** (Nº ${c.number || '—'}) — Vigência: ${formatDateBR(c.validity_date)}${c.diffDays !== null ? ` (${c.diffDays} dias)` : ''}`
        );

        return {
            source: 'local',
            intent: 'contracts',
            text: `**Contratos & Terceirizados (${contracts.length} ativos):**\n• Vencendo em até 120 dias: **${expiring.length}**\n\n${lines.length ? lines.join('\n') : 'Nenhum contrato cadastrado.'}`
        };
    }

    // 5. ALMOXARIFADO & CONSUMO
    if (/(almoxarifado|estoque|material|materiais|consumo|papel|tinta|saida|entrada|baixo|faltando)/.test(norm)) {
        const items = (state.inventory || []).filter(i => i.active !== false);
        const low = items.filter(i => Number(i.qty) <= Number(i.min_qty ?? 3));
        const logs = state.inventoryLogs || [];

        const outByItem = new Map();
        logs.filter(lg => lg.movement_type === 'saida').forEach(lg => {
            const key = lg.item_name || lg.inventory_id;
            outByItem.set(key, (outByItem.get(key) || 0) + Math.abs(Number(lg.qty_delta) || 0));
        });

        // Se perguntou por item específico
        const specific = items.filter(i => norm.includes(normalizeStr(i.name)));
        if (specific.length > 0) {
            const detail = specific.map(it => {
                const totalOut = outByItem.get(it.name) || 0;
                const itemLogs = logs.filter(lg => lg.inventory_id === it.id || normalizeStr(lg.item_name) === normalizeStr(it.name)).slice(0, 5);
                return `• **${it.name}**: Saldo **${it.qty} ${it.unit}** (mín. ${it.min_qty ?? 3}) • Total de saídas registradas: **${totalOut}**\n${itemLogs.map(l => `   - ${formatDateBR(l.created_at)}: ${l.qty_delta > 0 ? '+' : ''}${l.qty_delta} → ${l.qty_after} (${l.user_name}${l.notes ? ' • ' + l.notes : ''})`).join('\n')}`;
            }).join('\n');
            return { source: 'local', intent: 'inventory', text: `**Consulta de Almoxarifado:**\n${detail}` };
        }

        const topConsumed = Array.from(outByItem.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([name, qty]) => `• ${name}: **${qty}** unidade(s) retiradas`);

        return {
            source: 'local',
            intent: 'inventory',
            text: `**Almoxarifado IAD (${items.length} materiais):**\n• Estoque baixo (≤ mínimo): **${low.length}**\n${low.slice(0, 8).map(i => `  - **${i.name}**: ${i.qty} ${i.unit} (mín. ${i.min_qty ?? 3})`).join('\n')}\n\n**Mais movimentados (saídas):**\n${topConsumed.length ? topConsumed.join('\n') : '• Nenhuma saída registrada ainda.'}`
        };
    }

    // 6. REQUISIÇÕES PROINFRA (prioriza contatos se perguntou por telefone/contato/email)
    if (/(requisicao|requisicoes|proinfra|manutencao|siga|chamado|reparo|obra)/.test(norm) && !/\b(contato|contatos|telefone|telefones|ramal|email|e-mail)\b/.test(norm)) {
        const reqs = state.requisitions || [];
        const open = reqs.filter(r => ['triagem', 'pendente', 'em_andamento'].includes(r.status));
        const triage = reqs.filter(r => r.status === 'triagem');
        const lines = open.slice(0, 10).map(r =>
            `• **${r.number ? 'Req. ' + r.number : 'Sem nº'}** [${r.status}] — ${r.sector} (${r.room_code || 'Geral'}): ${String(r.description || '').slice(0, 90)}`
        );
        return {
            source: 'local',
            intent: 'requisitions',
            text: `**Requisições PROINFRA:**\n• Abertas / Em andamento: **${open.length}** (sendo **${triage.length}** em triagem)\n• Total histórico: **${reqs.length}**\n\n${lines.length ? lines.join('\n') : 'Nenhuma requisição aberta.'}`
        };
    }

    // 7. RECADOS & PENDÊNCIAS / MODERAÇÃO
    if (/(recado|recados|mural|pendencia|pendencias|moderacao|aprovacao|pendente)/.test(norm)) {
        const pendBk = (state.bookings || []).filter(b => b.status === 'pendente').length;
        const pendReq = (state.requisitions || []).filter(r => r.status === 'triagem').length;
        const pendLoan = (state.loans || []).filter(l => l.status === 'pre_solicitado').length;
        const pendUsr = (state.pendingUsers || []).filter(u => u.status === 'pendente').length;
        const notes = (state.notes || []).slice(0, 5).map(n => `• **${n.author}**: ${parseNotePreview(n.text).slice(0, 90)}`);

        return {
            source: 'local',
            intent: 'pending',
            text: `**Pendências & Mural da Secretaria:**\n• Reservas pendentes: **${pendBk}**\n• Chamados em triagem: **${pendReq}**\n• Pré-empréstimos: **${pendLoan}**\n• Cadastros aguardando aprovação: **${pendUsr}**\n\n**Últimos recados no Mural:**\n${notes.length ? notes.join('\n') : 'Nenhum recado no mural.'}`
        };
    }

    // 8. CONTATOS / ÓRGÃOS / TELEFONES
    if (/(contato|contatos|telefone|telefones|ramal|email|e-mail|orgao|orgaos|colegiado|departamento|nde|direcao)/.test(norm)) {
        const stop = new Set(['qual', 'quais', 'contato', 'contatos', 'telefone', 'telefones', 'ramal', 'email', 'orgao', 'orgaos', 'do', 'da', 'de', 'dos', 'das', 'para']);
        const tokens = norm
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(t => t.length >= 2 && !stop.has(t));

        const matchedCatalog = (state.phoneCatalog || []).filter(c =>
            tokens.length === 0 || tokens.some(t => normalizeStr(`${c.name} ${c.email} ${c.phone}`).includes(t))
        ).slice(0, 8);

        const matchedEmployees = (state.employees || []).filter(e =>
            e.active !== false && (tokens.length === 0 || tokens.some(t => normalizeStr(`${e.name} ${e.department} ${e.cargo} ${e.email}`).includes(t)))
        ).slice(0, 6);

        const matchedOrgans = (state.organs || []).filter(o =>
            o && o.active !== false && (tokens.length === 0 || tokens.some(t => normalizeStr(`${o.name} ${o.short_name} ${o.department} ${o.email}`).includes(t)))
        ).slice(0, 6);

        const blocks = [];
        if (matchedOrgans.length) {
            blocks.push('**Órgãos IAD:**\n' + matchedOrgans.map(o => `• ${o.name} (${o.organ_type})${o.email ? ' — ' + o.email : ''}`).join('\n'));
        }
        if (matchedEmployees.length) {
            blocks.push('**Servidores:**\n' + matchedEmployees.map(e => `• ${e.name} (${e.role}) — ${e.email || 'sem e-mail'}${e.phone ? ' • ' + e.phone : ''}`).join('\n'));
        }
        if (matchedCatalog.length) {
            blocks.push('**Catálogo UFJF:**\n' + matchedCatalog.map(c => `• ${c.name}: ${c.phone || '—'}${c.email ? ' • ' + c.email : ''}`).join('\n'));
        }

        return {
            source: 'local',
            intent: 'contacts',
            text: blocks.length ? blocks.join('\n\n') : 'Nenhum contato encontrado com esses termos. Tente informar o nome do setor, órgão ou servidor.'
        };
    }

    // FALLBACK EXECUTIVO: RESUMO OPERACIONAL
    const todayClasses = getEffectiveClassesForDate(today, state);
    const todayBookings = (state.bookings || []).filter(b => b.booking_date === today && b.status === 'confirmado');
    const activeLoans = (state.loans || []).filter(l => l.status === 'ativo');
    const openReqs = (state.requisitions || []).filter(r => ['triagem', 'pendente', 'em_andamento'].includes(r.status));
    const lowStock = (state.inventory || []).filter(i => i.active !== false && Number(i.qty) <= Number(i.min_qty ?? 3));

    return {
        source: 'local',
        intent: 'summary',
        text: `**Resumo Operacional de Hoje (${formatDateBR(today)}):**\n• Aulas na grade hoje: **${todayClasses.length}**\n• Eventos/reservas confirmados hoje: **${todayBookings.length}**\n• Empréstimos ativos: **${activeLoans.length}**\n• Requisições PROINFRA abertas: **${openReqs.length}**\n• Itens com estoque baixo: **${lowStock.length}**\n\n_Dica: pergunte sobre "salas vagas agora", "aulas de hoje", "contratos vencendo", "estoque baixo", "requisições abertas" ou "telefone da PROINFRA"._`
    };
}

// ----------------------------------------------------------------------------
// CAMADA 2: INTEGRAÇÃO GEMINI MELHORADA + DESCOBERTA DE MODELOS
// ----------------------------------------------------------------------------

export async function discoverGeminiModels(apiKey, forceRefresh = false) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) return [];

    const cached = modelCache.get(cleanKey);
    if (!forceRefresh && cached && (Date.now() - cached.ts) < 10 * 60 * 1000) {
        return cached.models;
    }

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`);
    if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
            const errJson = await res.json();
            if (errJson?.error?.message) msg = errJson.error.message;
        } catch (_) {}
        const err = new Error(msg);
        err.status = res.status;
        throw err;
    }

    const data = await res.json();
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const usable = rawModels
        .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => String(m.name || '').replace(/^models\//, ''))
        .filter(name => name && !/(embedding|imagen|tts|aqa|veo)/i.test(name));

    const sorted = usable.sort((a, b) => {
        const ia = PREFERRED_MODEL_ORDER.findIndex(p => a.startsWith(p));
        const ib = PREFERRED_MODEL_ORDER.findIndex(p => b.startsWith(p));
        const ra = ia === -1 ? 999 : ia;
        const rb = ib === -1 ? 999 : ib;
        if (ra !== rb) return ra - rb;
        return a.localeCompare(b);
    });

    const finalList = sorted.length > 0 ? sorted : ['gemini-2.0-flash', 'gemini-1.5-flash'];
    modelCache.set(cleanKey, { models: finalList, ts: Date.now() });
    return finalList;
}

export function buildCompactAIContext(state = {}, now = new Date()) {
    const today = getLocalISODate(now);
    const activeSem = (state.semesters || []).find(s => s.is_active) || (state.semesters || [])[0];
    const todayClasses = getEffectiveClassesForDate(today, state);
    const todayBookings = (state.bookings || []).filter(b => b.booking_date === today && b.status !== 'cancelado');
    const activeLoans = (state.loans || []).filter(l => l.status === 'ativo' || l.status === 'pre_solicitado');
    const openReqs = (state.requisitions || []).filter(r => ['triagem', 'pendente', 'em_andamento'].includes(r.status));
    const lowStock = (state.inventory || []).filter(i => i.active !== false && Number(i.qty) <= Number(i.min_qty ?? 3));

    return {
        data_hora_atual: `${today} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} (${getDayOfWeekPT(today)})`,
        semestre_ativo: activeSem ? { titulo: activeSem.title, inicio: activeSem.start_date, fim: activeSem.end_date } : null,
        totais: {
            salas_reservaveis: (state.rooms || []).filter(r => r.active !== false && r.reservavel !== false).length,
            aulas_grade: (state.classes || []).filter(c => c.active !== false).length,
            eventos_confirmados: (state.bookings || []).filter(b => b.status === 'confirmado').length,
            eventos_pendentes: (state.bookings || []).filter(b => b.status === 'pendente').length,
            emprestimos_abertos: activeLoans.length,
            requisicoes_abertas: openReqs.length,
            materiais_almoxarifado: (state.inventory || []).filter(i => i.active !== false).length,
            contratos_ativos: (state.contracts || []).filter(c => c.active !== false).length
        },
        aulas_hoje: todayClasses.map(c => `${c.start_time}-${c.end_time} [${c.room_code}] ${c.subject} (${c.professor || '-'})`),
        eventos_hoje: todayBookings.map(b => `${b.start_time}-${b.end_time} [${b.room_code}] ${b.title} (${b.status})`),
        emprestimos_ativos: activeLoans.slice(0, 25).map(l => `${l.material} x${l.qty} -> ${l.requester_name} (${l.destination}, prev ${l.expected_return_date || '-'}) [${l.status}]`),
        requisicoes_abertas: openReqs.slice(0, 25).map(r => `${r.number || 'S/N'} | ${r.sector} | ${r.room_code} | ${r.status} | ${String(r.description || '').slice(0, 100)}`),
        almoxarifado_estoque_baixo: lowStock.map(i => `${i.name}: ${i.qty} ${i.unit} (min ${i.min_qty ?? 3})`),
        almoxarifado_ultimos_movimentos: (state.inventoryLogs || []).slice(0, 20).map(lg => `${lg.created_at?.slice(0, 10)} ${lg.item_name}: ${lg.qty_delta > 0 ? '+' : ''}${lg.qty_delta} -> ${lg.qty_after} (${lg.user_name})`),
        contratos: (state.contracts || []).filter(c => c.active !== false).map(c => `${c.company} (Nº ${c.number || '-'}, venc ${c.validity_date || '-'}, resp ${c.responsible || '-'})`),
        recados_recentes: (state.notes || []).slice(0, 10).map(n => `${n.author}: ${parseNotePreview(n.text).slice(0, 120)}`)
    };
}

export async function generateWithGemini({ apiKey, prompt, imageBase64 = '', imageMimeType = 'image/png', modelsOverride = null }) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) throw new Error('Chave API Gemini não configurada.');

    const models = modelsOverride || await discoverGeminiModels(cleanKey);
    const parts = [{ text: prompt }];
    if (imageBase64) {
        const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
        parts.push({
            inline_data: {
                mime_type: imageMimeType || 'image/png',
                data: cleanB64
            }
        });
    }

    let lastErr = 'Nenhum modelo disponível respondeu.';
    for (const model of models.slice(0, 5)) {
        try {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts }] })
            });
            if (!res.ok) {
                let errDetail = `HTTP ${res.status}`;
                try {
                    const ej = await res.json();
                    if (ej?.error?.message) errDetail = `${res.status}: ${ej.error.message}`;
                } catch (_) {}
                lastErr = `${model} → ${errDetail}`;
                continue;
            }
            const data = await res.json();
            const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n').trim() || '';
            if (text) return { text, model };
        } catch (err) {
            lastErr = `${model} → ${err.message}`;
        }
    }
    throw new Error(lastErr);
}

export async function testGeminiConnection(apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
        return { ok: false, message: 'Cole sua chave API Gemini antes de testar.' };
    }
    try {
        const models = await discoverGeminiModels(cleanKey, true);
        const res = await generateWithGemini({
            apiKey: cleanKey,
            prompt: 'Responda apenas: OK IAD.',
            modelsOverride: models.slice(0, 3)
        });
        return {
            ok: true,
            model: res.model,
            availableModels: models,
            message: `Conexão confirmada! Modelo ativo: ${res.model} (${models.length} modelos disponíveis).`
        };
    } catch (err) {
        let friendly = err.message || 'Falha desconhecida';
        if (/400|403|API_KEY_INVALID|invalid/i.test(friendly)) {
            friendly = 'Chave API inválida ou sem permissão. Verifique no Google AI Studio.';
        } else if (/429|quota|RESOURCE_EXHAUSTED/i.test(friendly)) {
            friendly = 'Cota da API Gemini atingida no momento. O Motor Analítico Local continua funcionando normalmente.';
        }
        return { ok: false, message: friendly };
    }
}

export async function askAssistant({ question, imageBase64 = '', imageMimeType = '', mode = 'auto', apiKey = '' }, state = {}) {
    const cleanKey = String(apiKey || '').trim();
    const hasImage = Boolean(imageBase64);

    if (mode === 'local' || (mode === 'auto' && !cleanKey && !hasImage)) {
        if (mode === 'gemini' && !cleanKey) {
        const localRes = answerLocally(question, state);
        return {
            ...localRes,
            fallbackReason: 'Chave API Gemini não configurada em Secretaria → Configurações.'
        };
    }

    return answerLocally(question, state);
    }

    if (hasImage && !cleanKey) {
        return {
            source: 'local',
            intent: 'image_no_key',
            text: 'Para analisar imagens anexadas com Visão Multimodal, informe uma chave API Gemini em **Secretaria → Configurações**. Sem imagem, o Motor Analítico Local responde instantaneamente!'
        };
    }

    if (cleanKey) {
        try {
            const compactCtx = buildCompactAIContext(state);
            const prompt = `Você é o Assistente Virtual da Secretaria do Instituto de Artes e Design (IAD/UFJF).
Responda em Português do Brasil, de forma objetiva, clara e estritamente baseada nos dados resumidos abaixo (não invente números ou nomes).
Turnos oficiais do IAD: Manhã 08:00–12:00, Tarde 14:00–18:00, Noite 18:00–22:00.

DADOS ATUAIS DO SISTEMA:
${JSON.stringify(compactCtx)}

PERGUNTA DO TÉCNICO:
${question || 'Analise a imagem anexada no contexto da Secretaria do IAD.'}`;

            const gemRes = await generateWithGemini({
                apiKey: cleanKey,
                prompt,
                imageBase64,
                imageMimeType
            });
            return {
                source: 'gemini',
                model: gemRes.model,
                text: gemRes.text
            };
        } catch (err) {
            if (mode === 'gemini' && hasImage) {
                return {
                    source: 'local',
                    fallbackReason: err.message,
                    text: `Não foi possível processar a imagem no Gemini (${err.message}).\n\n` + answerLocally(question || 'resumo', state).text
                };
            }
            const localRes = answerLocally(question, state);
            return {
                ...localRes,
                fallbackReason: err.message
            };
        }
    }

    if (mode === 'gemini' && !cleanKey) {
        const localRes = answerLocally(question, state);
        return {
            ...localRes,
            fallbackReason: 'Chave API Gemini não configurada em Secretaria → Configurações.'
        };
    }

    return answerLocally(question, state);
}

/**
 * Extrai campos estruturados de um print de requisição do SIGA usando Gemini Vision
 */
export async function extractSigaRequisitionWithGemini(imageBase64, imageMimeType, apiKey) {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey || !imageBase64) return null;

    const prompt = `Você está lendo um print de tela de requisição de manutenção do SIGA/UFJF.
Extraia os dados EXATAMENTE como aparecem na imagem e responda APENAS com um JSON válido (sem markdown, sem crases):
{
  "number": "número da requisição (ex: 4247112)",
  "siga_status": "status exibido (ex: LIBERADO PARA EXECUCAO)",
  "date_br": "data no formato DD/MM/AAAA",
  "sector_raw": "tipo de serviço (ex: OBRAS CIVIS)",
  "local_raw": "local completo (ex: IAD - AUDITÓRIO GERALDO PEREIRA (F 05))",
  "requester_name": "nome do requisitante",
  "contact_name": "pessoa contato",
  "description": "descrição completa da requisição"
}`;

    const res = await generateWithGemini({
        apiKey: cleanKey,
        prompt,
        imageBase64,
        imageMimeType
    });

    const cleaned = res.text.replace(/```json|```/gi, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]);
}
