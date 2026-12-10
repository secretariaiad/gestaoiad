/**
 * Acadêmico, Espaços & Pessoas:
 * - Estágios (com OCR Tesseract.js)
 * - Bolsistas Autorizados
 * - Salas e Espaços do IAD
 * - Organograma Institucional IAD, Servidores & E-mails em Lote
 * - Catálogo Telefônico Público UFJF/IAD
 */

import { store } from '../services/store.js';
import { IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import {
    buildOrganTree,
    buildUpdatedOrganMeta,
    flattenOrganTree,
    getDescendantIds,
    getOrganMeta,
    normalizeMemberCategory,
    resolveOrganRecipients
} from '../utils/organs-tree.js';
import { escapeHTML, formatDateBR, formatDateTimeBR, generateId, normalizeStr, sanitizeUrl, showToast } from '../utils/dom.js';

// ============================================================================
// 1. ESTÁGIOS + OCR (Tesseract.js)
// ============================================================================
let internTab = 'ativo';
let tesseractPromise = null;

function ensureTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => {
            tesseractPromise = null;
            reject(new Error('Não foi possível carregar Tesseract.js'));
        };
        document.head.appendChild(s);
    });
    return tesseractPromise;
}

export function renderInternships(container) {
    const all = store.state.internships || [];
    const list = all.filter(i => (internTab === 'ativo' ? i.status === 'ativo' : i.status === 'concluido'));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-graduation-cap"></i> Registros Acadêmicos</span>
                <h1>Estágios & Homologações</h1>
                <p class="subtitle">Cadastre estágios com leitura automática por OCR (imagem de termo) e links diretos para o SEI.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-primary" id="btn-new-intern"><i class="fa-solid fa-plus"></i> Novo Estágio (OCR)</button>
            </div>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${internTab === 'ativo' ? 'active' : ''}" data-itab="ativo">Em Andamento (${all.filter(i => i.status === 'ativo').length})</button>
            <button class="tab-pill ${internTab === 'concluido' ? 'active' : ''}" data-itab="concluido">Histórico Concluído (${all.filter(i => i.status === 'concluido').length})</button>
        </div>

        <div class="card"><div class="card-body table-wrap">
            ${list.length === 0 ? '<p class="empty-muted p-lg">Nenhum estágio nesta aba.</p>' : `
            <table class="data-table">
                <thead><tr><th>Estagiário</th><th>Matrícula</th><th>Curso</th><th>Disciplina</th><th>SEI</th><th>Ações</th></tr></thead>
                <tbody>
                    ${list.map(i => {
                        const seiUrl = sanitizeUrl(i.process_sei);
                        return `
                            <tr>
                                <td><strong>${escapeHTML(i.student_name)}</strong></td>
                                <td>${escapeHTML(i.matricula || '—')}</td>
                                <td>${escapeHTML(i.course || '—')}</td>
                                <td>${escapeHTML(i.subject || '—')}</td>
                                <td>${seiUrl ? `<a href="${escapeHTML(seiUrl)}" target="_blank" rel="noopener" class="badge badge-info">SEI</a>` : escapeHTML(i.process_sei || '—')}</td>
                                <td class="nowrap">
                                    <button class="btn-icon" data-int-copy="${escapeHTML(i.id)}" title="Copiar Especificação"><i class="fa-regular fa-copy"></i></button>
                                    ${i.status === 'ativo' ? `<button class="btn-icon text-success" data-int-done="${escapeHTML(i.id)}" title="Concluir Estágio"><i class="fa-solid fa-check"></i></button>` : ''}
                                    <button class="btn-icon" data-int-edit="${escapeHTML(i.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                                    <button class="btn-icon text-danger" data-int-del="${escapeHTML(i.id)}" title="Cancelar"><i class="fa-solid fa-trash"></i></button>
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    container.querySelectorAll('[data-itab]').forEach(b => b.addEventListener('click', () => { internTab = b.dataset.itab; renderInternships(container); }));
    container.querySelector('#btn-new-intern').addEventListener('click', () => openInternshipModal(null, () => renderInternships(container)));
    container.querySelectorAll('[data-int-edit]').forEach(b => b.addEventListener('click', () => {
        const item = all.find(x => x.id === b.dataset.intEdit);
        if (item) openInternshipModal(item, () => renderInternships(container));
    }));
    container.querySelectorAll('[data-int-copy]').forEach(b => b.addEventListener('click', async () => {
        const i = all.find(x => x.id === b.dataset.intCopy);
        if (!i) return;
        await navigator.clipboard.writeText(`Homologação de Estágio - ${i.student_name} - ${i.matricula} - ${i.course}`);
        showToast('Especificação copiada!', 'success');
    }));
    container.querySelectorAll('[data-int-done]').forEach(b => b.addEventListener('click', async () => {
        const i = all.find(x => x.id === b.dataset.intDone);
        if (!i || !confirm('Marcar estágio como concluído?')) return;
        await store.upsertRecord('v2_internships', 'internships', { ...i, status: 'concluido', updated_at: new Date().toISOString() });
        showToast('Estágio concluído!', 'success');
        renderInternships(container);
    }));
    container.querySelectorAll('[data-int-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Cancelar este registro de estágio?')) return;
        await store.softDeleteRecord('v2_internships', 'internships', b.dataset.intDel, { status: 'cancelado' });
        renderInternships(container);
    }));
}

function openInternshipModal(existing, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header"><h3><i class="fa-solid fa-graduation-cap"></i> ${existing ? 'Editar Estágio' : 'Novo Estágio (com OCR)'}</h3><button class="btn-icon" id="in-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-intern" class="modal-body form-stack">
                <div class="info-note">
                    <strong>Leitura Automática (OCR):</strong> Envie uma imagem do termo para preencher os campos automaticamente.
                    <input type="file" id="in-ocr-file" accept="image/*" class="input mt-xs">
                    <div id="in-ocr-status" class="text-xs text-muted mt-xs"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Nome do Estagiário *</label><input type="text" id="in-name" class="input" value="${escapeHTML(existing?.student_name || '')}" required></div>
                    <div class="form-group"><label>Matrícula *</label><input type="text" id="in-mat" class="input" value="${escapeHTML(existing?.matricula || '')}" required></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Curso *</label><input type="text" id="in-course" class="input" value="${escapeHTML(existing?.course || '')}" required></div>
                    <div class="form-group"><label>Disciplina</label><input type="text" id="in-subj" class="input" value="${escapeHTML(existing?.subject || '')}"></div>
                </div>
                <div class="form-group"><label>Link / Nº SEI</label><input type="text" id="in-sei" class="input" value="${escapeHTML(existing?.process_sei || '')}"></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="in-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Estágio</button></div>
            </form>
        </div></div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#in-close').addEventListener('click', close);
    modalRoot.querySelector('#in-cancel').addEventListener('click', close);

    modalRoot.querySelector('#in-ocr-file').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const st = modalRoot.querySelector('#in-ocr-status');
        st.textContent = 'Carregando motor OCR...';
        try {
            await ensureTesseract();
            const res = await window.Tesseract.recognize(file, 'por', {
                logger: m => { if (m.status === 'recognizing text') st.textContent = `Lendo imagem: ${Math.round(m.progress * 100)}%`; }
            });
            const text = res?.data?.text || '';
            const nameMatch = text.match(/(?:estudante\s*[-–]\s*estagi[áa]rio(?:\(a\))?|nome(?:\s+completo)?)\s*[:.-]?\s*([^\n]+)/i);
            const matMatch = text.match(/(?:m[áa]tr[íi]cula|r\.?a\.?)[^\n\d]{0,30}(\d{5,}[A-Z0-9-]*)/i);
            const courseMatch = text.match(/(?:curso)\s*[:.-]?\s*([^\n]+)/i);
            if (nameMatch?.[1]) modalRoot.querySelector('#in-name').value = nameMatch[1].split(/cpf|matr|curso/i)[0].trim();
            if (matMatch?.[1]) modalRoot.querySelector('#in-mat').value = matMatch[1].trim();
            if (courseMatch?.[1]) modalRoot.querySelector('#in-course').value = courseMatch[1].split(/modalidade|matr/i)[0].trim();
            st.textContent = 'OCR concluído! Revise os campos antes de salvar.';
        } catch (err) {
            st.textContent = `Falha no OCR: ${err.message}`;
        }
    });

    modalRoot.querySelector('#form-v2-intern').addEventListener('submit', async (e) => {
        e.preventDefault();
        const rec = {
            id: existing?.id || generateId('intn'),
            student_name: modalRoot.querySelector('#in-name').value.trim(),
            matricula: modalRoot.querySelector('#in-mat').value.trim(),
            course: modalRoot.querySelector('#in-course').value.trim(),
            subject: modalRoot.querySelector('#in-subj').value.trim(),
            process_sei: modalRoot.querySelector('#in-sei').value.trim(),
            status: existing?.status || 'ativo',
            created_at: existing?.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_internships', 'internships', rec);
        showToast('Estágio salvo!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 2. BOLSISTAS AUTORIZADOS
// ============================================================================
let scholarTab = 'ativo';
let scholarSearch = '';

export function renderScholars(container) {
    const all = store.state.scholars || [];
    const filtered = all
        .filter(s => s.status === scholarTab)
        .filter(s => !scholarSearch || normalizeStr(`${s.name} ${s.matricula} ${s.advisor}`).includes(normalizeStr(scholarSearch)));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-key"></i> Autorização de Acesso</span>
                <h1>Bolsistas Autorizados</h1>
                <p class="subtitle">Controle de discentes autorizados a retirar chaves de laboratórios e salas.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-primary" id="btn-new-scholar"><i class="fa-solid fa-user-plus"></i> Cadastrar Bolsista</button>
            </div>
        </div>

        <div class="card mb-md"><div class="card-body filter-bar">
            <div class="tabs-bar">
                <button class="tab-pill ${scholarTab === 'ativo' ? 'active' : ''}" data-stab="ativo">Ativos (${all.filter(s => s.status === 'ativo').length})</button>
                <button class="tab-pill ${scholarTab === 'revogado' ? 'active' : ''}" data-stab="revogado">Revogados (${all.filter(s => s.status === 'revogado').length})</button>
            </div>
            <input type="search" id="sch-search" class="input" placeholder="Buscar bolsista, matrícula ou orientador..." value="${escapeHTML(scholarSearch)}" style="max-width:320px;">
        </div></div>

        <div class="card"><div class="card-body table-wrap">
            ${filtered.length === 0 ? '<p class="empty-muted p-lg">Nenhum bolsista encontrado.</p>' : `
            <table class="data-table">
                <thead><tr><th>Nome</th><th>Matrícula</th><th>Docente Autorizador</th><th>Lab / Sala</th><th>Vencimento</th><th>Ações</th></tr></thead>
                <tbody>
                    ${filtered.map(s => `
                        <tr>
                            <td><strong>${escapeHTML(s.name)}</strong></td>
                            <td>${escapeHTML(s.matricula || '—')}</td>
                            <td>${escapeHTML(s.advisor || '—')}</td>
                            <td>${escapeHTML(s.lab_room || '—')}</td>
                            <td>${s.expiration_date ? formatDateBR(s.expiration_date) : '—'}</td>
                            <td class="nowrap">
                                ${s.status === 'ativo' ? `<button class="btn btn-xs btn-ghost text-danger" data-sch-rev="${escapeHTML(s.id)}">Revogar</button>` : ''}
                                <button class="btn-icon" data-sch-edit="${escapeHTML(s.id)}"><i class="fa-solid fa-pen"></i></button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    container.querySelectorAll('[data-stab]').forEach(b => b.addEventListener('click', () => { scholarTab = b.dataset.stab; renderScholars(container); }));
    container.querySelector('#sch-search').addEventListener('input', (e) => {
        scholarSearch = e.target.value;
        renderScholars(container);
        const again = container.querySelector('#sch-search');
        again?.focus();
        again?.setSelectionRange(scholarSearch.length, scholarSearch.length);
    });
    container.querySelector('#btn-new-scholar').addEventListener('click', () => openScholarModal(null, () => renderScholars(container)));
    container.querySelectorAll('[data-sch-edit]').forEach(b => b.addEventListener('click', () => {
        const s = all.find(x => x.id === b.dataset.schEdit);
        if (s) openScholarModal(s, () => renderScholars(container));
    }));
    container.querySelectorAll('[data-sch-rev]').forEach(b => b.addEventListener('click', async () => {
        const s = all.find(x => x.id === b.dataset.schRev);
        if (!s || !confirm(`Revogar autorização de ${s.name}?`)) return;
        await store.upsertRecord('v2_scholars', 'scholars', { ...s, status: 'revogado', updated_at: new Date().toISOString() });
        showToast('Autorização revogada.', 'info');
        renderScholars(container);
    }));
}

function openScholarModal(existing, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header"><h3>${existing ? 'Editar Bolsista' : 'Cadastrar Bolsista Autorizado'}</h3><button class="btn-icon" id="sc-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-sch" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group"><label>Nome Completo *</label><input type="text" id="sc-name" class="input" value="${escapeHTML(existing?.name || '')}" required></div>
                    <div class="form-group"><label>Matrícula</label><input type="text" id="sc-mat" class="input" value="${escapeHTML(existing?.matricula || '')}"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Docente Autorizador</label><input type="text" id="sc-adv" class="input" value="${escapeHTML(existing?.advisor || '')}"></div>
                    <div class="form-group"><label>Sala / Laboratório</label><input type="text" id="sc-lab" class="input" value="${escapeHTML(existing?.lab_room || '')}"></div>
                </div>
                <div class="form-group"><label>Validade da Autorização</label><input type="date" id="sc-exp" class="input" value="${escapeHTML(existing?.expiration_date || '')}"></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="sc-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#sc-close').addEventListener('click', close);
    modalRoot.querySelector('#sc-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-sch').addEventListener('submit', async (e) => {
        e.preventDefault();
        const rec = {
            id: existing?.id || generateId('sch'),
            name: modalRoot.querySelector('#sc-name').value.trim(),
            matricula: modalRoot.querySelector('#sc-mat').value.trim(),
            advisor: modalRoot.querySelector('#sc-adv').value.trim(),
            lab_room: modalRoot.querySelector('#sc-lab').value.trim(),
            expiration_date: modalRoot.querySelector('#sc-exp').value || null,
            secretary_name: store.state.sessionUser?.nome || 'Secretaria',
            status: existing?.status || 'ativo',
            created_at: existing?.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_scholars', 'scholars', rec);
        showToast('Bolsista salvo!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 3. SALAS E ESPAÇOS DO IAD
// ============================================================================
let roomsSearch = '';
let roomsOnlyReservable = false;

export function renderRoomsAndKeys(container) {
    const rooms = (store.state.rooms || [])
        .filter(r => r.active !== false)
        .filter(r => !roomsOnlyReservable || r.reservavel)
        .filter(r => !roomsSearch || normalizeStr(`${r.code} ${r.old_name} ${r.location} ${r.category}`).includes(normalizeStr(roomsSearch)));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-door-open"></i> Mapeamento Completo</span>
                <h1>Salas e Espaços do IAD</h1>
                <p class="subtitle">Consulte todas as salas, espaços e permissões de reserva do Instituto de Artes e Design.</p>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3>Catálogo de Salas do IAD (${rooms.length})</h3>
                <div class="flex-row gap-sm">
                    <label class="checkbox-inline"><input type="checkbox" id="rm-only-res" ${roomsOnlyReservable ? 'checked' : ''}><span>Apenas reserváveis</span></label>
                    <input type="search" id="rm-search" class="input" placeholder="Buscar código, antigo nome ou bloco..." value="${escapeHTML(roomsSearch)}" style="max-width:260px;">
                </div>
            </div>
            <div class="card-body table-wrap">
                <table class="data-table">
                    <thead><tr><th>Código</th><th>Nome / Antiga</th><th>Bloco / Categoria</th><th>Localização</th><th>Reservável</th></tr></thead>
                    <tbody>
                        ${rooms.map(r => `
                            <tr>
                                <td><span class="badge badge-charcoal">${escapeHTML(r.code)}</span></td>
                                <td><strong>${escapeHTML(r.old_name || r.code)}</strong></td>
                                <td>${escapeHTML(r.block)} • <span class="text-xs text-muted">${escapeHTML(r.category)}</span></td>
                                <td class="text-sm">${escapeHTML(r.location || '—')}</td>
                                <td>
                                    <button class="btn btn-xs ${r.reservavel ? 'btn-secondary' : 'btn-ghost'}" data-toggle-res="${escapeHTML(r.code)}">
                                        ${r.reservavel ? 'Sim' : 'Não'}
                                    </button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    container.querySelector('#rm-search').addEventListener('input', (e) => {
        roomsSearch = e.target.value;
        renderRoomsAndKeys(container);
        const again = container.querySelector('#rm-search');
        again?.focus();
        again?.setSelectionRange(roomsSearch.length, roomsSearch.length);
    });
    container.querySelector('#rm-only-res').addEventListener('change', (e) => { roomsOnlyReservable = e.target.checked; renderRoomsAndKeys(container); });

    container.querySelectorAll('[data-toggle-res]').forEach(b => b.addEventListener('click', async () => {
        const room = (store.state.rooms || []).find(r => r.code === b.dataset.toggleRes);
        if (!room) return;
        await store.upsertRecord('v2_rooms', 'rooms', { ...room, reservavel: !room.reservavel, updated_at: new Date().toISOString() }, 'code');
        renderRoomsAndKeys(container);
    }));
}

export const renderRoomsCatalog = renderRoomsAndKeys;

// ============================================================================
// 4. ORGANOGRAMA DO IAD & SERVIDORES CADASTRADOS
// ============================================================================
let empSearch = '';
let empRoleFilter = 'ALL';
let empDeptFilter = 'ALL';
let organViewMode = 'tree'; // 'tree' | 'list'
const collapsedOrganIds = new Set();

const ORGAN_TYPES = ['Direção', 'Conselho', 'Secretaria', 'Departamento', 'Colegiado', 'NDE', 'Outro'];

function getOrganTypeClass(organType) {
    switch (organType) {
        case 'Direção': return 'org-type-direcao';
        case 'Conselho': return 'org-type-conselho';
        case 'Secretaria': return 'org-type-secretaria';
        case 'Departamento': return 'org-type-departamento';
        case 'Colegiado': return 'org-type-colegiado';
        case 'NDE': return 'org-type-nde';
        default: return 'org-type-outro';
    }
}

function getOrganTypeBadgeClass(organType) {
    switch (organType) {
        case 'Direção': return 'badge-charcoal';
        case 'Conselho': return 'badge-danger';
        case 'Secretaria': return 'badge-orange';
        case 'Departamento': return 'badge-terracotta';
        case 'Colegiado': return 'badge-amber';
        case 'NDE': return 'badge-info';
        default: return 'badge-neutral';
    }
}

function renderOrganNodeCard(organ, { hasChildren = false, isCollapsed = false, depth = 0, listMode = false } = {}) {
    const meta = getOrganMeta(organ.id, store.state.settings);
    const { members } = resolveOrganRecipients([organ.id], store.state);
    const safeSei = sanitizeUrl(organ.sei_url);
    const lastEdited = meta.last_edited_at
        ? formatDateTimeBR(meta.last_edited_at)
        : (organ.updated_at ? formatDateTimeBR(organ.updated_at) : 'Sem edição registrada');
    const headDisplay = meta.head_name
        ? `${meta.head_name}${organ.head_role ? ` • ${organ.head_role}` : ''}`
        : (organ.head_role || 'Chefia / Coordenação não definida');

    return `
        <div class="org-node-card ${getOrganTypeClass(organ.organ_type)} ${listMode ? 'org-node-list-card' : ''}" data-organ-id="${escapeHTML(organ.id)}" ${listMode ? `style="margin-left:${Math.min(depth, 5) * 18}px;"` : ''}>
            <div class="org-node-head">
                <div class="flex-row gap-xs flex-wrap" style="min-width:0;">
                    ${listMode && depth > 0 ? '<span class="text-muted text-xs">↳</span>' : ''}
                    ${hasChildren ? `
                        <button type="button" class="org-collapse-btn" data-org-toggle="${escapeHTML(organ.id)}" title="${isCollapsed ? 'Expandir ramo' : 'Recolher ramo'}">
                            <i class="fa-solid ${isCollapsed ? 'fa-chevron-right' : 'fa-chevron-down'}"></i>
                        </button>
                    ` : ''}
                    <span class="badge ${getOrganTypeBadgeClass(organ.organ_type)}">${escapeHTML(organ.organ_type)}</span>
                    ${meta.portaria
                        ? `<span class="badge org-portaria-badge" title="Portaria vigente"><i class="fa-solid fa-file-signature"></i> ${escapeHTML(meta.portaria)}</span>`
                        : '<span class="badge badge-neutral">Sem portaria</span>'}
                </div>
                ${safeSei ? `<a href="${escapeHTML(safeSei)}" target="_blank" rel="noopener" class="text-xs nowrap">SEI ↗</a>` : ''}
            </div>

            <div class="org-node-title">${escapeHTML(organ.name)}</div>
            <div class="org-node-sub">
                ${escapeHTML(organ.department)}${organ.course ? ' • ' + escapeHTML(organ.course) : ''}
            </div>

            <div class="org-node-meta">
                <div><i class="fa-solid fa-user-tie"></i> <span>${escapeHTML(headDisplay)}</span></div>
                <div class="flex-row gap-xs flex-wrap">
                    <span class="badge badge-neutral"><i class="fa-solid fa-users"></i> ${members.length} membro(s)</span>
                    ${organ.email ? `<span class="mono-text text-xs text-muted org-node-email">${escapeHTML(organ.email)}</span>` : ''}
                </div>
                <div class="org-last-edit">
                    <i class="fa-regular fa-clock"></i> Última edição: ${escapeHTML(lastEdited)}
                </div>
            </div>

            <div class="org-node-actions">
                <button type="button" class="btn btn-xs btn-secondary" data-org-edit="${escapeHTML(organ.id)}" title="Editar unidade, portaria e membros">
                    <i class="fa-solid fa-pen"></i> Editar
                </button>
                <button type="button" class="btn btn-xs btn-secondary" data-org-add-child="${escapeHTML(organ.id)}" title="Adicionar sub-órgão vinculado">
                    <i class="fa-solid fa-plus"></i> Sub-órgão
                </button>
                <button type="button" class="btn btn-xs btn-primary" data-org-convoke="${escapeHTML(organ.id)}" title="Convocar reunião com membros em cópia">
                    <i class="fa-solid fa-envelope-open-text"></i> Convocar
                </button>
            </div>
        </div>
    `;
}

function renderSubtreeHtml(nodes = []) {
    if (!nodes.length) return '';
    return `
        <ul class="org-subtree-list">
            ${nodes.map(node => {
                const hasChildren = Array.isArray(node.children) && node.children.length > 0;
                const isCollapsed = collapsedOrganIds.has(node.id);
                return `
                    <li class="org-subtree-item">
                        ${renderOrganNodeCard(node, { hasChildren, isCollapsed })}
                        ${hasChildren && !isCollapsed ? renderSubtreeHtml(node.children) : ''}
                    </li>
                `;
            }).join('')}
        </ul>
    `;
}

function renderBranchColumn(node) {
    const grandKids = Array.isArray(node.children) ? node.children : [];
    const childHasKids = grandKids.length > 0;
    const childCollapsed = collapsedOrganIds.has(node.id);
    return `
        <div class="org-branch-col">
            ${renderOrganNodeCard(node, { hasChildren: childHasKids, isCollapsed: childCollapsed })}
            ${childHasKids && !childCollapsed ? renderSubtreeHtml(grandKids) : ''}
        </div>
    `;
}

function renderExecutiveTiers(parentNode) {
    const children = Array.isArray(parentNode.children) ? parentNode.children : [];
    const execChildren = children.filter(c => c.organ_type === 'Direção');
    const otherSupport = children.filter(c => c.organ_type !== 'Departamento' && c.organ_type !== 'Direção');
    const deptChildren = children.filter(c => c.organ_type === 'Departamento');

    return `
        <div class="org-root-connector-down"></div>
        ${otherSupport.length > 0 ? `
            <div class="org-tier-wrap">
                <div class="org-tier-label"><i class="fa-solid fa-building-user"></i> ${parentNode.organ_type === 'Conselho' ? 'Órgãos Vinculados ao Conselho' : 'Secretarias e Unidades de Apoio'}</div>
                <div class="org-support-grid">
                    ${otherSupport.map(renderBranchColumn).join('')}
                </div>
            </div>
        ` : ''}
        ${execChildren.map(execNode => {
            const execKids = Array.isArray(execNode.children) ? execNode.children : [];
            const execHasKids = execKids.length > 0;
            const execCollapsed = collapsedOrganIds.has(execNode.id);
            return `
                <div class="org-root-node-wrap">
                    ${renderOrganNodeCard(execNode, { hasChildren: execHasKids, isCollapsed: execCollapsed })}
                </div>
                ${execHasKids && !execCollapsed ? renderExecutiveTiers(execNode) : ''}
            `;
        }).join('')}
        ${deptChildren.length > 0 ? `
            <div class="org-tier-wrap">
                <div class="org-tier-label"><i class="fa-solid fa-layer-group"></i> Departamentos Acadêmicos, Colegiados e NDEs</div>
                <div class="org-dept-grid">
                    ${deptChildren.map(renderBranchColumn).join('')}
                </div>
            </div>
        ` : ''}
    `;
}

function renderRootOrganTreeHtml(tree = []) {
    if (!tree.length) {
        return '<p class="empty-muted p-lg">Nenhuma unidade cadastrada no organograma.</p>';
    }

    return tree.map(root => {
        const children = Array.isArray(root.children) ? root.children : [];
        const hasChildren = children.length > 0;
        const isCollapsed = collapsedOrganIds.has(root.id);

        return `
            <div class="org-root-section">
                <div class="org-root-node-wrap">
                    ${renderOrganNodeCard(root, { hasChildren, isCollapsed })}
                </div>
                ${hasChildren && !isCollapsed ? renderExecutiveTiers(root) : ''}
            </div>
        `;
    }).join('');
}

export function renderOrganogramView(container, options = {}) {
    const activeOrgans = (store.state.organs || []).filter(o => o && o.active !== false);
    const organTree = buildOrganTree(activeOrgans);
    const flatOrgans = flattenOrganTree(organTree);

    const dispatchNavigate = (route, params = {}) => {
        if (typeof options.onNavigate === 'function') {
            options.onNavigate(route, params);
        } else if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('iad-v2-navigate', { detail: { route, params } }));
        }
    };

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-sitemap"></i> Estrutura Institucional IAD</span>
                <h1>Organograma Institucional do IAD</h1>
                <p class="subtitle">Hierarquia editável (Conselho de Unidade, Direção, Secretarias, DMU, DAD, DAV, Colegiados e NDEs) integrada às convocações.</p>
            </div>
            <div class="header-actions">
                <button type="button" class="btn btn-primary" id="btn-new-organ"><i class="fa-solid fa-plus"></i> Nova Unidade no Organograma</button>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-diagram-project"></i> Estrutura Hierárquica (${activeOrgans.length} unidades)</h3>
                <div class="flex-row gap-sm flex-wrap">
                    <div class="segmented-control" role="group" aria-label="Modo de visualização do organograma">
                        <button type="button" class="seg-btn ${organViewMode === 'tree' ? 'active' : ''}" data-org-view="tree"><i class="fa-solid fa-sitemap"></i> Organograma</button>
                        <button type="button" class="seg-btn ${organViewMode === 'list' ? 'active' : ''}" data-org-view="list"><i class="fa-solid fa-list"></i> Lista</button>
                    </div>
                    ${organViewMode === 'tree' ? `
                        <button type="button" class="btn btn-sm btn-secondary" id="btn-org-expand-all"><i class="fa-solid fa-angles-down"></i> Expandir</button>
                        <button type="button" class="btn btn-sm btn-secondary" id="btn-org-collapse-all"><i class="fa-solid fa-angles-up"></i> Recolher ramos</button>
                    ` : ''}
                </div>
            </div>
            <div class="card-body organogram-canvas">
                ${organViewMode === 'tree'
                    ? renderRootOrganTreeHtml(organTree)
                    : `<div class="org-list-stack">
                        ${flatOrgans.map(({ organ, depth }) => renderOrganNodeCard(organ, {
                            hasChildren: false,
                            depth,
                            listMode: true
                        })).join('')}
                    </div>`
                }
            </div>
        </div>
    `;

    container.querySelectorAll('[data-org-view]').forEach(btn => {
        btn.addEventListener('click', () => {
            organViewMode = btn.dataset.orgView;
            renderOrganogramView(container, options);
        });
    });

    container.querySelector('#btn-org-expand-all')?.addEventListener('click', () => {
        collapsedOrganIds.clear();
        renderOrganogramView(container, options);
    });

    container.querySelector('#btn-org-collapse-all')?.addEventListener('click', () => {
        activeOrgans.forEach(o => {
            if (o.parent_id) collapsedOrganIds.add(o.id);
        });
        renderOrganogramView(container, options);
    });

    container.querySelectorAll('[data-org-toggle]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.orgToggle;
            if (collapsedOrganIds.has(id)) collapsedOrganIds.delete(id);
            else collapsedOrganIds.add(id);
            renderOrganogramView(container, options);
        });
    });

    container.querySelector('#btn-new-organ')?.addEventListener('click', () => {
        openOrganModal(null, null, () => renderOrganogramView(container, options));
    });

    container.querySelectorAll('[data-org-edit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const organ = activeOrgans.find(o => o.id === btn.dataset.orgEdit);
            if (organ) openOrganModal(organ, null, () => renderOrganogramView(container, options));
        });
    });

    container.querySelectorAll('[data-org-add-child]').forEach(btn => {
        btn.addEventListener('click', () => {
            const parentId = btn.dataset.orgAddChild;
            collapsedOrganIds.delete(parentId);
            openOrganModal(null, parentId, () => renderOrganogramView(container, options));
        });
    });

    container.querySelectorAll('[data-org-convoke]').forEach(btn => {
        btn.addEventListener('click', () => {
            dispatchNavigate('reunioes', { preselectOrganId: btn.dataset.orgConvoke });
        });
    });
}

export const renderOrgansAndPeople = renderOrganogramView;

export function renderEmployeesView(container) {
    const allActive = (store.state.employees || []).filter(e => e && e.active !== false);
    const deptOptions = [...new Set([
        ...IAD_DEPARTMENTS,
        ...allActive.map(e => String(e.department || '').trim()).filter(Boolean)
    ])].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    const employees = allActive.filter(e => {
        if (empRoleFilter !== 'ALL' && normalizeStr(e.role) !== normalizeStr(empRoleFilter)) return false;
        if (empDeptFilter !== 'ALL' && normalizeStr(e.department || '') !== normalizeStr(empDeptFilter)) return false;
        if (empSearch) {
            const hay = `${e.name} ${e.department} ${e.cargo} ${e.email} ${e.phone} ${e.registration}`;
            if (!normalizeStr(hay).includes(normalizeStr(empSearch))) return false;
        }
        return true;
    });

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-users"></i> Corpo Docente, TAEs & Equipe</span>
                <h1>Servidores Cadastrados</h1>
                <p class="subtitle">Consulte e gerencie docentes, TAEs e terceirizados do IAD integrados às convocações, atas e e-mails em lote.</p>
            </div>
            <div class="header-actions">
                <button type="button" class="btn btn-secondary" id="btn-copy-docentes"><i class="fa-solid fa-at"></i> E-mails Docentes</button>
                <button type="button" class="btn btn-secondary" id="btn-copy-taes"><i class="fa-solid fa-at"></i> E-mails TAEs</button>
                <button type="button" class="btn btn-secondary" id="btn-copy-all-mails"><i class="fa-solid fa-envelopes-bulk"></i> Todos E-mails</button>
                <button type="button" class="btn btn-secondary" id="btn-sync-legacy-emp"><i class="fa-solid fa-arrows-rotate"></i> Sincronizar do Sistema Atual</button>
                <button type="button" class="btn btn-primary" id="btn-new-emp"><i class="fa-solid fa-user-plus"></i> Novo Servidor</button>
            </div>
        </div>

        ${store.state.employeesFromLegacy ? `
            <div class="banner-alert banner-info mb-md">
                <i class="fa-solid fa-database"></i>
                <div style="flex:1;">
                    <strong>Dados exibidos em leitura do Sistema Atual (v1):</strong> A tabela <code>v2_employees</code> ainda não possui registros salvos. Salve uma cópia independente para editar ou gerenciar livremente na v2.0.
                </div>
                <button type="button" class="btn btn-sm btn-primary" id="btn-banner-sync-legacy"><i class="fa-solid fa-cloud-arrow-down"></i> Salvar cópia na v2.0</button>
            </div>
        ` : ''}

        <div class="card mb-md">
            <div class="card-body filter-bar">
                <div class="filter-group" style="flex:1;min-width:220px;">
                    <label>Buscar servidor</label>
                    <input type="search" id="emp-search" class="input" placeholder="Nome, e-mail, cargo, departamento..." value="${escapeHTML(empSearch)}">
                </div>
                <div class="filter-group">
                    <label>Categoria</label>
                    <select id="emp-role-filter" class="input">
                        <option value="ALL" ${empRoleFilter === 'ALL' ? 'selected' : ''}>Todos (${allActive.length})</option>
                        <option value="DOCENTE" ${empRoleFilter === 'DOCENTE' ? 'selected' : ''}>DOCENTE (${allActive.filter(e => normalizeStr(e.role) === 'docente').length})</option>
                        <option value="TAE" ${empRoleFilter === 'TAE' ? 'selected' : ''}>TAE (${allActive.filter(e => normalizeStr(e.role) === 'tae').length})</option>
                        <option value="TERCEIRIZADO" ${empRoleFilter === 'TERCEIRIZADO' ? 'selected' : ''}>TERCEIRIZADO (${allActive.filter(e => normalizeStr(e.role) === 'terceirizado').length})</option>
                    </select>
                </div>
                <div class="filter-group">
                    <label>Departamento / Lotação</label>
                    <select id="emp-dept-filter" class="input">
                        <option value="ALL">Todos os Departamentos</option>
                        ${deptOptions.map(d => `<option value="${escapeHTML(d)}" ${empDeptFilter === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                    </select>
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-address-card"></i> Lista de Servidores (${employees.length})</h3>
            </div>
            <div class="card-body table-wrap">
                ${employees.length === 0 ? '<p class="empty-muted p-lg">Nenhum servidor encontrado com os filtros atuais. Clique em "Sincronizar do Sistema Atual" ou "+ Novo Servidor".</p>' : `
                <table class="data-table">
                    <thead><tr><th>Nome</th><th>Categoria</th><th>Cargo / Função</th><th>Departamento</th><th>E-mail</th><th>Ramal / Tel.</th><th>Ações</th></tr></thead>
                    <tbody>
                        ${employees.map(e => `
                            <tr>
                                <td><strong>${escapeHTML(e.name)}</strong>${e.registration ? `<div class="text-xs text-muted">SIAPE/Mat.: ${escapeHTML(e.registration)}</div>` : ''}</td>
                                <td><span class="badge ${e.role === 'DOCENTE' ? 'badge-amber' : (e.role === 'TAE' ? 'badge-charcoal' : 'badge-neutral')}">${escapeHTML(e.role)}</span></td>
                                <td>${escapeHTML(e.cargo || '—')}</td>
                                <td>${escapeHTML(e.department || '—')}</td>
                                <td>${e.email ? `<span class="mono-text text-xs">${escapeHTML(e.email)}</span>` : '—'}</td>
                                <td class="nowrap">${escapeHTML(e.phone || '—')}</td>
                                <td class="nowrap">
                                    <button type="button" class="btn-icon" data-emp-edit="${escapeHTML(e.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                                    <button type="button" class="btn-icon text-danger" data-emp-del="${escapeHTML(e.id)}" title="Inativar"><i class="fa-solid fa-trash"></i></button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>`}
            </div>
        </div>
    `;

    container.querySelector('#emp-search')?.addEventListener('input', (e) => {
        empSearch = e.target.value;
        renderEmployeesView(container);
        const again = container.querySelector('#emp-search');
        again?.focus();
        again?.setSelectionRange(empSearch.length, empSearch.length);
    });
    container.querySelector('#emp-role-filter')?.addEventListener('change', (e) => {
        empRoleFilter = e.target.value;
        renderEmployeesView(container);
    });
    container.querySelector('#emp-dept-filter')?.addEventListener('change', (e) => {
        empDeptFilter = e.target.value;
        renderEmployeesView(container);
    });

    container.querySelector('#btn-new-emp')?.addEventListener('click', () => openEmployeeModal(null, () => renderEmployeesView(container)));

    const runSyncLegacy = async (btn) => {
        if (btn) btn.disabled = true;
        const res = await store.importLegacyEmployeesToV2();
        if (btn) btn.disabled = false;
        if (!res.success) {
            showToast(res.message || 'Não foi possível sincronizar servidores do sistema atual.', 'warning');
            return;
        }
        if (res.imported > 0) {
            showToast(`${res.imported} servidor(es) importado(s) para a v2.0!`, 'success');
        } else {
            showToast('Todos os servidores do sistema atual já estão sincronizados na v2.0.', 'info');
        }
        renderEmployeesView(container);
    };

    container.querySelector('#btn-sync-legacy-emp')?.addEventListener('click', (e) => runSyncLegacy(e.currentTarget));
    container.querySelector('#btn-banner-sync-legacy')?.addEventListener('click', (e) => runSyncLegacy(e.currentTarget));

    const copyRoleEmails = async (filterFn, label) => {
        const mails = (store.state.employees || []).filter(e => e.active !== false && e.email && filterFn(e)).map(e => e.email.trim());
        if (!mails.length) return showToast(`Nenhum e-mail encontrado para ${label}.`, 'warning');
        await navigator.clipboard.writeText(mails.join('; '));
        showToast(`${mails.length} e-mail(s) de ${label} copiados!`, 'success');
    };

    container.querySelector('#btn-copy-docentes')?.addEventListener('click', () => copyRoleEmails(e => normalizeStr(e.role) === 'docente', 'Docentes'));
    container.querySelector('#btn-copy-taes')?.addEventListener('click', () => copyRoleEmails(e => normalizeStr(e.role).includes('tae') || normalizeStr(e.role).includes('tecnico'), 'TAEs'));
    container.querySelector('#btn-copy-all-mails')?.addEventListener('click', () => copyRoleEmails(() => true, 'Todos'));

    container.querySelectorAll('[data-emp-edit]').forEach(b => b.addEventListener('click', () => {
        const emp = (store.state.employees || []).find(x => x.id === b.dataset.empEdit);
        if (emp) openEmployeeModal(emp, () => renderEmployeesView(container));
    }));
    container.querySelectorAll('[data-emp-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Inativar este servidor?')) return;
        if (store.state.employeesFromLegacy) {
            await store.importLegacyEmployeesToV2();
        }
        await store.softDeleteRecord('v2_employees', 'employees', b.dataset.empDel, { active: false });
        renderEmployeesView(container);
    }));
}

export function openOrganModal(existing = null, prefillParentId = null, onSaved = () => {}) {
    const allOrgans = (store.state.organs || []).filter(o => o && o.active !== false);
    const blockedParentIds = new Set();
    if (existing?.id) {
        blockedParentIds.add(existing.id);
        for (const descId of getDescendantIds(allOrgans, existing.id)) {
            blockedParentIds.add(descId);
        }
    }

    const parentOptions = flattenOrganTree(buildOrganTree(allOrgans))
        .filter(({ organ }) => !blockedParentIds.has(organ.id));

    const effectiveParentId = existing ? (existing.parent_id || '') : (prefillParentId || '');
    const parentOrgan = effectiveParentId ? allOrgans.find(o => o.id === effectiveParentId) : null;

    const suggestedType = existing?.organ_type || (
        parentOrgan?.organ_type === 'Colegiado' ? 'NDE'
            : (parentOrgan?.organ_type === 'Departamento' ? 'Colegiado'
                : (parentOrgan?.organ_type === 'Direção' ? 'Departamento' : 'Outro'))
    );

    const deptSuggestions = [...new Set([
        ...IAD_DEPARTMENTS,
        ...allOrgans.map(o => o.department).filter(Boolean),
        existing?.department || ''
    ].filter(Boolean))];

    const meta = existing ? getOrganMeta(existing.id, store.state.settings) : getOrganMeta('', {});
    let workingMembers = structuredClone(meta.members);
    const activeEmployees = (store.state.employees || [])
        .filter(e => e && e.active !== false)
        .slice()
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header">
                <h3><i class="fa-solid fa-sitemap"></i> ${existing ? 'Editar Unidade no Organograma' : 'Nova Unidade no Organograma'}</h3>
                <button type="button" class="btn-icon" id="org-close"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="form-v2-organ" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group" style="flex:2;">
                        <label>Nome do Órgão / Unidade *</label>
                        <input type="text" id="org-name" class="input" value="${escapeHTML(existing?.name || '')}" placeholder="Ex: NDE da Licenciatura em Artes Visuais" required>
                    </div>
                    <div class="form-group">
                        <label>Sigla</label>
                        <input type="text" id="org-short" class="input" value="${escapeHTML(existing?.short_name || '')}" placeholder="Ex: NDE Lic. AV">
                    </div>
                    <div class="form-group">
                        <label>Tipo *</label>
                        <select id="org-type" class="input" required>
                            ${ORGAN_TYPES.map(t => `<option value="${escapeHTML(t)}" ${suggestedType === t ? 'selected' : ''}>${escapeHTML(t)}</option>`).join('')}
                        </select>
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-group" style="flex:2;">
                        <label>Unidade Superior no Organograma (parent_id)</label>
                        <select id="org-parent" class="input">
                            <option value="">Raiz do Organograma (sem superior)</option>
                            ${parentOptions.map(({ organ, depth }) => `
                                <option value="${escapeHTML(organ.id)}" ${effectiveParentId === organ.id ? 'selected' : ''}>
                                    ${'— '.repeat(depth)}${escapeHTML(organ.name)}
                                </option>
                            `).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Ordem (sort_order)</label>
                        <input type="number" id="org-sort" class="input" value="${escapeHTML(String(existing?.sort_order ?? (parentOrgan ? Number(parentOrgan.sort_order ?? 100) + 1 : 100)))}" min="0" max="9999">
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-group">
                        <label>Departamento *</label>
                        <input type="text" id="org-dept" list="org-dept-datalist" class="input" value="${escapeHTML(existing?.department || parentOrgan?.department || 'Direção do IAD')}" required>
                        <datalist id="org-dept-datalist">
                            ${deptSuggestions.map(d => `<option value="${escapeHTML(d)}"></option>`).join('')}
                        </datalist>
                    </div>
                    <div class="form-group">
                        <label>Curso (opcional)</label>
                        <input type="text" id="org-course" class="input" value="${escapeHTML(existing?.course || parentOrgan?.course || '')}" placeholder="Ex: Licenciatura em Artes Visuais">
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-group">
                        <label>E-mail institucional (Para / To)</label>
                        <input type="email" id="org-email" class="input" value="${escapeHTML(existing?.email || '')}" placeholder="coord.curso@ufjf.br">
                    </div>
                    <div class="form-group">
                        <label>Link SEI</label>
                        <input type="text" id="org-sei" class="input" value="${escapeHTML(existing?.sei_url || '')}" placeholder="https://sei.ufjf.br/...">
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-group">
                        <label>Chefia / Coordenação (Nome)</label>
                        <input type="text" id="org-head-name" class="input" value="${escapeHTML(meta.head_name || '')}" placeholder="Ex: Prof.ª Maria Silva">
                    </div>
                    <div class="form-group">
                        <label>Cargo da Chefia / Coordenação</label>
                        <input type="text" id="org-head-role" class="input" value="${escapeHTML(existing?.head_role || '')}" placeholder="Ex: Coordenador(a) de Curso">
                    </div>
                    <div class="form-group" style="max-width:150px;">
                        <label>Gênero</label>
                        <select id="org-head-gender" class="input">
                            <option value="N" ${meta.head_gender === 'N' ? 'selected' : ''}>Neutro o(a)</option>
                            <option value="M" ${meta.head_gender === 'M' ? 'selected' : ''}>Masculino</option>
                            <option value="F" ${meta.head_gender === 'F' ? 'selected' : ''}>Feminino</option>
                        </select>
                    </div>
                </div>

                <div class="org-modal-section">
                    <div class="flex-between mb-xs">
                        <label><strong><i class="fa-solid fa-users"></i> Membros do Órgão (entrarão em cópia CC na convocação)</strong></label>
                    </div>

                    <div class="form-row mb-sm">
                        <div class="form-group" style="flex:2;">
                            <select id="org-emp-pick" class="input input-sm">
                                <option value="">Vincular servidor cadastrado em v2_employees...</option>
                                ${activeEmployees.map(e => `<option value="${escapeHTML(e.id)}">${escapeHTML(e.name)} — ${escapeHTML(e.role)}${e.email ? ` (${escapeHTML(e.email)})` : ''}</option>`).join('')}
                            </select>
                        </div>
                        <button type="button" class="btn btn-sm btn-secondary" id="org-emp-link-btn"><i class="fa-solid fa-link"></i> Vincular em 1 Clique</button>
                    </div>

                    <div class="org-inline-member-form mb-sm">
                        <input type="text" id="org-mem-name" class="input input-sm" placeholder="Nome do membro">
                        <input type="text" inputmode="email" id="org-mem-email" class="input input-sm" placeholder="E-mail (ex: nome@ufjf.br)">
                        <select id="org-mem-cat" class="input input-sm" style="max-width:130px;">
                            <option value="DOCENTE">DOCENTE</option>
                            <option value="TAE">TAE</option>
                            <option value="DISCENTE">DISCENTE</option>
                        </select>
                        <input type="text" id="org-mem-role" class="input input-sm" placeholder="Função (opcional)" style="max-width:140px;">
                        <button type="button" class="btn btn-sm btn-secondary" id="org-mem-add-btn"><i class="fa-solid fa-plus"></i> Adicionar</button>
                    </div>

                    <div id="org-members-list" class="org-members-list"></div>
                </div>

                <div class="org-modal-section org-portaria-box">
                    <div class="flex-between flex-wrap gap-xs mb-xs">
                        <strong><i class="fa-solid fa-file-signature"></i> Portaria de Alteração & Registro de Edição</strong>
                        <span class="text-xs text-muted">
                            Última edição: ${meta.last_edited_at ? escapeHTML(formatDateTimeBR(meta.last_edited_at)) : 'Ainda não editado'}${meta.last_edited_by ? ` (${escapeHTML(meta.last_edited_by)})` : ''}
                        </span>
                    </div>
                    ${meta.portaria ? `<div class="text-xs text-muted mb-xs">Portaria vigente atual: <strong>${escapeHTML(meta.portaria)}</strong></div>` : ''}
                    <div class="form-group">
                        <label>Nº da Portaria de Alteração (opcional)</label>
                        <input type="text" id="org-portaria" class="input" placeholder="Ex: Portaria IAD nº 14/2026">
                    </div>
                    ${meta.portaria_history.length > 0 ? `
                        <details class="mt-xs">
                            <summary class="text-xs text-muted" style="cursor:pointer;">Histórico de Portarias (${meta.portaria_history.length})</summary>
                            <ul class="org-history-list">
                                ${meta.portaria_history.map(h => `
                                    <li><strong>${escapeHTML(h.portaria)}</strong> — ${escapeHTML(formatDateTimeBR(h.edited_at))}${h.edited_by ? ` (${escapeHTML(h.edited_by)})` : ''}</li>
                                `).join('')}
                            </ul>
                        </details>
                    ` : ''}
                </div>

                <div class="modal-footer flex-between">
                    <div>
                        ${existing ? '<button type="button" class="btn btn-danger" id="org-delete-btn"><i class="fa-solid fa-trash"></i> Desativar Unidade</button>' : ''}
                    </div>
                    <div class="flex-row gap-sm">
                        <button type="button" class="btn btn-secondary" id="org-cancel">Cancelar</button>
                        <button type="submit" class="btn btn-primary"><i class="fa-solid fa-floppy-disk"></i> Salvar Unidade</button>
                    </div>
                </div>
            </form>
        </div></div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#org-close').addEventListener('click', close);
    modalRoot.querySelector('#org-cancel').addEventListener('click', close);

    const renderMembersList = () => {
        const listEl = modalRoot.querySelector('#org-members-list');
        const directLinkedEmps = existing
            ? activeEmployees.filter(e => e.organ_id === existing.id && !workingMembers.some(m =>
                (m.employee_id && m.employee_id === e.id) ||
                (m.email && e.email && m.email.toLowerCase() === e.email.toLowerCase())
            ))
            : [];

        if (workingMembers.length === 0 && directLinkedEmps.length === 0) {
            listEl.innerHTML = '<p class="text-xs text-muted">Nenhum membro vinculado a este órgão ainda.</p>';
            return;
        }

        listEl.innerHTML = `
            ${workingMembers.map((m, idx) => `
                <div class="org-member-row">
                    <div class="flex-row gap-xs flex-wrap">
                        <span class="badge ${m.category === 'DOCENTE' ? 'badge-amber' : (m.category === 'TAE' ? 'badge-charcoal' : 'badge-info')}">${escapeHTML(m.category)}</span>
                        <strong>${escapeHTML(m.name)}</strong>
                        ${m.email ? `<span class="mono-text text-xs text-muted">${escapeHTML(m.email)}</span>` : '<span class="text-xs text-danger">Sem e-mail</span>'}
                        ${m.role ? `<span class="text-xs text-muted">(${escapeHTML(m.role)})</span>` : ''}
                    </div>
                    <button type="button" class="btn-icon text-danger" data-rm-org-mem="${idx}" title="Remover membro"><i class="fa-solid fa-xmark"></i></button>
                </div>
            `).join('')}
            ${directLinkedEmps.length > 0 ? `
                <div class="text-xs text-muted mt-xs">
                    Também vinculados via cadastro de servidores (organ_id): ${directLinkedEmps.map(e => `${escapeHTML(e.name)}${e.email ? ` <${escapeHTML(e.email)}>` : ''}`).join(', ')}.
                </div>
            ` : ''}
        `;

        listEl.querySelectorAll('[data-rm-org-mem]').forEach(btn => {
            btn.addEventListener('click', () => {
                workingMembers.splice(Number(btn.dataset.rmOrgMem), 1);
                renderMembersList();
            });
        });
    };

    renderMembersList();

    modalRoot.querySelector('#org-emp-link-btn').addEventListener('click', () => {
        const select = modalRoot.querySelector('#org-emp-pick');
        const empId = select.value;
        if (!empId) return showToast('Selecione um servidor para vincular.', 'warning');
        const emp = activeEmployees.find(e => e.id === empId);
        if (!emp) return;

        const already = workingMembers.some(m =>
            (m.employee_id && m.employee_id === emp.id) ||
            (emp.email && m.email && m.email.toLowerCase() === emp.email.toLowerCase()) ||
            normalizeStr(m.name) === normalizeStr(emp.name)
        );
        if (already) return showToast(`${emp.name} já está na lista de membros deste órgão.`, 'info');

        workingMembers.push({
            id: emp.id,
            employee_id: emp.id,
            name: emp.name,
            email: emp.email || '',
            category: normalizeMemberCategory(emp.role),
            role: emp.cargo || ''
        });
        select.value = '';
        renderMembersList();
    });

    modalRoot.querySelector('#org-mem-add-btn').addEventListener('click', () => {
        const nameEl = modalRoot.querySelector('#org-mem-name');
        const emailEl = modalRoot.querySelector('#org-mem-email');
        const catEl = modalRoot.querySelector('#org-mem-cat');
        const roleEl = modalRoot.querySelector('#org-mem-role');

        const name = nameEl.value.trim();
        const email = emailEl.value.trim();
        const category = normalizeMemberCategory(catEl.value);
        const role = roleEl.value.trim();

        if (!name && !email) return showToast('Informe o nome ou e-mail do membro.', 'warning');
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return showToast('Informe um e-mail válido para o membro.', 'warning');
        }
        const already = workingMembers.some(m =>
            (email && m.email && m.email.toLowerCase() === email.toLowerCase()) ||
            (name && normalizeStr(m.name) === normalizeStr(name) && m.category === category)
        );
        if (already) return showToast('Este membro já está na lista.', 'info');

        workingMembers.push({
            id: generateId('mem'),
            employee_id: '',
            name: name || email,
            email,
            category,
            role
        });
        nameEl.value = '';
        emailEl.value = '';
        roleEl.value = '';
        renderMembersList();
    });

    ['#org-mem-name', '#org-mem-email', '#org-mem-role'].forEach(sel => {
        modalRoot.querySelector(sel)?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                modalRoot.querySelector('#org-mem-add-btn')?.click();
            }
        });
    });

    modalRoot.querySelector('#org-delete-btn')?.addEventListener('click', async () => {
        if (!existing) return;
        if (!confirm(`Desativar "${existing.name}" do organograma?\nSub-órgãos diretos serão vinculados à unidade superior.`)) return;
        const nowISO = new Date().toISOString();
        const directChildren = (store.state.organs || []).filter(o => o && o.active !== false && o.parent_id === existing.id);
        for (const child of directChildren) {
            await store.upsertRecord('v2_organs', 'organs', {
                ...child,
                parent_id: existing.parent_id || null,
                updated_at: nowISO
            });
        }
        collapsedOrganIds.delete(existing.id);
        await store.softDeleteRecord('v2_organs', 'organs', existing.id, { active: false, updated_at: nowISO }, 'id', false);
        await store.logAudit('ORGAN_DEACTIVATE', `Órgão desativado do organograma: ${existing.name}`, 'v2_organs', existing.id);
        showToast('Unidade desativada do organograma.', 'info');
        close();
        onSaved();
    });

    modalRoot.querySelector('#form-v2-organ').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = modalRoot.querySelector('#org-name').value.trim();
        const shortName = modalRoot.querySelector('#org-short').value.trim();
        const organType = modalRoot.querySelector('#org-type').value;
        const parentId = modalRoot.querySelector('#org-parent').value || null;
        const sortOrder = parseInt(modalRoot.querySelector('#org-sort').value, 10);
        const department = modalRoot.querySelector('#org-dept').value.trim() || 'Direção do IAD';
        const course = modalRoot.querySelector('#org-course').value.trim() || null;
        const email = modalRoot.querySelector('#org-email').value.trim();
        const seiUrl = modalRoot.querySelector('#org-sei').value.trim();
        const headName = modalRoot.querySelector('#org-head-name').value.trim();
        const headRole = modalRoot.querySelector('#org-head-role').value.trim();
        const headGender = modalRoot.querySelector('#org-head-gender').value;
        const portaria = modalRoot.querySelector('#org-portaria').value.trim();

        if (!name) return showToast('Informe o nome da unidade.', 'warning');
        if (existing?.id && parentId && (parentId === existing.id || getDescendantIds(allOrgans, existing.id).has(parentId))) {
            return showToast('Unidade superior inválida (geraria ciclo no organograma).', 'warning');
        }

        const nowISO = new Date().toISOString();
        const organRecord = {
            id: existing?.id || generateId('org'),
            name,
            short_name: shortName || name.slice(0, 32),
            organ_type: organType,
            parent_id: parentId,
            department,
            course,
            head_role: headRole,
            email,
            sei_url: seiUrl,
            sort_order: Number.isFinite(sortOrder) ? sortOrder : 100,
            active: true,
            updated_at: nowISO
        };

        await store.upsertRecord('v2_organs', 'organs', organRecord);

        const editedBy = store.state.sessionUser?.nome || store.state.sessionUser?.email || 'Secretaria';
        const nextMeta = buildUpdatedOrganMeta(organRecord.id, store.state.settings, {
            portaria,
            head_name: headName,
            head_gender: headGender,
            members: workingMembers,
            editedBy,
            nowISO
        });
        await store.saveSetting('organs_meta', { [organRecord.id]: nextMeta });
        await store.logAudit(
            existing ? 'ORGAN_UPDATE' : 'ORGAN_CREATE',
            `${existing ? 'Unidade atualizada' : 'Unidade criada'}: ${organRecord.name}${portaria ? ` (${portaria})` : ''}`,
            'v2_organs',
            organRecord.id
        );

        showToast(existing ? 'Unidade do organograma atualizada!' : 'Unidade adicionada ao organograma!', 'success');
        close();
        onSaved();
    });
}

function openEmployeeModal(existing, onSaved) {
    const organs = (store.state.organs || []).filter(o => o && o.active !== false);
    const deptChoices = [...new Set([...IAD_DEPARTMENTS, existing?.department || ''].filter(Boolean))];
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header"><h3>${existing ? 'Editar Servidor' : 'Novo Servidor do IAD'}</h3><button class="btn-icon" id="em-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-emp" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group"><label>Nome Completo *</label><input type="text" id="em-name" class="input" value="${escapeHTML(existing?.name || '')}" required></div>
                    <div class="form-group"><label>Categoria *</label><select id="em-role" class="input"><option value="DOCENTE" ${existing?.role === 'DOCENTE' ? 'selected' : ''}>DOCENTE</option><option value="TAE" ${existing?.role === 'TAE' ? 'selected' : ''}>TAE (Técnico-Administrativo)</option><option value="TERCEIRIZADO" ${existing?.role === 'TERCEIRIZADO' ? 'selected' : ''}>TERCEIRIZADO</option></select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Departamento / Lotação</label><select id="em-dept" class="input"><option value="">Não definido</option>${deptChoices.map(d => `<option value="${escapeHTML(d)}" ${existing?.department === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}</select></div>
                    <div class="form-group"><label>Órgão Principal</label><select id="em-organ" class="input"><option value="">Nenhum</option>${organs.map(o => `<option value="${escapeHTML(o.id)}" ${existing?.organ_id === o.id ? 'selected' : ''}>${escapeHTML(o.name)}</option>`).join('')}</select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Cargo / Função</label><input type="text" id="em-cargo" class="input" value="${escapeHTML(existing?.cargo || '')}" placeholder="Ex: Coordenador, Chefe de Departamento..."></div>
                    <div class="form-group"><label>Gênero (p/ Atas)</label><select id="em-gender" class="input"><option value="N" ${existing?.gender === 'N' ? 'selected' : ''}>Neutro</option><option value="M" ${existing?.gender === 'M' ? 'selected' : ''}>Masculino</option><option value="F" ${existing?.gender === 'F' ? 'selected' : ''}>Feminino</option></select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>E-mail Institucional</label><input type="email" id="em-email" class="input" value="${escapeHTML(existing?.email || '')}"></div>
                    <div class="form-group"><label>Ramal / Telefone</label><input type="text" id="em-phone" class="input" value="${escapeHTML(existing?.phone || '')}"></div>
                    <div class="form-group"><label>SIAPE / Matrícula</label><input type="text" id="em-reg" class="input" value="${escapeHTML(existing?.registration || '')}"></div>
                </div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="em-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Servidor</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#em-close').addEventListener('click', close);
    modalRoot.querySelector('#em-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-emp').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (store.state.employeesFromLegacy) {
            await store.importLegacyEmployeesToV2();
        }
        const rec = {
            id: existing?.id || generateId('emp'),
            name: modalRoot.querySelector('#em-name').value.trim(),
            role: modalRoot.querySelector('#em-role').value,
            department: modalRoot.querySelector('#em-dept').value,
            organ_id: modalRoot.querySelector('#em-organ').value,
            cargo: modalRoot.querySelector('#em-cargo').value.trim(),
            gender: modalRoot.querySelector('#em-gender').value,
            email: modalRoot.querySelector('#em-email').value.trim().toLowerCase(),
            phone: modalRoot.querySelector('#em-phone').value.trim(),
            registration: modalRoot.querySelector('#em-reg')?.value.trim() ?? (existing?.registration || ''),
            active: true,
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_employees', 'employees', rec);
        showToast('Servidor salvo!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 5. CATÁLOGO TELEFÔNICO PÚBLICO
// ============================================================================
let phoneTerm = '';

export function renderPhoneCatalog(container) {
    const all = store.state.phoneCatalog || [];
    const list = all
        .filter(c => !phoneTerm || normalizeStr(`${c.name} ${c.phone} ${c.email}`).includes(normalizeStr(phoneTerm)))
        .sort((a, b) => a.name.localeCompare(b.name));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-address-book"></i> Consulta Pública UFJF</span>
                <h1>Catálogo Telefônico & E-mails</h1>
                <p class="subtitle">Contatos do IAD, unidades acadêmicas, pró-reitorias e serviços essenciais da UFJF.</p>
            </div>
        </div>

        <div class="card mb-md"><div class="card-body">
            <input type="search" id="cat-search" class="input" placeholder="Buscar setor, unidade, telefone ou e-mail..." value="${escapeHTML(phoneTerm)}">
        </div></div>

        <div class="card"><div class="card-body table-wrap">
            <table class="data-table">
                <thead><tr><th>Setor / Unidade</th><th>Telefone / Ramal</th><th>E-mail (clique para copiar)</th></tr></thead>
                <tbody>
                    ${list.length === 0 ? '<tr><td colspan="3" class="empty-muted">Nenhum contato encontrado.</td></tr>' : list.map(c => `
                        <tr>
                            <td><strong>${escapeHTML(c.name)}</strong></td>
                            <td class="nowrap">${escapeHTML(c.phone || '—')}</td>
                            <td>${c.email ? `<button class="btn btn-xs btn-ghost mono-text" data-copy-mail="${escapeHTML(c.email)}"><i class="fa-regular fa-copy"></i> ${escapeHTML(c.email)}</button>` : '—'}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div></div>
    `;

    const input = container.querySelector('#cat-search');
    input.addEventListener('input', (e) => {
        phoneTerm = e.target.value;
        renderPhoneCatalog(container);
        const again = container.querySelector('#cat-search');
        again.focus();
        again.setSelectionRange(phoneTerm.length, phoneTerm.length);
    });

    container.querySelectorAll('[data-copy-mail]').forEach(btn => {
        btn.addEventListener('click', async () => {
            await navigator.clipboard.writeText(btn.dataset.copyMail);
            showToast(`Copiado: ${btn.dataset.copyMail}`, 'success');
        });
    });
}
