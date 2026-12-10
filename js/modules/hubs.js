/**
 * Hubs Operacionais do Menu Lateral:
 * - Consultas (Salas do IAD, Órgãos & Servidores IAD, E-mails em Lote, Catálogo Telefônico UFJF)
 * - Secretaria (Empréstimos & Termos, Reuniões, Bolsistas Autorizados, Interrupções Prediais, Configurações & Semestres)
 */

import { store } from '../services/store.js';
import { renderRoomsAndKeys, renderOrganogramView, renderEmployeesView, renderPhoneCatalog, renderScholars } from './academic-people.js';
import { renderLoans, renderInterruptions } from './operations.js';
import { renderMeetings } from './meetings.js';
import { renderSettings } from './settings-ai.js';
import { IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import { escapeHTML, normalizeStr, showToast } from '../utils/dom.js';

let consultasTab = 'salas-chaves';
let secretariaTab = 'emprestimos';

export function renderConsultasHub(container, options = {}) {
    if (options.tab) consultasTab = options.tab;

    const tabs = [
        { id: 'salas-chaves', label: 'Salas do IAD', icon: 'fa-door-open' },
        { id: 'orgaos-pessoas', label: 'Organograma IAD', icon: 'fa-sitemap' },
        { id: 'servidores', label: 'Servidores', icon: 'fa-users' },
        { id: 'emails', label: 'E-mails em Lote', icon: 'fa-envelopes-bulk' },
        { id: 'catalogo', label: 'Catálogo Telefônico UFJF', icon: 'fa-address-book' }
    ];

    container.innerHTML = `
        <div class="hub-tabs-bar mb-lg">
            ${tabs.map(t => `
                <button type="button" class="tab-pill ${consultasTab === t.id ? 'active' : ''}" data-con-tab="${t.id}">
                    <i class="fa-solid ${t.icon}"></i> ${escapeHTML(t.label)}
                </button>
            `).join('')}
        </div>
        <div id="consultas-hub-body"></div>
    `;

    container.querySelectorAll('[data-con-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            consultasTab = btn.dataset.conTab;
            renderConsultasHub(container, { ...options, tab: consultasTab });
        });
    });

    const body = container.querySelector('#consultas-hub-body');
    if (consultasTab === 'salas-chaves') renderRoomsAndKeys(body);
    else if (consultasTab === 'orgaos-pessoas') renderOrganogramView(body, { onNavigate: options.onNavigate });
    else if (consultasTab === 'servidores') renderEmployeesView(body);
    else if (consultasTab === 'emails') renderBatchEmailsView(body);
    else renderPhoneCatalog(body);
}

function renderBatchEmailsView(container) {
    const employees = (store.state.employees || []).filter(e => e.active !== false && e.email);
    const organs = (store.state.organs || []).filter(o => o.active !== false && o.email);

    let roleFilter = 'ALL';
    let deptFilter = 'ALL';

    const renderList = () => {
        const filteredEmp = employees.filter(e => {
            if (roleFilter !== 'ALL' && normalizeStr(e.role) !== normalizeStr(roleFilter)) return false;
            if (deptFilter !== 'ALL' && normalizeStr(e.department || '') !== normalizeStr(deptFilter)) return false;
            return true;
        });
        const emails = filteredEmp.map(e => e.email.trim());

        container.innerHTML = `
            <div class="view-header">
                <div>
                    <span class="eyebrow-tag"><i class="fa-solid fa-envelopes-bulk"></i> Comunicação Institucional</span>
                    <h1>E-mails em Lote (IAD)</h1>
                    <p class="subtitle">Filtre servidores por categoria ou departamento para copiar destinatários ou abrir rascunho no Gmail.</p>
                </div>
                <div class="header-actions">
                    <button type="button" class="btn btn-secondary" id="em-copy-btn"><i class="fa-regular fa-copy"></i> Copiar (${emails.length})</button>
                    <button type="button" class="btn btn-primary" id="em-gmail-btn"><i class="fa-solid fa-paper-plane"></i> Abrir Rascunho Gmail (CCO)</button>
                </div>
            </div>

            <div class="card mb-md">
                <div class="card-body filter-bar">
                    <div class="filter-group">
                        <label>Categoria</label>
                        <select id="em-role-f" class="input">
                            <option value="ALL" ${roleFilter === 'ALL' ? 'selected' : ''}>Todos os Servidores (${employees.length})</option>
                            <option value="DOCENTE" ${roleFilter === 'DOCENTE' ? 'selected' : ''}>Apenas Docentes</option>
                            <option value="TAE" ${roleFilter === 'TAE' ? 'selected' : ''}>Apenas TAEs</option>
                            <option value="TERCEIRIZADO" ${roleFilter === 'TERCEIRIZADO' ? 'selected' : ''}>Terceirizados</option>
                        </select>
                    </div>
                    <div class="filter-group">
                        <label>Departamento / Lotação</label>
                        <select id="em-dept-f" class="input">
                            <option value="ALL">Todos os Departamentos</option>
                            ${IAD_DEPARTMENTS.map(d => `<option value="${escapeHTML(d)}" ${deptFilter === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                        </select>
                    </div>
                </div>
            </div>

            <div class="card mb-md">
                <div class="card-header"><h3>Destinatários Selecionados (${emails.length})</h3></div>
                <div class="card-body">
                    <textarea class="input mono-area" rows="4" readonly>${escapeHTML(emails.join('; '))}</textarea>
                    ${emails.length === 0 ? '<p class="text-xs text-muted mt-xs">Cadastre ou sincronize servidores com e-mail na aba "Servidores" para preencher esta lista.</p>' : ''}
                </div>
            </div>

            ${organs.length > 0 ? `
            <div class="card">
                <div class="card-header"><h3>E-mails Institucionais dos Órgãos (${organs.length})</h3></div>
                <div class="card-body table-wrap">
                    <table class="data-table">
                        <thead><tr><th>Órgão</th><th>Tipo</th><th>E-mail</th></tr></thead>
                        <tbody>
                            ${organs.map(o => `
                                <tr>
                                    <td><strong>${escapeHTML(o.name)}</strong></td>
                                    <td><span class="badge badge-neutral">${escapeHTML(o.organ_type)}</span></td>
                                    <td><button type="button" class="btn btn-xs btn-ghost mono-text" data-copy-one="${escapeHTML(o.email)}"><i class="fa-regular fa-copy"></i> ${escapeHTML(o.email)}</button></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>` : ''}
        `;

        container.querySelector('#em-role-f')?.addEventListener('change', (e) => { roleFilter = e.target.value; renderList(); });
        container.querySelector('#em-dept-f')?.addEventListener('change', (e) => { deptFilter = e.target.value; renderList(); });

        container.querySelector('#em-copy-btn')?.addEventListener('click', async () => {
            if (!emails.length) return showToast('Nenhum e-mail selecionado para copiar.', 'warning');
            await navigator.clipboard.writeText(emails.join('; '));
            showToast(`${emails.length} e-mail(s) copiados!`, 'success');
        });

        container.querySelector('#em-gmail-btn')?.addEventListener('click', () => {
            if (!emails.length) return showToast('Nenhum e-mail selecionado.', 'warning');
            const url = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${encodeURIComponent(emails.join(','))}`;
            window.open(url, '_blank');
        });

        container.querySelectorAll('[data-copy-one]').forEach(btn => {
            btn.addEventListener('click', async () => {
                await navigator.clipboard.writeText(btn.dataset.copyOne);
                showToast(`Copiado: ${btn.dataset.copyOne}`, 'success');
            });
        });
    };

    renderList();
}

export function renderSecretariaHub(container, options = {}) {
    if (options.tab) secretariaTab = options.tab;

    const tabs = [
        { id: 'emprestimos', label: 'Empréstimos & Termos', icon: 'fa-handshake' },
        { id: 'reunioes', label: 'Reuniões: Convocações → Atas', icon: 'fa-file-signature' },
        { id: 'bolsistas', label: 'Bolsistas Autorizados', icon: 'fa-key' },
        { id: 'interrupcoes', label: 'Interrupções Prediais', icon: 'fa-bolt' },
        { id: 'configuracoes', label: 'Configurações & Semestres', icon: 'fa-sliders' }
    ];

    container.innerHTML = `
        <div class="hub-tabs-bar mb-lg">
            ${tabs.map(t => `
                <button type="button" class="tab-pill ${secretariaTab === t.id ? 'active' : ''}" data-sec-tab="${t.id}">
                    <i class="fa-solid ${t.icon}"></i> ${escapeHTML(t.label)}
                </button>
            `).join('')}
        </div>
        <div id="secretaria-hub-body"></div>
    `;

    container.querySelectorAll('[data-sec-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            secretariaTab = btn.dataset.secTab;
            renderSecretariaHub(container, { ...options, tab: secretariaTab, preselectOrganId: null });
        });
    });

    const body = container.querySelector('#secretaria-hub-body');
    if (secretariaTab === 'emprestimos') renderLoans(body, options);
    else if (secretariaTab === 'reunioes') renderMeetings(body, options);
    else if (secretariaTab === 'bolsistas') renderScholars(body);
    else if (secretariaTab === 'interrupcoes') renderInterruptions(body);
    else renderSettings(body);
}
