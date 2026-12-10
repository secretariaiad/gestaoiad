/**
 * Configurações do Sistema (v2_settings, v2_semesters, Google Agenda Único, Backup, Auditoria)
 * e Assistente IA Híbrido (Motor Analítico Local Instantâneo + Gemini Multimodal Opcional).
 */

import { store } from '../services/store.js';
import { supabaseClient } from '../services/supabase-client.js';
import { triggerGoogleCalendarSync } from '../services/calendar-sync.js';
import { askAssistant, testGeminiConnection } from '../services/ai-engine.js';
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
                <p class="subtitle">Dados institucionais (LGPD-safe), semestres letivos, Google Agenda único e Assistente IA.</p>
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
                        <div class="form-group"><label>E-mail Secretaria</label><input type="email" id="cfg-sec-mail" class="input" value="${escapeHTML(inst.secretariat_email || 'secretaria.iad@ufjf.br')}"></div>
                        <div class="form-group"><label>Cidade</label><input type="text" id="cfg-city" class="input" value="${escapeHTML(inst.city || 'Juiz de Fora')}"></div>
                    </div>
                    <button type="submit" class="btn btn-primary">Salvar Dados Institucionais</button>
                </form>
            </div>

            <div class="card">
                <div class="card-header"><h3><i class="fa-brands fa-google"></i> Integrações (Google Agenda Único & Gemini IA)</h3></div>
                <form id="form-cfg-integ" class="card-body form-stack">
                    <div class="form-group">
                        <label>URL do Web App Google Apps Script (Agenda Única: secretaria.iad@ufjf.br)</label>
                        <input type="url" id="cfg-gcal-url" class="input" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHTML(integ.google_calendar_webhook_url || '')}">
                    </div>
                    <label class="checkbox-inline">
                        <input type="checkbox" id="cfg-gcal-on" ${integ.google_calendar_enabled ? 'checked' : ''}>
                        <span>Ativar sincronização automática Pull-Verify</span>
                    </label>
                    <hr class="divider">
                    <div class="info-note">
                        O <strong>Motor Analítico Local</strong> do Assistente IA funciona sempre, sem chave. A chave Gemini abaixo habilita respostas generativas avançadas e leitura de prints por Visão.
                    </div>
                    <label class="checkbox-inline">
                        <input type="checkbox" id="cfg-ai-on" ${integ.gemini_enabled ? 'checked' : ''}>
                        <span>Preferir Gemini Avançado quando a chave estiver configurada</span>
                    </label>
                    <div class="form-group">
                        <label>Chave API Gemini (armazenada apenas localmente neste navegador)</label>
                        <input type="password" id="cfg-ai-key" class="input" placeholder="Cole sua chave AIza..." value="${escapeHTML(localStorage.getItem('iad_v2_gemini_key') || '')}">
                    </div>
                    <div id="cfg-ai-diag" class="hidden"></div>
                    <div class="flex-row flex-wrap gap-sm">
                        <button type="submit" class="btn btn-primary">Salvar Integrações</button>
                        <button type="button" class="btn btn-secondary" id="cfg-test-gcal">Testar Google Agenda</button>
                        <button type="button" class="btn btn-secondary" id="cfg-test-ai"><i class="fa-solid fa-plug-circle-check"></i> Testar Conexão Gemini</button>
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

    container.querySelector('#cfg-test-ai').addEventListener('click', async () => {
        const btn = container.querySelector('#cfg-test-ai');
        const diag = container.querySelector('#cfg-ai-diag');
        const key = container.querySelector('#cfg-ai-key').value.trim();
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Testando...';
        const res = await testGeminiConnection(key);
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-plug-circle-check"></i> Testar Conexão Gemini';
        diag.className = `banner-alert ${res.ok ? 'banner-success' : 'banner-warning'}`;
        diag.innerHTML = `<i class="fa-solid ${res.ok ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i><div>${escapeHTML(res.message)}</div>`;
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
// ASSISTENTE IA HÍBRIDO (MOTOR LOCAL INSTANTÂNEO + GEMINI MULTIMODAL)
// ============================================================================
const chatMessages = [];
let aiMode = 'auto'; // 'auto' | 'local' | 'gemini'
let pendingAttachment = null; // { dataUrl, mimeType, name }
let isAsking = false;

function formatChatMarkdown(text) {
    return escapeHTML(text)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,!?:;)]|$)/g, '$1<em>$2</em>')
        .replace(/\n/g, '<br>');
}

export function renderAIAssistant(container) {
    const apiKey = localStorage.getItem('iad_v2_gemini_key') || '';
    const hasKey = Boolean(apiKey.trim());

    const quickPrompts = [
        'Quais salas estão vagas agora?',
        'Quais são as aulas de hoje?',
        'Quais empréstimos estão em aberto?',
        'Quais contratos vencem em até 120 dias?',
        'Itens com estoque baixo no almoxarifado',
        'Resumo das requisições PROINFRA abertas',
        'Quais pendências e recados temos?'
    ];

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-wand-magic-sparkles"></i> Inteligência Operacional IAD</span>
                <h1>Assistente Analítico da Secretaria</h1>
                <p class="subtitle">Consulte salas vagas, aulas, empréstimos, almoxarifado, contratos, PROINFRA e contatos com resposta instantânea.</p>
            </div>
            <div class="header-actions">
                <select id="ai-mode-select" class="input" style="width:auto;" title="Modo de Resposta">
                    <option value="auto" ${aiMode === 'auto' ? 'selected' : ''}>Automático (${hasKey ? 'Gemini + Local' : 'Local Instantâneo'})</option>
                    <option value="local" ${aiMode === 'local' ? 'selected' : ''}>Local Instantâneo (Sem API)</option>
                    <option value="gemini" ${aiMode === 'gemini' ? 'selected' : ''}>Gemini Avançado</option>
                </select>
                <button type="button" class="btn btn-secondary" id="ai-clear-btn" title="Limpar conversa"><i class="fa-solid fa-broom"></i> Limpar</button>
            </div>
        </div>

        <div class="quick-strip mb-md">
            ${quickPrompts.map(qp => `
                <button type="button" class="quick-pill" data-ai-quick="${escapeHTML(qp)}">
                    <i class="fa-solid fa-bolt"></i> ${escapeHTML(qp)}
                </button>
            `).join('')}
        </div>

        <div class="card ai-chat-card">
            <div class="ai-chat-history" id="ai-history">
                ${chatMessages.length === 0 ? `
                    <div class="empty-muted p-lg">
                        <i class="fa-solid fa-wand-magic-sparkles" style="font-size:2rem;color:var(--iad-orange);margin-bottom:8px;display:block;"></i>
                        <strong>Pronto para ajudar!</strong> Clique em um atalho acima ou digite sua pergunta.<br>
                        <span class="text-xs">Você também pode colar um print (<code>Ctrl+V</code>) ou anexar uma imagem quando usar o modo Gemini.</span>
                    </div>
                ` : chatMessages.map(m => `
                    <div class="chat-msg chat-${m.role}">
                        <div class="chat-bubble">
                            ${m.imageDataUrl ? `<img src="${m.imageDataUrl}" alt="Anexo" class="chat-attach-img">` : ''}
                            <div>${formatChatMarkdown(m.text)}</div>
                            ${m.meta ? `<div class="chat-meta">${escapeHTML(m.meta)}</div>` : ''}
                        </div>
                    </div>
                `).join('')}
            </div>

            ${pendingAttachment ? `
                <div class="ai-attach-preview">
                    <img src="${pendingAttachment.dataUrl}" alt="Prévia">
                    <span class="text-xs">${escapeHTML(pendingAttachment.name || 'Imagem anexada')}</span>
                    <button type="button" class="btn-icon text-danger" id="ai-rm-attach" title="Remover anexo"><i class="fa-solid fa-xmark"></i></button>
                </div>
            ` : ''}

            <form id="form-ai-chat" class="ai-chat-input-bar">
                <label class="btn btn-secondary btn-sm" title="Anexar imagem" style="cursor:pointer;">
                    <i class="fa-solid fa-image"></i>
                    <input type="file" id="ai-file-input" accept="image/*" class="hidden">
                </label>
                <input type="text" id="ai-prompt-input" class="input" placeholder="Pergunte algo ou cole um print (Ctrl+V)...">
                <button type="submit" class="btn btn-primary" id="ai-send-btn"><i class="fa-solid fa-paper-plane"></i> Enviar</button>
            </form>
        </div>
    `;

    const historyEl = container.querySelector('#ai-history');
    if (historyEl) historyEl.scrollTop = historyEl.scrollHeight;

    container.querySelector('#ai-mode-select')?.addEventListener('change', (e) => {
        aiMode = e.target.value;
    });

    container.querySelector('#ai-clear-btn')?.addEventListener('click', () => {
        chatMessages.length = 0;
        pendingAttachment = null;
        renderAIAssistant(container);
    });

    container.querySelector('#ai-rm-attach')?.addEventListener('click', () => {
        pendingAttachment = null;
        renderAIAssistant(container);
    });

    const loadImageFile = (file) => {
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => {
            pendingAttachment = {
                dataUrl: String(reader.result || ''),
                mimeType: file.type || 'image/png',
                name: file.name || 'print.png'
            };
            renderAIAssistant(container);
        };
        reader.readAsDataURL(file);
    };

    container.querySelector('#ai-file-input')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) loadImageFile(f);
    });

    const promptInput = container.querySelector('#ai-prompt-input');
    promptInput?.addEventListener('paste', (e) => {
        const items = e.clipboardData?.items || [];
        for (const it of items) {
            if (it.type.startsWith('image/')) {
                e.preventDefault();
                loadImageFile(it.getAsFile());
                break;
            }
        }
    });

    const submitQuestion = async (questionText) => {
        if (isAsking) return;
        const q = String(questionText || '').trim();
        if (!q && !pendingAttachment) return;

        isAsking = true;
        const attach = pendingAttachment;
        pendingAttachment = null;

        chatMessages.push({
            role: 'user',
            text: q || 'Analisar imagem anexada',
            imageDataUrl: attach?.dataUrl || ''
        });
        renderAIAssistant(container);

        const sendBtn = container.querySelector('#ai-send-btn');
        if (sendBtn) {
            sendBtn.disabled = true;
            sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        }

        try {
            const res = await askAssistant({
                question: q,
                imageBase64: attach?.dataUrl || '',
                imageMimeType: attach?.mimeType || 'image/png',
                mode: aiMode,
                apiKey: localStorage.getItem('iad_v2_gemini_key') || ''
            }, store.state);

            let meta = res.source === 'gemini'
                ? `Gemini (${res.model})`
                : 'Motor Analítico Local Instantâneo';
            if (res.fallbackReason) {
                meta += ` • Fallback automático (${res.fallbackReason})`;
            }

            chatMessages.push({
                role: 'ai',
                text: res.text,
                meta
            });
        } finally {
            isAsking = false;
            renderAIAssistant(container);
        }
    };

    container.querySelectorAll('[data-ai-quick]').forEach(btn => {
        btn.addEventListener('click', () => submitQuestion(btn.dataset.aiQuick));
    });

    container.querySelector('#form-ai-chat')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = container.querySelector('#ai-prompt-input');
        const q = inp.value.trim();
        inp.value = '';
        submitQuestion(q);
    });
}
