/**
 * Acadêmico, Espaços & Pessoas:
 * - Estágios (com OCR Tesseract.js)
 * - Bolsistas Autorizados
 * - Salas (101) & Chaves
 * - Órgãos do IAD, Servidores & E-mails em Lote
 * - Catálogo Telefônico Público UFJF/IAD
 */

import { store } from '../services/store.js';
import { IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import { escapeHTML, formatDateBR, generateId, normalizeStr, sanitizeUrl, showToast } from '../utils/dom.js';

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
// 3. SALAS (101) & CHAVES
// ============================================================================
let roomsSearch = '';
let roomsOnlyReservable = false;

export function renderRoomsAndKeys(container) {
    const rooms = (store.state.rooms || [])
        .filter(r => r.active !== false)
        .filter(r => !roomsOnlyReservable || r.reservavel)
        .filter(r => !roomsSearch || normalizeStr(`${r.code} ${r.old_name} ${r.location} ${r.category}`).includes(normalizeStr(roomsSearch)));

    const keys = (store.state.keys || []).filter(k => k.active !== false);

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-door-open"></i> Mapeamento Completo</span>
                <h1>Salas (${(store.state.rooms || []).length}) & Chaves</h1>
                <p class="subtitle">Consulte todas as salas, flags de reserva e controle de chaves da Secretaria.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-new-key"><i class="fa-solid fa-key"></i> Nova Chave</button>
            </div>
        </div>

        <div class="card mb-lg">
            <div class="card-header">
                <h3><i class="fa-solid fa-key"></i> Controle Rápido de Chaves (${keys.length})</h3>
            </div>
            <div class="card-body">
                ${keys.length === 0 ? '<p class="empty-muted">Nenhuma chave avulsa cadastrada.</p>' : `
                <div class="classes-grid">
                    ${keys.map(k => `
                        <div class="class-card">
                            <div class="class-card-top">
                                <span class="badge badge-charcoal">${escapeHTML(k.room_code)}</span>
                                <span class="badge ${k.status === 'disponivel' ? 'badge-success' : 'badge-amber'}">${k.status === 'disponivel' ? 'Na Secretaria' : 'Emprestada'}</span>
                            </div>
                            <h4>${escapeHTML(k.old_name || k.room_code)}</h4>
                            <p class="text-xs text-muted">${k.holder_name ? 'Com: ' + escapeHTML(k.holder_name) : 'Resp.: ' + escapeHTML(k.responsible || 'Secretaria')}</p>
                            <div class="class-card-actions">
                                <button class="btn btn-xs btn-secondary" data-key-toggle="${escapeHTML(k.id)}">${k.status === 'disponivel' ? 'Entregar Chave' : 'Registrar Devolução'}</button>
                            </div>
                        </div>
                    `).join('')}
                </div>`}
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
                    <thead><tr><th>Código</th><th>Nome / Antiga</th><th>Bloco / Categoria</th><th>Localização</th><th>Reservável</th><th>Espaço Especial</th></tr></thead>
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
                                <td>
                                    <button class="btn btn-xs ${r.is_special_space ? 'btn-primary' : 'btn-ghost'}" data-toggle-spc="${escapeHTML(r.code)}">
                                        ${r.is_special_space ? '★ Especial' : 'Padrão'}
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

    container.querySelectorAll('[data-toggle-spc]').forEach(b => b.addEventListener('click', async () => {
        const room = (store.state.rooms || []).find(r => r.code === b.dataset.toggleSpc);
        if (!room) return;
        await store.upsertRecord('v2_rooms', 'rooms', { ...room, is_special_space: !room.is_special_space, updated_at: new Date().toISOString() }, 'code');
        renderRoomsAndKeys(container);
    }));

    container.querySelector('#btn-new-key').addEventListener('click', () => {
        openNewKeyModal(() => renderRoomsAndKeys(container));
    });

    container.querySelectorAll('[data-key-toggle]').forEach(b => b.addEventListener('click', async () => {
        const k = keys.find(x => x.id === b.dataset.keyToggle);
        if (!k) return;
        if (k.status === 'disponivel') {
            openDeliverKeyModal(k, () => renderRoomsAndKeys(container));
        } else {
            await store.upsertRecord('v2_keys', 'keys', { ...k, status: 'disponivel', holder_name: '', updated_at: new Date().toISOString() });
            showToast(`Chave ${k.room_code} devolvida à Secretaria.`, 'success');
            renderRoomsAndKeys(container);
        }
    }));
}

function openNewKeyModal(onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header"><h3><i class="fa-solid fa-key"></i> Cadastrar Nova Chave</h3><button class="btn-icon" id="nk-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-key" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group"><label>Código da Sala *</label><input type="text" id="nk-room" class="input" placeholder="Ex: F05, C03" required></div>
                    <div class="form-group"><label>Identificação / Rótulo *</label><input type="text" id="nk-name" class="input" placeholder="Ex: Auditório" required></div>
                </div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="nk-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Chave</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#nk-close').addEventListener('click', close);
    modalRoot.querySelector('#nk-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-key').addEventListener('submit', async (e) => {
        e.preventDefault();
        const room_code = modalRoot.querySelector('#nk-room').value.trim();
        const old_name = modalRoot.querySelector('#nk-name').value.trim() || room_code;
        await store.upsertRecord('v2_keys', 'keys', {
            id: generateId('key'),
            room_code,
            old_name,
            responsible: 'Secretaria',
            status: 'disponivel',
            holder_name: '',
            active: true,
            updated_at: new Date().toISOString()
        });
        showToast('Chave cadastrada!', 'success');
        close();
        onSaved();
    });
}

function openDeliverKeyModal(keyObj, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header"><h3><i class="fa-solid fa-key"></i> Entregar Chave — ${escapeHTML(keyObj.room_code)}</h3><button class="btn-icon" id="dk-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-dkey" class="modal-body form-stack">
                <div class="form-group"><label>Nome de quem está retirando *</label><input type="text" id="dk-holder" class="input" placeholder="Docente, TAE ou Bolsista autorizado" required></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="dk-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Confirmar Entrega</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#dk-close').addEventListener('click', close);
    modalRoot.querySelector('#dk-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-dkey').addEventListener('submit', async (e) => {
        e.preventDefault();
        const holder = modalRoot.querySelector('#dk-holder').value.trim();
        await store.upsertRecord('v2_keys', 'keys', {
            ...keyObj,
            status: 'emprestada',
            holder_name: holder,
            updated_at: new Date().toISOString()
        });
        showToast(`Chave ${keyObj.room_code} entregue para ${holder}.`, 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 4. ÓRGÃOS DO IAD, SERVIDORES & E-MAILS EM LOTE
// ============================================================================
let empSearch = '';

export function renderOrgansAndPeople(container) {
    const organs = store.state.organs || [];
    const employees = (store.state.employees || [])
        .filter(e => e.active !== false)
        .filter(e => !empSearch || normalizeStr(`${e.name} ${e.department} ${e.cargo} ${e.email}`).includes(normalizeStr(empSearch)));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-sitemap"></i> Estrutura Institucional IAD</span>
                <h1>Órgãos, Servidores & E-mails em Lote</h1>
                <p class="subtitle">Organograma oficial (Direção, Secretarias, DMU, DAD, DAV, Colegiados e NDEs) e lista de servidores.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-copy-docentes"><i class="fa-solid fa-at"></i> E-mails Docentes</button>
                <button class="btn btn-secondary" id="btn-copy-taes"><i class="fa-solid fa-at"></i> E-mails TAEs</button>
                <button class="btn btn-secondary" id="btn-copy-all-mails"><i class="fa-solid fa-envelopes-bulk"></i> Todos E-mails</button>
                <button class="btn btn-primary" id="btn-new-emp"><i class="fa-solid fa-user-plus"></i> Novo Servidor</button>
            </div>
        </div>

        <div class="card mb-lg">
            <div class="card-header"><h3><i class="fa-solid fa-diagram-project"></i> Estrutura Oficial de Órgãos do IAD (${organs.length})</h3></div>
            <div class="card-body">
                <div class="organs-grid">
                    ${organs.map(o => {
                        const safeSei = sanitizeUrl(o.sei_url);
                        return `
                        <div class="organ-card">
                            <div class="flex-between mb-xs">
                                <span class="badge ${o.organ_type === 'Departamento' ? 'badge-terracotta' : (o.organ_type === 'Colegiado' ? 'badge-amber' : (o.organ_type === 'NDE' ? 'badge-info' : 'badge-charcoal'))}">${escapeHTML(o.organ_type)}</span>
                                ${safeSei ? `<a href="${escapeHTML(safeSei)}" target="_blank" rel="noopener" class="text-xs">Processo SEI ↗</a>` : ''}
                            </div>
                            <strong>${escapeHTML(o.name)}</strong>
                            <div class="text-xs text-muted mt-xs">${escapeHTML(o.department)}${o.course ? ' • ' + escapeHTML(o.course) : ''}</div>
                            <div class="text-xs text-muted">${escapeHTML(o.email || '')}</div>
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-users"></i> Servidores Cadastrados (${employees.length})</h3>
                <input type="search" id="emp-search" class="input" placeholder="Filtrar servidor, e-mail ou departamento..." value="${escapeHTML(empSearch)}" style="max-width:300px;">
            </div>
            <div class="card-body table-wrap">
                ${employees.length === 0 ? '<p class="empty-muted p-lg">Nenhum servidor cadastrado ainda. Clique em "Novo Servidor" para adicionar docentes ou TAEs.</p>' : `
                <table class="data-table">
                    <thead><tr><th>Nome</th><th>Categoria</th><th>Cargo / Função</th><th>Departamento</th><th>E-mail</th><th>Ações</th></tr></thead>
                    <tbody>
                        ${employees.map(e => `
                            <tr>
                                <td><strong>${escapeHTML(e.name)}</strong></td>
                                <td><span class="badge ${e.role === 'DOCENTE' ? 'badge-amber' : 'badge-charcoal'}">${escapeHTML(e.role)}</span></td>
                                <td>${escapeHTML(e.cargo || '—')}</td>
                                <td>${escapeHTML(e.department || '—')}</td>
                                <td>${escapeHTML(e.email || '—')}</td>
                                <td class="nowrap">
                                    <button class="btn-icon" data-emp-edit="${escapeHTML(e.id)}"><i class="fa-solid fa-pen"></i></button>
                                    <button class="btn-icon text-danger" data-emp-del="${escapeHTML(e.id)}"><i class="fa-solid fa-trash"></i></button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>`}
            </div>
        </div>
    `;

    container.querySelector('#emp-search').addEventListener('input', (e) => {
        empSearch = e.target.value;
        renderOrgansAndPeople(container);
        const again = container.querySelector('#emp-search');
        again?.focus();
        again?.setSelectionRange(empSearch.length, empSearch.length);
    });
    container.querySelector('#btn-new-emp').addEventListener('click', () => openEmployeeModal(null, () => renderOrgansAndPeople(container)));

    const copyRoleEmails = async (filterFn, label) => {
        const mails = (store.state.employees || []).filter(e => e.active !== false && e.email && filterFn(e)).map(e => e.email.trim());
        if (!mails.length) return showToast(`Nenhum e-mail encontrado para ${label}.`, 'warning');
        await navigator.clipboard.writeText(mails.join('; '));
        showToast(`${mails.length} e-mail(s) de ${label} copiados!`, 'success');
    };

    container.querySelector('#btn-copy-docentes').addEventListener('click', () => copyRoleEmails(e => normalizeStr(e.role) === 'docente', 'Docentes'));
    container.querySelector('#btn-copy-taes').addEventListener('click', () => copyRoleEmails(e => normalizeStr(e.role).includes('tae') || normalizeStr(e.role).includes('tecnico'), 'TAEs'));
    container.querySelector('#btn-copy-all-mails').addEventListener('click', () => copyRoleEmails(() => true, 'Todos'));

    container.querySelectorAll('[data-emp-edit]').forEach(b => b.addEventListener('click', () => {
        const emp = (store.state.employees || []).find(x => x.id === b.dataset.empEdit);
        if (emp) openEmployeeModal(emp, () => renderOrgansAndPeople(container));
    }));
    container.querySelectorAll('[data-emp-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Inativar este servidor?')) return;
        await store.softDeleteRecord('v2_employees', 'employees', b.dataset.empDel, { active: false });
        renderOrgansAndPeople(container);
    }));
}

function openEmployeeModal(existing, onSaved) {
    const organs = store.state.organs || [];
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
                    <div class="form-group"><label>Departamento / Lotação</label><select id="em-dept" class="input">${IAD_DEPARTMENTS.map(d => `<option value="${escapeHTML(d)}" ${existing?.department === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}</select></div>
                    <div class="form-group"><label>Órgão Principal</label><select id="em-organ" class="input"><option value="">Nenhum</option>${organs.map(o => `<option value="${escapeHTML(o.id)}" ${existing?.organ_id === o.id ? 'selected' : ''}>${escapeHTML(o.name)}</option>`).join('')}</select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Cargo / Função</label><input type="text" id="em-cargo" class="input" value="${escapeHTML(existing?.cargo || '')}" placeholder="Ex: Coordenador, Chefe de Departamento..."></div>
                    <div class="form-group"><label>Gênero (p/ Atas)</label><select id="em-gender" class="input"><option value="N" ${existing?.gender === 'N' ? 'selected' : ''}>Neutro</option><option value="M" ${existing?.gender === 'M' ? 'selected' : ''}>Masculino</option><option value="F" ${existing?.gender === 'F' ? 'selected' : ''}>Feminino</option></select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>E-mail Institucional</label><input type="email" id="em-email" class="input" value="${escapeHTML(existing?.email || '')}"></div>
                    <div class="form-group"><label>Ramal / Telefone</label><input type="text" id="em-phone" class="input" value="${escapeHTML(existing?.phone || '')}"></div>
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
        const rec = {
            id: existing?.id || generateId('emp'),
            name: modalRoot.querySelector('#em-name').value.trim(),
            role: modalRoot.querySelector('#em-role').value,
            department: modalRoot.querySelector('#em-dept').value,
            organ_id: modalRoot.querySelector('#em-organ').value,
            cargo: modalRoot.querySelector('#em-cargo').value.trim(),
            gender: modalRoot.querySelector('#em-gender').value,
            email: modalRoot.querySelector('#em-email').value.trim(),
            phone: modalRoot.querySelector('#em-phone').value.trim(),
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
