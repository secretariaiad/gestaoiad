/**
 * Configurações do Sistema (v2_settings, v2_semesters, Google Agenda, Backup, Auditoria)
 * e Assistente IA Gemini Opcional (lendo o estado real da v2.0).
 */

import { store } from '../services/store.js';
import { supabaseClient } from '../services/supabase-client.js';
import { triggerGoogleCalendarSync } from '../services/calendar-sync.js';
import { escapeHTML, formatDateBR, formatDateTimeBR, generateId, showToast } from '../utils/dom.js';

export function renderSettings(container) {
    const s = store.state;
    const inst = s.settings?.institutional || {};
    const integ = s.settings?.integrations || {};
    const semesters = s.semesters || [];
    const audit = (s.auditLogs || []).slice(0, 30);

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-sliders"></i> Administração Técnica</span>
                <h1>Configurações da Secretaria v2.0</h1>
                <p class="subtitle">Dados institucionais (LGPD-safe), semestres letivos, Google Agenda e Assistente IA opcional.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="cfg-backup-json"><i class="fa-solid fa-download"></i> Exportar Backup JSON</button>
            </div>
        </div>

        <div class="dashboard-grid mb-lg">
            <div class="card">
                <div class="card-header"><h3><i class="fa-solid fa-building-columns"></i> Dados Institucionais (Termos & Atas)</h3></div>
                <form id="form-cfg-inst" class="card-body form-stack">
                    <div class="form-group"><label>Nome do(a) Diretor(a) (para Termo de Empréstimo)</label><input type="text" id="cfg-dir-name" class="input" value="${escapeHTML(inst.direction_name || '')}"></div>
                    <div class="form-row">
                        <div class="form-group"><label>Cargo</label><input type="text" id="cfg-dir-role" class="input" value="${escapeHTML(inst.direction_role || '')}"></div>
                        <div class="form-group"><label>SIAPE (Direção)</label><input type="text" id="cfg-dir-siape" class="input" value="${escapeHTML(inst.direction_siape || '')}"></div>
                    </div>
                    <div class="form-row">
                        <div class="form-group"><label>E-mail Secretaria</label><input type="email" id="cfg-sec-mail" class="input" value="${escapeHTML(inst.secretariat_email || '')}"></div>
                        <div class="form-group"><label>Cidade</label><input type="text" id="cfg-city" class="input" value="${escapeHTML(inst.city || 'Juiz de Fora')}"></div>
                    </div>
                    <button type="submit" class="btn btn-primary">Salvar Dados Institucionais</button>
                </form>
            </div>

            <div class="card">
                <div class="card-header"><h3><i class="fa-brands fa-google"></i> Integrações (Google Agenda & Gemini IA)</h3></div>
                <form id="form-cfg-integ" class="card-body form-stack">
                    <div class="form-group">
                        <label>URL do Web App Google Apps Script (4 Calendários)</label>
                        <input type="url" id="cfg-gcal-url" class="input" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHTML(integ.google_calendar_webhook_url || '')}">
                    </div>
                    <label class="checkbox-inline">
                        <input type="checkbox" id="cfg-gcal-on" ${integ.google_calendar_enabled ? 'checked' : ''}>
                        <span>Ativar sincronização automática Pull-Verify</span>
                    </label>
                    <hr class="divider">
                    <label class="checkbox-inline">
                        <input type="checkbox" id="cfg-ai-on" ${integ.gemini_enabled ? 'checked' : ''}>
                        <span>Habilitar Assistente IA Gemini (Opcional)</span>
                    </label>
                    <div class="form-group">
                        <label>Chave API Gemini (armazenada apenas localmente neste navegador)</label>
                        <input type="password" id="cfg-ai-key" class="input" placeholder="Cole sua chave AIza..." value="${escapeHTML(localStorage.getItem('iad_v2_gemini_key') || '')}">
                    </div>
                    <div class="flex-row gap-sm">
                        <button type="submit" class="btn btn-primary">Salvar Integrações</button>
                        <button type="button" class="btn btn-secondary" id="cfg-test-gcal">Testar Sincronização</button>
                    </div>
                </form>
            </div>
        </div>

        <div class="card mb-lg">
            <div class="card-header">
                <h3><i class="fa-solid fa-calendar-week"></i> Semestres Letivos & Feriados (v2_semesters)</h3>
                <button class="btn btn-sm btn-primary" id="cfg-new-sem"><i class="fa-solid fa-plus"></i> Novo Semestre</button>
            </div>
            <div class="card-body table-wrap">
                <table class="data-table">
                    <thead><tr><th>Semestre</th><th>Início</th><th>Término (.ICS UNTIL)</th><th>Feriados</th><th>Status</th><th>Ações</th></tr></thead>
                    <tbody>
                        ${semesters.map(sem => `
                            <tr>
                                <td><strong>${escapeHTML(sem.title)}</strong></td>
                                <td>${formatDateBR(sem.start_date)}</td>
                                <td>${formatDateBR(sem.end_date)}</td>
                                <td>${Array.isArray(sem.holidays) ? sem.holidays.length : 0} data(s)</td>
                                <td><span class="badge ${sem.is_active ? 'badge-success' : 'badge-neutral'}">${sem.is_active ? 'Ativo' : 'Inativo'}</span></td>
                                <td class="nowrap">
                                    ${!sem.is_active ? `<button class="btn btn-xs btn-primary" data-sem-active="${escapeHTML(sem.id)}">Ativar</button>` : ''}
                                    <button class="btn btn-xs btn-secondary" data-sem-edit="${escapeHTML(sem.id)}">Editar</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="card">
            <div class="card-header"><h3><i class="fa-solid fa-clock-rotate-left"></i> Auditoria Recente (${audit.length})</h3></div>
            <div class="card-body table-wrap">
                ${audit.length === 0 ? '<p class="empty-muted">Nenhum log registrado ainda.</p>' : `
                <table class="data-table">
                    <thead><tr><th>Data/Hora</th><th>Usuário</th><th>Ação</th><th>Detalhes</th></tr></thead>
                    <tbody>
                        ${audit.map(a => `
                            <tr>
                                <td class="nowrap text-xs">${formatDateTimeBR(a.created_at)}</td>
                                <td>${escapeHTML(a.user_name)}</td>
                                <td><span class="badge badge-neutral">${escapeHTML(a.action)}</span></td>
                                <td>${escapeHTML(a.details)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>`}
            </div>
        </div>
    `;

    container.querySelector('#form-cfg-inst').addEventListener('submit', async (e) => {
        e.preventDefault();
        await store.saveSetting('institutional', {
            direction_name: container.querySelector('#cfg-dir-name').value.trim(),
            direction_role: container.querySelector('#cfg-dir-role').value.trim(),
            direction_siape: container.querySelector('#cfg-dir-siape').value.trim(),
            secretariat_email: container.querySelector('#cfg-sec-mail').value.trim(),
            city: container.querySelector('#cfg-city').value.trim()
        });
        showToast('Dados institucionais atualizados!', 'success');
    });

    container.querySelector('#form-cfg-integ').addEventListener('submit', async (e) => {
        e.preventDefault();
        const keyVal = container.querySelector('#cfg-ai-key').value.trim();
        if (keyVal) localStorage.setItem('iad_v2_gemini_key', keyVal);
        else localStorage.removeItem('iad_v2_gemini_key');

        await store.saveSetting('integrations', {
            google_calendar_webhook_url: container.querySelector('#cfg-gcal-url').value.trim(),
            google_calendar_enabled: container.querySelector('#cfg-gcal-on').checked,
            gemini_enabled: container.querySelector('#cfg-ai-on').checked
        });
        showToast('Configurações de integração salvas!', 'success');
        window.dispatchEvent(new CustomEvent('iad-v2-settings-updated'));
    });

    container.querySelector('#cfg-test-gcal').addEventListener('click', async () => {
        const res = await triggerGoogleCalendarSync({ action: 'reconcile' }, store.state.settings);
        if (res.skipped) showToast('Informe e ative a URL do Google Apps Script primeiro.', 'warning');
        else showToast(res.error ? `Erro: ${res.error}` : 'Webhook Google Agenda respondendo!', res.error ? 'error' : 'success');
    });

    container.querySelector('#cfg-backup-json').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(store.state, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `backup_secretaria_iad_v2_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
    });

    container.querySelector('#cfg-new-sem').addEventListener('click', () => openSemesterModal(null, () => renderSettings(container)));
    container.querySelectorAll('[data-sem-edit]').forEach(b => b.addEventListener('click', () => {
        const sem = semesters.find(x => x.id === b.dataset.semEdit);
        if (sem) openSemesterModal(sem, () => renderSettings(container));
    }));
    container.querySelectorAll('[data-sem-active]').forEach(b => b.addEventListener('click', async () => {
        const id = b.dataset.semActive;
        if (!supabaseClient.previewMode && !store.isDemoSession()) {
            const res = await supabaseClient.rpc('v2_set_active_semester', { p_semester_id: id });
            if (res.error && !res.error.missingTable) {
                showToast(`Erro ao ativar semestre: ${res.error.message}`, 'error');
                return;
            }
        }
        store.state.semesters = store.state.semesters.map(x => ({ ...x, is_active: x.id === id }));
        localStorage.setItem('iad_v2_semesters', JSON.stringify(store.state.semesters));
        showToast('Semestre ativo atualizado!', 'success');
        renderSettings(container);
    }));
}

function openSemesterModal(existing, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    const holidaysText = Array.isArray(existing?.holidays) ? existing.holidays.join(', ') : '';
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header"><h3>${existing ? 'Editar Semestre' : 'Novo Semestre Letivo'}</h3><button class="btn-icon" id="sm-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-sem" class="modal-body form-stack">
                <div class="form-group"><label>Identificação (ex: 2026.2) *</label><input type="text" id="sm-title" class="input" value="${escapeHTML(existing?.title || '')}" required></div>
                <div class="form-row">
                    <div class="form-group"><label>Data de Início *</label><input type="date" id="sm-start" class="input" value="${escapeHTML(existing?.start_date || '')}" required></div>
                    <div class="form-group"><label>Data de Término *</label><input type="date" id="sm-end" class="input" value="${escapeHTML(existing?.end_date || '')}" required></div>
                </div>
                <div class="form-group"><label>Feriados / Recessos (datas YYYY-MM-DD separadas por vírgula)</label><textarea id="sm-hol" class="input" rows="2" placeholder="2026-09-07, 2026-10-12">${escapeHTML(holidaysText)}</textarea></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="sm-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Semestre</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#sm-close').addEventListener('click', close);
    modalRoot.querySelector('#sm-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-sem').addEventListener('submit', async (e) => {
        e.preventDefault();
        const holidays = modalRoot.querySelector('#sm-hol').value
            .split(',')
            .map(x => x.trim())
            .filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x));
        const rec = {
            id: existing?.id || generateId('sem'),
            title: modalRoot.querySelector('#sm-title').value.trim(),
            start_date: modalRoot.querySelector('#sm-start').value,
            end_date: modalRoot.querySelector('#sm-end').value,
            holidays,
            is_active: existing ? existing.is_active : false,
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_semesters', 'semesters', rec);
        showToast('Semestre salvo!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// ASSISTENTE IA GEMINI OPCIONAL (LENDO SCHEMA REAL DA V2.0)
// ============================================================================
const chatMessages = [];

export function renderAIAssistant(container) {
    const enabled = Boolean(store.state.settings?.integrations?.gemini_enabled);
    const hasKey = Boolean(localStorage.getItem('iad_v2_gemini_key'));

    if (!enabled) {
        container.innerHTML = `
            <div class="empty-hero card">
                <i class="fa-solid fa-robot"></i>
                <h2>Assistente IA Desativado</h2>
                <p>O Assistente Gemini é um recurso opcional. Ative-o em <strong>Sistema → Configurações → Integrações</strong> e informe sua chave API.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-sparkles"></i> Recurso Opcional • Gemini</span>
                <h1>Assistente Analítico da Secretaria</h1>
                <p class="subtitle">Consulte consumo do almoxarifado, reservas, contratos a vencer, empréstimos e grade horária com dados reais da v2.0.</p>
            </div>
        </div>

        ${!hasKey ? `<div class="banner-alert banner-warning mb-md"><i class="fa-solid fa-key"></i><div>Configure sua chave API do Google Gemini em <strong>Configurações</strong> antes de enviar perguntas.</div></div>` : ''}

        <div class="card ai-chat-card">
            <div class="ai-chat-history" id="ai-history">
                ${chatMessages.length === 0 ? '<div class="empty-muted">Pergunte algo sobre reservas, estoque, contratos, empréstimos ou reuniões do IAD.</div>' : chatMessages.map(m => `
                    <div class="chat-msg chat-${m.role}">
                        <div class="chat-bubble">${escapeHTML(m.text).replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</div>
                    </div>
                `).join('')}
            </div>
            <form id="form-ai-chat" class="ai-chat-input-bar">
                <input type="text" id="ai-prompt-input" class="input" placeholder="Ex: Quais contratos vencem nos próximos 120 dias? Qual a média de saída de Papel A4?" required>
                <button type="submit" class="btn btn-primary" ${!hasKey ? 'disabled' : ''}><i class="fa-solid fa-paper-plane"></i> Enviar</button>
            </form>
        </div>
    `;

    container.querySelector('#form-ai-chat').addEventListener('submit', async (e) => {
        e.preventDefault();
        const inp = container.querySelector('#ai-prompt-input');
        const q = inp.value.trim();
        const apiKey = localStorage.getItem('iad_v2_gemini_key');
        if (!q || !apiKey) return;

        chatMessages.push({ role: 'user', text: q });
        inp.value = '';
        renderAIAssistant(container);

        const s = store.state;
        const contextPayload = {
            semestre_ativo: store.getActiveSemester(),
            reservas_agendamentos: (s.bookings || []).slice(0, 120),
            grade_aulas: (s.classes || []).slice(0, 150),
            emprestimos: (s.loans || []).slice(0, 100),
            almoxarifado_itens: s.inventory || [],
            almoxarifado_movimentacoes: (s.inventoryLogs || []).slice(0, 150),
            requisicoes_proinfra: (s.requisitions || []).slice(0, 100),
            contratos: s.contracts || [],
            bolsistas: s.scholars || [],
            orgaos_iad: s.organs || [],
            servidores: s.employees || [],
            reunioes_atas: (s.meetings || []).slice(0, 40)
        };

        const fullPrompt = `Você é o Assistente Virtual da Secretaria do IAD/UFJF (versão 2.0). Responda em Português do Brasil de forma objetiva e estritamente baseada nos dados JSON abaixo:\n${JSON.stringify(contextPayload)}\n\nPergunta do servidor: ${q}`;

        const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
        let answer = '';
        let lastErr = '';

        for (const model of models) {
            try {
                const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ contents: [{ parts: [{ text: fullPrompt }] }] })
                });
                if (!res.ok) {
                    lastErr = `HTTP ${res.status}`;
                    continue;
                }
                const data = await res.json();
                answer = data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('\n').trim() || '';
                if (answer) break;
            } catch (err) {
                lastErr = err.message;
            }
        }

        chatMessages.push({
            role: 'ai',
            text: answer || `Não foi possível obter resposta do Gemini (${lastErr || 'verifique sua chave API'}).`
        });
        renderAIAssistant(container);
    });
}
