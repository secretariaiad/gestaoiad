/**
 * Operações da Secretaria:
 * - Empréstimos + Termo Imprimível (lendo Direção/Secretaria de v2_settings)
 * - Requisições PROINFRA (30 setores + Colar Print do SIGA via Gemini Vision / OCR Tesseract + Relatório Excel)
 * - Almoxarifado Aprimorado (Resumo, Barra de Movimentação Rápida, Busca/Filtros, Histórico detalhado, Excel)
 * - Contratos (alerta <= 120d + e-mail de renovação sem abrir 2 abas)
 * - Interrupções de Serviços (Luz, Internet, Elevador, Água)
 */

import { store } from '../services/store.js';
import { PROINFRA_SECTORS } from '../data/proinfra-sectors-seed.js';
import { ROOMS_SEED } from '../data/rooms-seed.js';
import { extractSigaRequisitionWithGemini } from '../services/ai-engine.js';
import { dateToExtendedPT } from '../utils/date-extended.js';
import {
    escapeHTML,
    formatDateBR,
    formatDateTimeBR,
    generateId,
    getLocalISODate,
    normalizeStr,
    sanitizeUrl,
    showToast
} from '../utils/dom.js';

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

// ============================================================================
// 1. EMPRÉSTIMOS + TERMO IMPRIMÍVEL
// ============================================================================
let loanTab = 'ativos';

export function renderLoans(container, options = {}) {
    if (options.openTerm) {
        setTimeout(() => openLoanTermModal(), 30);
    }

    const all = store.state.loans || [];
    const active = all.filter(l => l.status === 'ativo');
    const pre = all.filter(l => l.status === 'pre_solicitado');
    const history = all.filter(l => l.status === 'devolvido' || l.status === 'cancelado' || l.status === 'rejeitado');

    const shown = loanTab === 'ativos' ? active : (loanTab === 'pre' ? pre : history);

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-handshake"></i> Controle de Materiais</span>
                <h1>Empréstimos de Equipamentos</h1>
                <p class="subtitle">Registre saídas, devoluções, confirme pré-solicitações e imprima termos oficiais.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-loan-term"><i class="fa-solid fa-print"></i> Termo de Empréstimo</button>
                <button class="btn btn-secondary" id="btn-loan-excel"><i class="fa-solid fa-file-excel"></i> Exportar Histórico</button>
                <button class="btn btn-primary" id="btn-new-loan"><i class="fa-solid fa-plus"></i> Novo Empréstimo</button>
            </div>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${loanTab === 'ativos' ? 'active' : ''}" data-ltab="ativos">Em Aberto (${active.length})</button>
            <button class="tab-pill ${loanTab === 'pre' ? 'active' : ''}" data-ltab="pre">Pré-Solicitações (${pre.length})</button>
            <button class="tab-pill ${loanTab === 'historico' ? 'active' : ''}" data-ltab="historico">Devolvidos / Histórico (${history.length})</button>
        </div>

        <div class="card"><div class="card-body table-wrap">
            ${shown.length === 0 ? '<p class="empty-muted p-lg">Nenhum registro nesta aba.</p>' : `
            <table class="data-table">
                <thead><tr><th>Material</th><th>Qtd</th><th>Solicitante</th><th>Destino</th><th>Retirada / Previsão</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                    ${shown.map(l => `
                        <tr>
                            <td><strong>${escapeHTML(l.material)}</strong></td>
                            <td>${l.qty}</td>
                            <td>${escapeHTML(l.requester_name)}<div class="text-xs text-muted">${escapeHTML(l.resp_sec_out ? 'Entregue por: ' + l.resp_sec_out : '')}</div></td>
                            <td>${escapeHTML(l.destination)}</td>
                            <td>
                                ${l.date_out ? formatDateTimeBR(l.date_out) : '—'}
                                ${l.expected_return_date ? `<div class="text-xs text-muted">Prev.: ${formatDateBR(l.expected_return_date)}</div>` : ''}
                                ${l.date_in ? `<div class="text-xs text-success">Devolvido: ${formatDateTimeBR(l.date_in)} (${escapeHTML(l.resp_sec_in || '')})</div>` : ''}
                            </td>
                            <td><span class="badge ${l.status === 'ativo' ? 'badge-amber' : (l.status === 'devolvido' ? 'badge-success' : 'badge-neutral')}">${escapeHTML(l.status)}</span></td>
                            <td class="nowrap">
                                ${l.status === 'pre_solicitado' ? `<button class="btn btn-xs btn-primary" data-loan-confirm="${escapeHTML(l.id)}">Confirmar Retirada</button>` : ''}
                                ${l.status === 'ativo' ? `<button class="btn btn-xs btn-primary" data-loan-return="${escapeHTML(l.id)}"><i class="fa-solid fa-rotate-left"></i> Devolver</button>` : ''}
                                <button class="btn-icon" data-loan-term="${escapeHTML(l.id)}" title="Imprimir Termo"><i class="fa-solid fa-print"></i></button>
                                <button class="btn-icon" data-loan-edit="${escapeHTML(l.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    container.querySelectorAll('[data-ltab]').forEach(b => b.addEventListener('click', () => { loanTab = b.dataset.ltab; renderLoans(container); }));
    container.querySelector('#btn-new-loan')?.addEventListener('click', () => openLoanModal(null, () => renderLoans(container)));
    container.querySelector('#btn-loan-term')?.addEventListener('click', () => openLoanTermModal());

    container.querySelector('#btn-loan-excel')?.addEventListener('click', () => {
        if (!history.length) return showToast('Histórico de empréstimos vazio.', 'warning');
        exportExcelOrCSV('historico_emprestimos_iad.xlsx', history.map(l => ({
            Material: l.material,
            Quantidade: l.qty,
            Solicitante: l.requester_name,
            Destino: l.destination,
            Retirada: l.date_out ? formatDateTimeBR(l.date_out) : '-',
            'Entregue Por': l.resp_sec_out || '-',
            Devolucao: l.date_in ? formatDateTimeBR(l.date_in) : '-',
            'Recebido Por': l.resp_sec_in || '-',
            Status: l.status
        })));
    });

    container.querySelectorAll('[data-loan-confirm]').forEach(b => b.addEventListener('click', async () => {
        const l = all.find(x => x.id === b.dataset.loanConfirm);
        if (!l) return;
        await store.upsertRecord('v2_loans', 'loans', {
            ...l,
            status: 'ativo',
            resp_sec_out: store.getLoggedUserName(),
            date_out: new Date().toISOString(),
            updated_at: new Date().toISOString()
        });
        showToast('Retirada confirmada!', 'success');
        renderLoans(container);
    }));

    container.querySelectorAll('[data-loan-return]').forEach(b => b.addEventListener('click', async () => {
        const l = all.find(x => x.id === b.dataset.loanReturn);
        if (!l || !confirm(`Registrar devolução de "${l.material}" por ${l.requester_name}?`)) return;
        await store.upsertRecord('v2_loans', 'loans', {
            ...l,
            status: 'devolvido',
            resp_sec_in: store.getLoggedUserName(),
            date_in: new Date().toISOString(),
            updated_at: new Date().toISOString()
        });
        await store.logAudit('LOAN_RETURN', `Devolvido: ${l.material} (${l.requester_name})`, 'v2_loans', l.id);
        showToast('Devolução registrada!', 'success');
        renderLoans(container);
    }));

    container.querySelectorAll('[data-loan-term]').forEach(b => b.addEventListener('click', () => {
        const l = all.find(x => x.id === b.dataset.loanTerm);
        if (l) openLoanTermModal(l);
    }));

    container.querySelectorAll('[data-loan-edit]').forEach(b => b.addEventListener('click', () => {
        const l = all.find(x => x.id === b.dataset.loanEdit);
        if (l) openLoanModal(l, () => renderLoans(container));
    }));
}

export function openLoanModal(existing = null, onSaved = () => {}) {
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header">
                <h3><i class="fa-solid fa-handshake"></i> ${existing ? 'Editar Empréstimo' : 'Registrar Novo Empréstimo'}</h3>
                <button class="btn-icon" id="ln-close"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="form-v2-loan" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group"><label>Material / Equipamento *</label><input type="text" id="ln-mat" class="input" value="${escapeHTML(existing?.material || '')}" required></div>
                    <div class="form-group" style="max-width:100px;"><label>Qtd *</label><input type="number" id="ln-qty" class="input" min="1" value="${existing?.qty || 1}" required></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Retirado por *</label><input type="text" id="ln-user" class="input" value="${escapeHTML(existing?.requester_name || '')}" required></div>
                    <div class="form-group"><label>Destino / Sala *</label><input type="text" id="ln-dest" class="input" value="${escapeHTML(existing?.destination || '')}" required></div>
                </div>
                <div class="form-group"><label>Previsão de Devolução</label><input type="date" id="ln-ret" class="input" value="${escapeHTML(existing?.expected_return_date || '')}"></div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" id="ln-cancel">Cancelar</button>
                    <button type="submit" class="btn btn-primary">Salvar Empréstimo</button>
                </div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#ln-close').addEventListener('click', close);
    modalRoot.querySelector('#ln-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-loan').addEventListener('submit', async (e) => {
        e.preventDefault();
        const rec = {
            id: existing?.id || generateId('loan'),
            material: modalRoot.querySelector('#ln-mat').value.trim(),
            qty: parseInt(modalRoot.querySelector('#ln-qty').value, 10) || 1,
            requester_name: modalRoot.querySelector('#ln-user').value.trim(),
            destination: modalRoot.querySelector('#ln-dest').value.trim(),
            resp_sec_out: existing?.resp_sec_out || store.getLoggedUserName(),
            expected_return_date: modalRoot.querySelector('#ln-ret').value || null,
            date_out: existing?.date_out || new Date().toISOString(),
            status: existing?.status || 'ativo',
            created_at: existing?.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_loans', 'loans', rec);
        await store.logAudit('LOAN_SAVE', `Empréstimo: ${rec.material} para ${rec.requester_name}`, 'v2_loans', rec.id);
        showToast('Empréstimo salvo!', 'success');
        close();
        onSaved();
    });
}

export function openLoanTermModal(prefillLoan = null) {
    const inst = store.state.settings?.institutional || {};
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header">
                <h3><i class="fa-solid fa-file-signature"></i> Termo de Concessão Temporária de Materiais</h3>
                <button class="btn-icon" id="lt-close"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="form-loan-term" class="modal-body form-stack">
                <div class="info-note">
                    Dados institucionais carregados de <strong>Configurações</strong>: ${escapeHTML(inst.direction_name || 'Direção do IAD')} (SIAPE: ${escapeHTML(inst.direction_siape || '0000000')}).
                </div>
                <div class="form-group">
                    <div class="flex-between mb-xs">
                        <label>Itens Emprestados *</label>
                        <button type="button" class="btn btn-xs btn-secondary" id="lt-add-item"><i class="fa-solid fa-plus"></i> Adicionar Item</button>
                    </div>
                    <div id="lt-items" class="form-stack">
                        <div class="form-row lt-row">
                            <input type="number" class="input lt-qty" value="${escapeHTML(String(prefillLoan?.qty || 1))}" min="1" style="max-width:90px;">
                            <input type="text" class="input lt-name" value="${escapeHTML(prefillLoan?.material || '')}" placeholder="Ex: Projetor Epson / Cavalete" required>
                        </div>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Responsável pela Retirada *</label><input type="text" id="lt-bname" class="input" value="${escapeHTML(prefillLoan?.requester_name || '')}" required></div>
                    <div class="form-group"><label>Documento (SIAPE / CPF / Matrícula)</label><input type="text" id="lt-bid" class="input" placeholder="Ex: 000.000.000-00 ou 0000000"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Instituição / Vínculo *</label><input type="text" id="lt-borg" class="input" placeholder="Ex: Docente DAD / Discente IAD" required></div>
                    <div class="form-group"><label>Local de Uso (Destino) *</label><input type="text" id="lt-dest" class="input" value="${escapeHTML(prefillLoan?.destination || '')}" required></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Origem *</label><input type="text" id="lt-orig" class="input" value="IAD / UFJF" required></div>
                    <div class="form-group"><label>Data Limite de Devolução *</label><input type="date" id="lt-ret" class="input" value="${escapeHTML(prefillLoan?.expected_return_date || getLocalISODate())}" required></div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" id="lt-cancel">Fechar</button>
                    <button type="submit" class="btn btn-primary"><i class="fa-solid fa-print"></i> Imprimir / Salvar PDF</button>
                </div>
            </form>
        </div></div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#lt-close').addEventListener('click', close);
    modalRoot.querySelector('#lt-cancel').addEventListener('click', close);
    modalRoot.querySelector('#lt-add-item').addEventListener('click', () => {
        modalRoot.querySelector('#lt-items').insertAdjacentHTML('beforeend', `
            <div class="form-row lt-row">
                <input type="number" class="input lt-qty" value="1" min="1" style="max-width:90px;">
                <input type="text" class="input lt-name" placeholder="Outro item..." required>
            </div>
        `);
    });

    modalRoot.querySelector('#form-loan-term').addEventListener('submit', (e) => {
        e.preventDefault();
        const items = Array.from(modalRoot.querySelectorAll('.lt-row')).map(r => {
            const q = r.querySelector('.lt-qty').value || '1';
            const n = r.querySelector('.lt-name').value.trim();
            return n ? `${q} ${n}` : '';
        }).filter(Boolean);
        if (!items.length) return showToast('Informe ao menos 1 item.', 'warning');

        const itemsStr = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
        const bName = modalRoot.querySelector('#lt-bname').value.trim();
        const bId = modalRoot.querySelector('#lt-bid').value.trim();
        const bOrg = modalRoot.querySelector('#lt-borg').value.trim();
        const dest = modalRoot.querySelector('#lt-dest').value.trim();
        const orig = modalRoot.querySelector('#lt-orig').value.trim();
        const ret = formatDateBR(modalRoot.querySelector('#lt-ret').value);
        const sec = prefillLoan?.resp_sec_out || store.getLoggedUserName();
        const city = inst.city || 'Juiz de Fora';
        const todayExt = dateToExtendedPT(getLocalISODate(), { ordinal: false }).replace(/^ao[s]?\s+/i, '');

        const printWin = window.open('', '_blank', 'width=900,height=750');
        if (!printWin) return showToast('Permita pop-ups para imprimir o termo.', 'warning');
        printWin.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Termo de Empréstimo - IAD</title>
            <style>
                body { font-family: 'Open Sans', Arial, sans-serif; margin: 40px; color: #1E1E1E; line-height: 1.6; font-size: 12pt; }
                .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #1E1E1E; padding-bottom: 12px; margin-bottom: 24px; }
                .hdr img { height: 64px; object-fit: contain; }
                .hdr-txt { text-align: center; font-weight: bold; font-size: 11pt; }
                h2 { text-align: center; text-transform: uppercase; font-size: 13pt; margin: 20px 0; }
                .blk { margin-bottom: 16px; text-align: justify; }
                .sigs { display: flex; justify-content: space-between; margin-top: 64px; gap: 32px; }
                .sig { flex: 1; border-top: 1px solid #1E1E1E; text-align: center; padding-top: 6px; font-size: 10.5pt; }
            </style></head><body>
            <div class="hdr">
                <img src="${location.origin}${location.pathname.replace(/[^/]*$/, '')}img/logo_iad.jpg" alt="IAD">
                <div class="hdr-txt">Ministério da Educação<br>${escapeHTML(inst.university || 'Universidade Federal de Juiz de Fora')}<br>${escapeHTML(inst.unit_name || 'Instituto de Artes e Design')}</div>
                <img src="${location.origin}${location.pathname.replace(/[^/]*$/, '')}img/Logo_da_UFJF.png" alt="UFJF">
            </div>
            <h2>Termo de Concessão Temporária de Materiais</h2>
            <div class="blk"><strong>ENTRE:</strong><br>${escapeHTML(inst.unit_name || 'Instituto de Artes e Design')}/UFJF (${escapeHTML(inst.unit_acronym || 'IAD')})<br>${escapeHTML(inst.direction_name || 'Direção do IAD')} – ${escapeHTML(inst.direction_role || 'Diretor(a)')}<br>SIAPE: ${escapeHTML(inst.direction_siape || '0000000')}<br><strong>E</strong><br>${escapeHTML(bName)} — ${escapeHTML(bOrg)}<br>${bId ? 'Documento: ' + escapeHTML(bId) : ''}</div>
            <div class="blk"><strong>OBJETO DO EMPRÉSTIMO:</strong><br>O presente termo tem como objeto o empréstimo de <strong>${escapeHTML(itemsStr)}</strong> do(a) ${escapeHTML(orig)} para uso exclusivo de ${escapeHTML(bOrg)}, no local: ${escapeHTML(dest)}.</div>
            <div class="blk"><strong>CONDIÇÕES DO EMPRÉSTIMO:</strong><br>1. Prazo: O material será cedido até a data de <strong>${escapeHTML(ret)}</strong>.<br>2. Responsabilidade: ${escapeHTML(bName)} é responsável pela guarda e conservação do(s) material(is) listado(s), devendo devolvê-lo(s) nas mesmas condições em que foram recebidos, salvo desgaste natural.<br>3. Devolução: A devolução deverá ocorrer até a data acordada no mesmo local de retirada.</div>
            <div class="blk" style="margin-top:28px;">${escapeHTML(city)}, ${escapeHTML(todayExt)}.</div>
            <div class="sigs">
                <div class="sig">${escapeHTML(bName)}<br><small>${escapeHTML(bOrg)}</small></div>
                <div class="sig">${escapeHTML(sec)}<br><small>Secretaria do IAD / UFJF</small></div>
            </div>
            <script>setTimeout(() => window.print(), 350);</script>
            </body></html>`);
        printWin.document.close();
        close();
    });
}

// ============================================================================
// 2. REQUISIÇÕES PROINFRA (30 SETORES + PARSER PRINT DO SIGA)
// ============================================================================

function matchProinfraSector(rawSector, sectors = PROINFRA_SECTORS) {
    const norm = normalizeStr(rawSector);
    if (!norm) return '';

    const exact = sectors.find(s => normalizeStr(s) === norm);
    if (exact) return exact;

    const partial = sectors.find(s => normalizeStr(s).includes(norm) || norm.includes(normalizeStr(s)));
    if (partial) return partial;

    const keywordRules = [
        [/obra|civil|alvenaria|telhad|cobertura|vazamento|infiltracao|piso/, 'Obras Civis'],
        [/eletric/, 'Elétrica'],
        [/hidraul|encanamento|torneira|vaso|esgoto|agua/, 'Hidráulica'],
        [/pintura\s*industrial/, 'Pintura Industrial'],
        [/pintura|tinta/, 'Pintura'],
        [/marcenaria|porta|armario|madeira/, 'Marcenaria'],
        [/chave|fechadura/, 'Chaveiro'],
        [/serralh|grade|portao/, 'Serralheria'],
        [/vidr/, 'Vidraçaria'],
        [/refriger|ar\s*condicionado|climatiz/, 'Equipamentos e Refrigeração'],
        [/projetor|multimidia|datashow/, 'Projetores e Multimidia'],
        [/informatica|computador|rede|wifi/, 'Serviços de Informática'],
        [/elevador/, 'Elevador'],
        [/telef/, 'Telefonia'],
        [/cftv|camera/, 'CFTV'],
        [/dedetiz|desinsetiz/, 'Desinsetização'],
        [/jardin/, 'Jardinagem']
    ];
    for (const [re, target] of keywordRules) {
        if (re.test(norm) && sectors.includes(target)) return target;
    }
    return '';
}

function matchRoomCodeFromLocal(rawLocal, rooms = ROOMS_SEED) {
    const str = String(rawLocal || '').trim();
    if (!str) return '';

    // 1. Código explícito (ex: "(F 05)", "F05", "F-05", "A 01", "WC 12", "WC12")
    const wcMatch = str.toUpperCase().match(/\bWC\s*[-\s]?\s*(\d{1,2})\b/);
    if (wcMatch) {
        const normalizedWc = `WC${wcMatch[1]}`;
        const foundWc = rooms.find(r => r.code.toUpperCase() === normalizedWc);
        if (foundWc) return foundWc.code;
        return normalizedWc;
    }

    const codeMatch = str.toUpperCase().match(/\b([A-K])\s*[-\s]?\s*(\d{2})\b/);
    if (codeMatch) {
        const normalizedCode = `${codeMatch[1]}${codeMatch[2]}`;
        const found = rooms.find(r => r.code.toUpperCase() === normalizedCode);
        if (found) return found.code;
        return normalizedCode;
    }

    // 2. Match pelo nome antigo / apelido da sala (ex: Auditório, Galeria Guaçuí, Sala 102)
    const normLocal = normalizeStr(str);
    const byOldName = rooms.find(r => {
        const oldNorm = normalizeStr(r.old_name);
        if (!oldNorm) return false;
        if (oldNorm.length >= 4) return normLocal.includes(oldNorm);
        return new RegExp(`\\b${oldNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(normLocal);
    });
    if (byOldName) return byOldName.code;

    return 'Área Comum';
}

function mapSigaStatus(rawStatus) {
    const norm = normalizeStr(rawStatus);
    if (!norm) return 'pendente';
    if (/(concluid|finalizad|encerrad|atendid)/.test(norm)) return 'concluido';
    if (/(cancelad|indeferid|rejeitad)/.test(norm)) return 'cancelado';
    if (/(liberado|execucao|andamento|em\s*exec)/.test(norm)) return 'em_andamento';
    return 'pendente';
}

export function mapStructuredSigaData(data = {}, rooms = ROOMS_SEED, sectors = PROINFRA_SECTORS) {
    const dateMatch = String(data.date_br || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
    const date_iso = dateMatch ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}` : '';
    return {
        number: String(data.number || '').trim(),
        siga_status: String(data.siga_status || '').trim(),
        status: mapSigaStatus(data.siga_status),
        date_br: dateMatch ? `${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}` : '',
        date_iso,
        sector: matchProinfraSector(data.sector_raw || data.sector || '', sectors),
        sector_raw: String(data.sector_raw || data.sector || '').trim(),
        room_code: matchRoomCodeFromLocal(data.local_raw || data.room_code || '', rooms),
        local_raw: String(data.local_raw || '').trim(),
        requester_name: String(data.requester_name || '').trim(),
        contact_name: String(data.contact_name || '').trim(),
        description: String(data.description || '').trim()
    };
}

/**
 * Parser robusto para texto extraído (OCR ou copiado) de print de requisição do SIGA
 */
export function parseSigaRequisitionText(rawText, rooms = ROOMS_SEED, sectors = PROINFRA_SECTORS) {
    const text = String(rawText || '').replace(/\r/g, '\n');

    const numMatch = text.match(/Requisi[cç][aã]o\s*[:#-]?\s*(\d{4,12})/i);
    const statusMatch = text.match(/Status\s*[:\-]?\s*([^\n]+?)(?=\s*(?:\n|Data\s*:|$))/i);
    const dateMatch = text.match(/Data\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/i);
    const sectorMatch = text.match(/Tipo\s+de\s+servi[cç]o\s*[:\-]?\s*([^\n]+)/i);
    const localMatch = text.match(/Local\s*[:\-]?\s*([^\n]+)/i);

    // Requisitante pode estar na mesma linha que Pessoa contato
    let requesterName = '';
    let contactName = '';
    const reqLineMatch = text.match(/Requisitante\s*[:\-]?\s*([^\n]+)/i);
    if (reqLineMatch?.[1]) {
        const line = reqLineMatch[1].trim();
        const splitContact = line.split(/Pessoa\s*(?:de\s*)?contato\s*[:\-]?/i);
        requesterName = (splitContact[0] || '').trim();
        if (splitContact[1]) contactName = splitContact[1].trim();
    }
    if (!contactName) {
        const contactMatch = text.match(/Pessoa\s*(?:de\s*)?contato\s*[:\-]?\s*([^\n]+)/i);
        if (contactMatch?.[1]) contactName = contactMatch[1].trim();
    }

    let description = '';
    const descMatch = text.match(/Descri[cç][aã]o\s*[:\-]?\s*([\s\S]+)/i);
    if (descMatch?.[1]) {
        description = descMatch[1]
            .split(/\n\s*(?:Observa[cç][aã]o|Anexo|Hist[oó]rico|Imprimir|Fechar|Voltar)\s*[:\-]?/i)[0]
            .replace(/\n{2,}/g, '\n')
            .trim();
    }

    return mapStructuredSigaData({
        number: numMatch?.[1] || '',
        siga_status: statusMatch?.[1]?.trim() || '',
        date_br: dateMatch?.[1] || '',
        sector_raw: sectorMatch?.[1]?.trim() || '',
        local_raw: localMatch?.[1]?.trim() || '',
        requester_name: requesterName,
        contact_name: contactName,
        description
    }, rooms, sectors);
}

let reqFilterSector = '';
let reqFilterStatus = 'abertas';

let reqDocPasteHandler = null;

export function renderRequisitions(container) {
    const all = store.state.requisitions || [];
    const list = all.filter(r => {
        if (reqFilterSector && r.sector !== reqFilterSector) return false;
        if (reqFilterStatus === 'abertas') return ['triagem', 'pendente', 'em_andamento'].includes(r.status);
        if (reqFilterStatus === 'concluidas') return ['concluido', 'cancelado', 'rejeitado'].includes(r.status);
        return true;
    });

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-screwdriver-wrench"></i> Manutenção Predial • 30 Setores</span>
                <h1>Requisições PROINFRA</h1>
                <p class="subtitle">Cole um print do SIGA (<code>Ctrl+V</code>) para preencher e cadastrar automaticamente ou gerencie os chamados.</p>
            </div>
            <div class="header-actions">
                <a href="https://siga.ufjf.br" target="_blank" rel="noopener" class="btn btn-secondary"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir SIGA</a>
                <button class="btn btn-secondary" id="btn-req-excel"><i class="fa-solid fa-file-excel"></i> Relatório Excel</button>
                <button class="btn btn-secondary" id="btn-req-paste-open"><i class="fa-solid fa-paste"></i> Colar Print SIGA</button>
                <button class="btn btn-primary" id="btn-req-new"><i class="fa-solid fa-plus"></i> Nova Requisição</button>
            </div>
        </div>

        <div class="card mb-md siga-drop-banner" id="req-inline-dropzone" tabindex="0">
            <div class="card-body flex-between flex-wrap gap-md">
                <div class="flex-row gap-sm">
                    <div class="siga-drop-icon"><i class="fa-solid fa-camera-retro"></i></div>
                    <div>
                        <strong>Cadastro Rápido por Print do SIGA</strong>
                        <div class="text-xs text-muted">Clique aqui e pressione <code>Ctrl+V</code> com o print copiado, arraste a imagem ou selecione um arquivo para extrair Nº, Data, Tipo de Serviço, Local, Requisitante e Descrição.</div>
                    </div>
                </div>
                <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                    <i class="fa-solid fa-upload"></i> Selecionar Print
                    <input type="file" id="req-inline-file" accept="image/*" class="hidden">
                </label>
            </div>
        </div>

        <div class="card mb-md"><div class="card-body filter-bar">
            <div class="filter-group">
                <label>Setor PROINFRA</label>
                <select id="req-f-sector" class="input">
                    <option value="">Todos os 30 setores</option>
                    ${PROINFRA_SECTORS.map(s => `<option value="${escapeHTML(s)}" ${reqFilterSector === s ? 'selected' : ''}>${escapeHTML(s)}</option>`).join('')}
                </select>
            </div>
            <div class="filter-group">
                <label>Situação</label>
                <select id="req-f-status" class="input">
                    <option value="abertas" ${reqFilterStatus === 'abertas' ? 'selected' : ''}>Abertas / Em Andamento</option>
                    <option value="concluidas" ${reqFilterStatus === 'concluidas' ? 'selected' : ''}>Concluídas / Histórico</option>
                    <option value="todas" ${reqFilterStatus === 'todas' ? 'selected' : ''}>Todas</option>
                </select>
            </div>
        </div></div>

        <div class="card"><div class="card-body table-wrap">
            ${list.length === 0 ? '<p class="empty-muted p-lg">Nenhuma requisição encontrada.</p>' : `
            <table class="data-table">
                <thead><tr><th>Data</th><th>Nº Req.</th><th>Setor</th><th>Local</th><th>Descrição</th><th>Solicitante</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                    ${list.map(r => `
                        <tr>
                            <td class="nowrap">${formatDateBR(r.created_at)}</td>
                            <td><strong>${escapeHTML(r.number || '—')}</strong></td>
                            <td>${escapeHTML(r.sector)}</td>
                            <td><span class="badge badge-charcoal">${escapeHTML(r.room_code || 'Geral')}</span></td>
                            <td>${escapeHTML(r.description)}${r.notes ? `<div class="text-xs text-muted">${escapeHTML(r.notes)}</div>` : ''}</td>
                            <td>${escapeHTML(r.requester_name)}</td>
                            <td><span class="badge ${r.status === 'concluido' ? 'badge-success' : (r.status === 'triagem' ? 'badge-amber' : 'badge-info')}">${escapeHTML(r.status)}</span></td>
                            <td class="nowrap">
                                ${r.status !== 'concluido' ? `<button class="btn-icon text-success" data-req-done="${escapeHTML(r.id)}" title="Concluir"><i class="fa-solid fa-check"></i></button>` : ''}
                                <button class="btn-icon" data-req-edit="${escapeHTML(r.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                                <button class="btn-icon text-danger" data-req-del="${escapeHTML(r.id)}" title="Cancelar"><i class="fa-solid fa-trash"></i></button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    container.querySelector('#req-f-sector').addEventListener('change', (e) => { reqFilterSector = e.target.value; renderRequisitions(container); });
    container.querySelector('#req-f-status').addEventListener('change', (e) => { reqFilterStatus = e.target.value; renderRequisitions(container); });
    container.querySelector('#btn-req-new').addEventListener('click', () => openReqModal(null, () => renderRequisitions(container)));
    container.querySelector('#btn-req-paste-open').addEventListener('click', () => openReqModal(null, () => renderRequisitions(container)));

    const handleInlineImage = (file) => {
        if (!file || !file.type.startsWith('image/')) return;
        openReqModal(null, () => renderRequisitions(container), file);
    };

    container.querySelector('#req-inline-file')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) handleInlineImage(f);
    });

    const dropzone = container.querySelector('#req-inline-dropzone');
    const extractPasteImage = (e) => {
        const items = e.clipboardData?.items || [];
        for (const it of items) {
            if (it.type.startsWith('image/')) {
                e.preventDefault();
                handleInlineImage(it.getAsFile());
                return true;
            }
        }
        return false;
    };
    dropzone?.addEventListener('paste', extractPasteImage);
    if (reqDocPasteHandler) {
        document.removeEventListener('paste', reqDocPasteHandler);
    }
    reqDocPasteHandler = (e) => {
        if (!document.body.contains(dropzone)) {
            document.removeEventListener('paste', reqDocPasteHandler);
            reqDocPasteHandler = null;
            return;
        }
        const modalRoot = document.getElementById('modal-root');
        if (modalRoot && modalRoot.innerHTML.trim()) return;
        const tag = (e.target?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        extractPasteImage(e);
    };
    document.addEventListener('paste', reqDocPasteHandler);
    dropzone?.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone?.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('drag-over');
        const f = e.dataTransfer?.files?.[0];
        if (f) handleInlineImage(f);
    });

    container.querySelector('#btn-req-excel').addEventListener('click', () => {
        if (!all.length) return showToast('Nenhuma requisição para exportar.', 'warning');
        exportExcelOrCSV('relatorio_proinfra_iad.xlsx', all.map(r => ({
            Data: formatDateBR(r.created_at),
            Numero: r.number || '-',
            Setor_PROINFRA: r.sector,
            Local: r.room_code,
            Descricao: r.description,
            Solicitante: r.requester_name,
            Observacoes: r.notes || '-',
            Status: r.status
        })));
    });

    container.querySelectorAll('[data-req-done]').forEach(b => b.addEventListener('click', async () => {
        const r = all.find(x => x.id === b.dataset.reqDone);
        if (!r) return;
        await store.upsertRecord('v2_requisitions', 'requisitions', { ...r, status: 'concluido', updated_at: new Date().toISOString() });
        showToast('Requisição concluída!', 'success');
        renderRequisitions(container);
    }));
    container.querySelectorAll('[data-req-edit]').forEach(b => b.addEventListener('click', () => {
        const r = all.find(x => x.id === b.dataset.reqEdit);
        if (r) openReqModal(r, () => renderRequisitions(container));
    }));
    container.querySelectorAll('[data-req-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Cancelar esta requisição?')) return;
        await store.softDeleteRecord('v2_requisitions', 'requisitions', b.dataset.reqDel, { status: 'cancelado', updated_at: new Date().toISOString() }, 'id', false);
        renderRequisitions(container);
    }));
}

function openReqModal(existing, onSaved, initialImageFile = null) {
    const rooms = (store.state.rooms || []).filter(r => r.active !== false);
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header">
                <h3><i class="fa-solid fa-wrench"></i> ${existing ? 'Editar Requisição PROINFRA' : 'Nova Requisição PROINFRA (Print SIGA ou Manual)'}</h3>
                <button class="btn-icon" id="rq-close"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="form-v2-req" class="modal-body form-stack">
                <div class="siga-paste-zone" id="rq-paste-zone" tabindex="0">
                    <div class="flex-between flex-wrap gap-sm">
                        <div>
                            <strong><i class="fa-solid fa-paste"></i> Cole o print do SIGA aqui (<code>Ctrl+V</code>) ou arraste a imagem</strong>
                            <div class="text-xs text-muted" id="rq-ocr-status">O sistema extrai automaticamente Nº da Requisição, Status, Data, Tipo de Serviço, Local, Requisitante e Descrição.</div>
                        </div>
                        <div class="flex-row gap-xs">
                            <label class="btn btn-xs btn-secondary" style="cursor:pointer;">
                                <i class="fa-solid fa-image"></i> Escolher Imagem
                                <input type="file" id="rq-file-in" accept="image/*" class="hidden">
                            </label>
                            <button type="button" class="btn btn-xs btn-ghost" id="rq-toggle-raw">Colar Texto</button>
                        </div>
                    </div>
                    <div id="rq-thumb-wrap" class="hidden mt-xs">
                        <img id="rq-thumb-img" src="" alt="Print SIGA" class="siga-thumb">
                    </div>
                    <div id="rq-raw-wrap" class="hidden mt-xs">
                        <textarea id="rq-raw-text" class="input" rows="3" placeholder="Cole aqui o texto copiado do SIGA para extrair os campos..."></textarea>
                        <button type="button" class="btn btn-xs btn-secondary mt-xs" id="rq-parse-raw-btn">Extrair Campos do Texto</button>
                    </div>
                </div>

                <div class="form-row">
                    <div class="form-group"><label>Nº da Requisição SIGA</label><input type="text" id="rq-num" class="input" value="${escapeHTML(existing?.number || '')}" placeholder="Ex: 4247112"></div>
                    <div class="form-group"><label>Data da Requisição</label><input type="date" id="rq-date" class="input" value="${escapeHTML((existing?.created_at || getLocalISODate()).slice(0, 10))}"></div>
                    <div class="form-group"><label>Status</label>
                        <select id="rq-status" class="input">
                            ${['pendente', 'em_andamento', 'concluido', 'triagem'].map(st => `<option value="${st}" ${existing?.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Setor PROINFRA (Tipo de serviço) *</label>
                        <select id="rq-sector" class="input" required>
                            <option value="">Selecione...</option>
                            ${PROINFRA_SECTORS.map(s => `<option value="${escapeHTML(s)}" ${existing?.sector === s ? 'selected' : ''}>${escapeHTML(s)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group"><label>Sala / Local *</label>
                        <select id="rq-room" class="input" required>
                            <option value="">Selecione...</option>
                            ${rooms.map(r => `<option value="${escapeHTML(r.code)}" ${existing?.room_code === r.code ? 'selected' : ''}>${escapeHTML(r.code)} (${escapeHTML(r.old_name || '')})</option>`).join('')}
                            <option value="Área Comum" ${existing?.room_code === 'Área Comum' ? 'selected' : ''}>Área Comum</option>
                        </select>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Requisitante / Solicitante *</label><input type="text" id="rq-resp" class="input" value="${escapeHTML(existing?.requester_name || (store.state.sessionUser ? store.getLoggedUserName() : ''))}" required></div>
                    <div class="form-group"><label>Pessoa Contato / Status SIGA (Obs.)</label><input type="text" id="rq-notes" class="input" value="${escapeHTML(existing?.notes || '')}" placeholder="Ex: Contato: ANDRÉ XANDÓ • LIBERADO PARA EXECUCAO"></div>
                </div>
                <div class="form-group"><label>Descrição *</label><textarea id="rq-desc" class="input" rows="3" required>${escapeHTML(existing?.description || '')}</textarea></div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" id="rq-cancel">Cancelar</button>
                    <button type="submit" class="btn btn-primary">Salvar Requisição</button>
                </div>
            </form>
        </div></div>
    `;

    let modalPasteHandler = null;
    const close = () => {
        if (modalPasteHandler) {
            document.removeEventListener('paste', modalPasteHandler);
            modalPasteHandler = null;
        }
        modalRoot.innerHTML = '';
    };
    modalRoot.querySelector('#rq-close').addEventListener('click', close);
    modalRoot.querySelector('#rq-cancel').addEventListener('click', close);

    const applyParsedFields = (parsed) => {
        if (!parsed) return;
        if (parsed.number) modalRoot.querySelector('#rq-num').value = parsed.number;
        if (parsed.date_iso) modalRoot.querySelector('#rq-date').value = parsed.date_iso;
        if (parsed.status) modalRoot.querySelector('#rq-status').value = parsed.status;
        if (parsed.sector) modalRoot.querySelector('#rq-sector').value = parsed.sector;
        if (parsed.room_code) {
            const roomSel = modalRoot.querySelector('#rq-room');
            const hasOption = Array.from(roomSel.options).some(o => o.value === parsed.room_code);
            roomSel.value = hasOption ? parsed.room_code : 'Área Comum';
        }
        if (parsed.requester_name) modalRoot.querySelector('#rq-resp').value = parsed.requester_name;
        if (parsed.description) modalRoot.querySelector('#rq-desc').value = parsed.description;

        const obsParts = [];
        if (parsed.contact_name) obsParts.push(`Contato: ${parsed.contact_name}`);
        if (parsed.siga_status) obsParts.push(`SIGA: ${parsed.siga_status}`);
        if (parsed.local_raw && modalRoot.querySelector('#rq-room').value === 'Área Comum') obsParts.push(`Local: ${parsed.local_raw}`);
        if (obsParts.length) modalRoot.querySelector('#rq-notes').value = obsParts.join(' • ');
    };

    const processImageFile = async (file) => {
        if (!file || !file.type.startsWith('image/')) return;
        const stEl = modalRoot.querySelector('#rq-ocr-status');
        const thumbWrap = modalRoot.querySelector('#rq-thumb-wrap');
        const thumbImg = modalRoot.querySelector('#rq-thumb-img');

        const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.readAsDataURL(file);
        });

        thumbImg.src = dataUrl;
        thumbWrap.classList.remove('hidden');

        const apiKey = localStorage.getItem('iad_v2_gemini_key') || '';
        if (apiKey.trim()) {
            stEl.textContent = 'Analisando print do SIGA via Gemini Vision...';
            try {
                const rawJson = await extractSigaRequisitionWithGemini(dataUrl, file.type || 'image/png', apiKey);
                if (rawJson) {
                    const mapped = mapStructuredSigaData(rawJson, store.state.rooms || ROOMS_SEED, PROINFRA_SECTORS);
                    applyParsedFields(mapped);
                    stEl.textContent = 'Campos extraídos com Gemini Vision! Revise e clique em Salvar.';
                    return;
                }
            } catch (_) {
                // Fallback transparente para Tesseract OCR
            }
        }

        stEl.textContent = 'Carregando leitor OCR local (Tesseract.js)...';
        try {
            await ensureTesseract();
            const res = await window.Tesseract.recognize(file, 'por', {
                logger: m => {
                    if (m.status === 'recognizing text') {
                        stEl.textContent = `Lendo print do SIGA (OCR): ${Math.round(m.progress * 100)}%`;
                    }
                }
            });
            const ocrText = res?.data?.text || '';
            const parsed = parseSigaRequisitionText(ocrText, store.state.rooms || ROOMS_SEED, PROINFRA_SECTORS);
            applyParsedFields(parsed);
            stEl.textContent = 'Leitura OCR concluída! Revise os campos preenchidos antes de salvar.';
        } catch (err) {
            stEl.textContent = `Não foi possível ler a imagem automaticamente (${err.message}). Preencha ou use "Colar Texto".`;
        }
    };

    const pasteZone = modalRoot.querySelector('#rq-paste-zone');
    const modalForm = modalRoot.querySelector('#form-v2-req');

    const onPaste = (e) => {
        const items = e.clipboardData?.items || [];
        for (const it of items) {
            if (it.type.startsWith('image/')) {
                e.preventDefault();
                processImageFile(it.getAsFile());
                return;
            }
        }
    };
    modalForm.addEventListener('paste', onPaste);
    modalPasteHandler = (e) => {
        if (!document.body.contains(modalForm)) {
            document.removeEventListener('paste', modalPasteHandler);
            modalPasteHandler = null;
            return;
        }
        onPaste(e);
    };
    document.addEventListener('paste', modalPasteHandler);
    pasteZone.addEventListener('dragover', (e) => { e.preventDefault(); pasteZone.classList.add('drag-over'); });
    pasteZone.addEventListener('dragleave', () => pasteZone.classList.remove('drag-over'));
    pasteZone.addEventListener('drop', (e) => {
        e.preventDefault();
        pasteZone.classList.remove('drag-over');
        const f = e.dataTransfer?.files?.[0];
        if (f) processImageFile(f);
    });

    modalRoot.querySelector('#rq-file-in').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) processImageFile(f);
    });

    modalRoot.querySelector('#rq-toggle-raw').addEventListener('click', () => {
        modalRoot.querySelector('#rq-raw-wrap').classList.toggle('hidden');
    });
    modalRoot.querySelector('#rq-parse-raw-btn').addEventListener('click', () => {
        const raw = modalRoot.querySelector('#rq-raw-text').value;
        const parsed = parseSigaRequisitionText(raw, store.state.rooms || ROOMS_SEED, PROINFRA_SECTORS);
        applyParsedFields(parsed);
        showToast('Campos extraídos do texto colado!', 'success');
    });

    if (initialImageFile) {
        processImageFile(initialImageFile);
    }

    modalRoot.querySelector('#form-v2-req').addEventListener('submit', async (e) => {
        e.preventDefault();
        const reqDate = modalRoot.querySelector('#rq-date').value;
        const createdAt = reqDate
            ? `${reqDate}T12:00:00.000Z`
            : (existing?.created_at || new Date().toISOString());

        const rec = {
            id: existing?.id || generateId('req'),
            number: modalRoot.querySelector('#rq-num').value.trim(),
            status: modalRoot.querySelector('#rq-status').value,
            sector: modalRoot.querySelector('#rq-sector').value,
            room_code: modalRoot.querySelector('#rq-room').value,
            requester_name: modalRoot.querySelector('#rq-resp').value.trim(),
            requester_email: existing?.requester_email || store.state.sessionUser?.email || '',
            responsible_sec: existing?.responsible_sec || store.getLoggedUserName(),
            notes: modalRoot.querySelector('#rq-notes').value.trim(),
            description: modalRoot.querySelector('#rq-desc').value.trim(),
            created_at: createdAt,
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_requisitions', 'requisitions', rec);
        await store.logAudit('REQ_SAVE', `Requisição ${rec.number || rec.id} (${rec.sector} / ${rec.room_code})`, 'v2_requisitions', rec.id);
        showToast('Requisição salva!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 3. ALMOXARIFADO APRIMORADO (MOVIMENTAÇÃO RÁPIDA + HISTÓRICO DETALHADO)
// ============================================================================
let invCategory = '';
let invSearch = '';
let invLowOnly = false;
let invLogFilter = 'all'; // 'all' | 'entrada' | 'saida'
let invLogSearch = '';
let invQuickDraft = { itemId: '', dir: 'saida', qty: 1, dest: '', notes: '' };

export function renderInventory(container) {
    const allItems = (store.state.inventory || []).filter(i => i.active !== false);
    const items = allItems
        .filter(i => !invCategory || i.category === invCategory)
        .filter(i => !invLowOnly || Number(i.qty) <= Number(i.min_qty ?? 3))
        .filter(i => !invSearch || normalizeStr(`${i.name} ${i.category} ${i.location} ${i.unit}`).includes(normalizeStr(invSearch)));

    const allLogs = store.state.inventoryLogs || [];
    const lowStockItems = allItems.filter(i => Number(i.qty) <= Number(i.min_qty ?? 3));
    const recentIn = allLogs.filter(lg => lg.movement_type === 'entrada').slice(0, 30);
    const recentOut = allLogs.filter(lg => lg.movement_type === 'saida').slice(0, 30);

    const filteredLogs = allLogs
        .filter(lg => invLogFilter === 'all' || lg.movement_type === invLogFilter)
        .filter(lg => !invLogSearch || normalizeStr(`${lg.item_name} ${lg.user_name} ${lg.notes}`).includes(normalizeStr(invLogSearch)))
        .slice(0, 50);

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-boxes-stacked"></i> Controle de Estoque IAD</span>
                <h1>Almoxarifado</h1>
                <p class="subtitle">Entrada e saída rápida de materiais, controle de destinatário e histórico completo de movimentações.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-inv-excel"><i class="fa-solid fa-file-excel"></i> Exportar Excel</button>
                <button class="btn btn-primary" id="btn-inv-new"><i class="fa-solid fa-plus"></i> Novo Material</button>
            </div>
        </div>

        <div class="kpi-grid">
            <div class="kpi-card">
                <div class="kpi-icon"><i class="fa-solid fa-boxes-stacked"></i></div>
                <div class="kpi-meta"><span class="kpi-value">${allItems.length}</span><span class="kpi-label">Materiais Cadastrados</span></div>
            </div>
            <div class="kpi-card kpi-terracotta">
                <div class="kpi-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
                <div class="kpi-meta"><span class="kpi-value">${lowStockItems.length}</span><span class="kpi-label">Estoque Baixo (≤ Mínimo)</span></div>
            </div>
            <div class="kpi-card kpi-charcoal">
                <div class="kpi-icon"><i class="fa-solid fa-arrow-down"></i></div>
                <div class="kpi-meta"><span class="kpi-value">${recentIn.length}</span><span class="kpi-label">Entradas Recentes</span></div>
            </div>
            <div class="kpi-card kpi-amber">
                <div class="kpi-icon"><i class="fa-solid fa-arrow-up"></i></div>
                <div class="kpi-meta"><span class="kpi-value">${recentOut.length}</span><span class="kpi-label">Saídas Recentes</span></div>
            </div>
        </div>

        <div class="card mb-lg">
            <div class="card-header">
                <h3><i class="fa-solid fa-bolt"></i> Movimentação Rápida (Entrada / Saída)</h3>
                <span id="inv-quick-preview" class="badge badge-neutral">Selecione um material</span>
            </div>
            <form id="form-inv-quick" class="card-body">
                <div class="form-row">
                    <div class="form-group" style="flex:2;min-width:210px;">
                        <label>Material *</label>
                        <select id="inv-q-item" class="input" required>
                            <option value="">Selecione o material...</option>
                            ${allItems.map(it => `<option value="${escapeHTML(it.id)}" ${invQuickDraft.itemId === it.id ? 'selected' : ''}>${escapeHTML(it.name)} (Saldo: ${it.qty} ${escapeHTML(it.unit)})</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group" style="max-width:170px;">
                        <label>Operação *</label>
                        <select id="inv-q-dir" class="input">
                            <option value="saida" ${invQuickDraft.dir === 'saida' ? 'selected' : ''}>Saída (-)</option>
                            <option value="entrada" ${invQuickDraft.dir === 'entrada' ? 'selected' : ''}>Entrada (+)</option>
                        </select>
                    </div>
                    <div class="form-group" style="max-width:190px;">
                        <label>Quantidade *</label>
                        <div class="flex-row gap-xs">
                            <input type="number" id="inv-q-qty" class="input" min="1" value="${escapeHTML(String(invQuickDraft.qty || 1))}" required>
                            <button type="button" class="btn btn-xs btn-secondary" data-q-bump="1">+1</button>
                            <button type="button" class="btn btn-xs btn-secondary" data-q-bump="5">+5</button>
                            <button type="button" class="btn btn-xs btn-secondary" data-q-bump="10">+10</button>
                        </div>
                    </div>
                </div>
                <div class="form-row mt-xs">
                    <div class="form-group">
                        <label>Quem retirou / Destino (órgão, servidor ou sala)</label>
                        <input type="text" id="inv-q-dest" class="input" value="${escapeHTML(invQuickDraft.dest)}" placeholder="Ex: Prof.ª Ana / Sala H01 / Secretaria PPG">
                    </div>
                    <div class="form-group">
                        <label>Observação</label>
                        <input type="text" id="inv-q-notes" class="input" value="${escapeHTML(invQuickDraft.notes)}" placeholder="Ex: Reposição semanal ou Entrega para evento">
                    </div>
                    <div class="form-group" style="max-width:210px;justify-content:flex-end;">
                        <button type="submit" class="btn btn-primary btn-full"><i class="fa-solid fa-check"></i> Registrar Movimentação</button>
                    </div>
                </div>
            </form>
        </div>

        <div class="dashboard-grid">
            <div class="card">
                <div class="card-header">
                    <h3>Materiais em Estoque (${items.length})</h3>
                    <div class="flex-row flex-wrap gap-xs">
                        <label class="checkbox-inline text-xs">
                            <input type="checkbox" id="inv-low-only" ${invLowOnly ? 'checked' : ''}>
                            <span>Apenas estoque baixo</span>
                        </label>
                        <input type="search" id="inv-search" class="input input-sm" placeholder="Buscar material..." value="${escapeHTML(invSearch)}" style="width:190px;">
                    </div>
                </div>
                <div class="card-body">
                    <div class="tabs-bar mb-md">
                        ${[['', 'Todos'], ['expediente', 'Expediente'], ['copa', 'Copa'], ['eletronicos', 'Eletrônicos'], ['limpeza', 'Limpeza'], ['outros', 'Outros']].map(([val, lbl]) => `
                            <button class="tab-pill ${invCategory === val ? 'active' : ''}" data-inv-cat="${val}">${lbl}</button>
                        `).join('')}
                    </div>

                    <div class="table-wrap">
                        ${items.length === 0 ? '<p class="empty-muted">Nenhum item encontrado neste filtro.</p>' : `
                        <table class="data-table">
                            <thead><tr><th>Material</th><th>Categoria</th><th>Saldo</th><th>Ações</th></tr></thead>
                            <tbody>
                                ${items.map(it => {
                                    const low = Number(it.qty) <= Number(it.min_qty ?? 3);
                                    return `
                                        <tr>
                                            <td>
                                                <strong>${escapeHTML(it.name)}</strong>
                                                <div class="text-xs text-muted">${escapeHTML(it.unit)} • Mín: ${it.min_qty ?? 3} • ${escapeHTML(it.location || 'Almoxarifado')}</div>
                                            </td>
                                            <td><span class="badge badge-neutral">${escapeHTML(it.category)}</span></td>
                                            <td><span class="badge ${low ? 'badge-danger' : 'badge-success'}">${it.qty} ${escapeHTML(it.unit)}</span></td>
                                            <td class="nowrap">
                                                <button class="btn btn-xs btn-secondary" data-inv-move="${escapeHTML(it.id)}" data-dir="saida">- Saída</button>
                                                <button class="btn btn-xs btn-primary" data-inv-move="${escapeHTML(it.id)}" data-dir="entrada">+ Entrada</button>
                                                <button class="btn-icon" data-inv-edit="${escapeHTML(it.id)}" title="Editar material"><i class="fa-solid fa-pen"></i></button>
                                            </td>
                                        </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>`}
                    </div>
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-clock-rotate-left"></i> Últimas Movimentações (${filteredLogs.length})</h3>
                    <input type="search" id="inv-log-search" class="input input-sm" placeholder="Buscar item, responsável, destino..." value="${escapeHTML(invLogSearch)}" style="width:210px;">
                </div>
                <div class="card-body">
                    <div class="tabs-bar mb-md">
                        <button class="tab-pill ${invLogFilter === 'all' ? 'active' : ''}" data-log-filter="all">Todas</button>
                        <button class="tab-pill ${invLogFilter === 'entrada' ? 'active' : ''}" data-log-filter="entrada">Entradas</button>
                        <button class="tab-pill ${invLogFilter === 'saida' ? 'active' : ''}" data-log-filter="saida">Saídas</button>
                    </div>
                    ${filteredLogs.length === 0 ? '<p class="empty-muted">Nenhuma movimentação registrada neste filtro.</p>' : `
                    <div class="compact-list">
                        ${filteredLogs.map(lg => `
                            <div class="compact-row">
                                <div>
                                    <strong>${escapeHTML(lg.item_name)}</strong>
                                    <div class="text-xs text-muted">${escapeHTML(lg.user_name)} • ${formatDateTimeBR(lg.created_at)}</div>
                                    ${lg.notes ? `<div class="text-xs">${escapeHTML(lg.notes)}</div>` : ''}
                                </div>
                                <span class="badge ${lg.movement_type === 'entrada' ? 'badge-success' : 'badge-amber'}">
                                    ${lg.qty_delta > 0 ? '+' : ''}${lg.qty_delta} → ${lg.qty_after}
                                </span>
                            </div>
                        `).join('')}
                    </div>`}
                </div>
            </div>
        </div>
    `;

    // Quick movement bar preview + submit
    const updateQuickPreview = () => {
        const itemId = container.querySelector('#inv-q-item').value;
        const dir = container.querySelector('#inv-q-dir').value;
        const qtyVal = parseInt(container.querySelector('#inv-q-qty').value, 10) || 0;
        invQuickDraft.itemId = itemId;
        invQuickDraft.dir = dir;
        invQuickDraft.qty = qtyVal || 1;
        const badge = container.querySelector('#inv-quick-preview');
        const item = allItems.find(x => x.id === itemId);
        if (!item) {
            badge.className = 'badge badge-neutral';
            badge.textContent = 'Selecione um material';
            return;
        }
        const delta = dir === 'entrada' ? qtyVal : -qtyVal;
        const nextQty = Math.max(0, Number(item.qty) + delta);
        badge.className = `badge ${dir === 'entrada' ? 'badge-success' : 'badge-amber'}`;
        badge.textContent = `Saldo: ${item.qty} → Novo: ${nextQty} ${item.unit}`;
    };

    container.querySelector('#inv-q-item')?.addEventListener('change', updateQuickPreview);
    container.querySelector('#inv-q-dir')?.addEventListener('change', updateQuickPreview);
    container.querySelector('#inv-q-qty')?.addEventListener('input', updateQuickPreview);
    container.querySelector('#inv-q-dest')?.addEventListener('input', (e) => { invQuickDraft.dest = e.target.value; });
    container.querySelector('#inv-q-notes')?.addEventListener('input', (e) => { invQuickDraft.notes = e.target.value; });
    updateQuickPreview();
    container.querySelectorAll('[data-q-bump]').forEach(b => {
        b.addEventListener('click', () => {
            const inp = container.querySelector('#inv-q-qty');
            inp.value = (parseInt(inp.value, 10) || 0) + Number(b.dataset.qBump);
            updateQuickPreview();
        });
    });

    container.querySelector('#form-inv-quick')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const itemId = container.querySelector('#inv-q-item').value;
        const dir = container.querySelector('#inv-q-dir').value;
        const qtyAbs = parseInt(container.querySelector('#inv-q-qty').value, 10);
        const dest = container.querySelector('#inv-q-dest').value.trim();
        const obs = container.querySelector('#inv-q-notes').value.trim();

        const item = allItems.find(x => x.id === itemId);
        if (!item || isNaN(qtyAbs) || qtyAbs <= 0) {
            return showToast('Selecione o material e informe uma quantidade válida.', 'warning');
        }
        if (dir === 'saida' && qtyAbs > Number(item.qty)) {
            return showToast(`Quantidade maior que o saldo atual (${item.qty}).`, 'warning');
        }

        const delta = dir === 'entrada' ? qtyAbs : -qtyAbs;
        const nextQty = Math.max(0, Number(item.qty) + delta);
        const combinedNotes = [dest ? `Destino/Retirada: ${dest}` : '', obs].filter(Boolean).join(' • ');

        await store.upsertRecord('v2_inventory', 'inventory', {
            ...item,
            qty: nextQty,
            last_modified: new Date().toISOString()
        });
        await store.upsertRecord('v2_inventory_logs', 'inventoryLogs', {
            id: generateId('ilog'),
            inventory_id: item.id,
            item_name: item.name,
            movement_type: dir,
            qty_delta: delta,
            qty_after: nextQty,
            user_name: store.getLoggedUserName(),
            notes: combinedNotes,
            created_at: new Date().toISOString()
        });
        invQuickDraft = { itemId: '', dir: 'saida', qty: 1, dest: '', notes: '' };
        showToast(`Movimentação registrada: ${item.name} → ${nextQty} ${item.unit}`, 'success');
        renderInventory(container);
    });

    // Filters and buttons
    container.querySelectorAll('[data-inv-cat]').forEach(b => b.addEventListener('click', () => { invCategory = b.dataset.invCat; renderInventory(container); }));
    container.querySelector('#inv-low-only')?.addEventListener('change', (e) => { invLowOnly = e.target.checked; renderInventory(container); });
    const invSearchEl = container.querySelector('#inv-search');
    invSearchEl?.addEventListener('input', (e) => {
        invSearch = e.target.value;
        renderInventory(container);
        const again = container.querySelector('#inv-search');
        again?.focus();
        again?.setSelectionRange(invSearch.length, invSearch.length);
    });

    container.querySelectorAll('[data-log-filter]').forEach(b => b.addEventListener('click', () => { invLogFilter = b.dataset.logFilter; renderInventory(container); }));
    const invLogSearchEl = container.querySelector('#inv-log-search');
    invLogSearchEl?.addEventListener('input', (e) => {
        invLogSearch = e.target.value;
        renderInventory(container);
        const again = container.querySelector('#inv-log-search');
        again?.focus();
        again?.setSelectionRange(invLogSearch.length, invLogSearch.length);
    });

    container.querySelector('#btn-inv-new')?.addEventListener('click', () => openInventoryItemModal(null, () => renderInventory(container)));
    container.querySelector('#btn-inv-excel')?.addEventListener('click', () => {
        if (!allItems.length) return showToast('Almoxarifado vazio.', 'warning');
        exportExcelOrCSV('almoxarifado_iad.xlsx', allItems.map(it => ({
            Material: it.name,
            Categoria: it.category,
            Quantidade: it.qty,
            Minimo: it.min_qty ?? 3,
            Unidade: it.unit,
            Localizacao: it.location || 'Almoxarifado IAD'
        })));
    });

    container.querySelectorAll('[data-inv-edit]').forEach(b => b.addEventListener('click', () => {
        const it = allItems.find(x => x.id === b.dataset.invEdit);
        if (it) openInventoryItemModal(it, () => renderInventory(container));
    }));

    container.querySelectorAll('[data-inv-move]').forEach(b => b.addEventListener('click', () => {
        const it = allItems.find(x => x.id === b.dataset.invMove);
        if (it) openInventoryMoveModal(it, b.dataset.dir, () => renderInventory(container));
    }));
}

function openInventoryItemModal(existing, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header"><h3>${existing ? 'Editar Material' : 'Novo Item de Almoxarifado'}</h3><button class="btn-icon" id="iv-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-inv" class="modal-body form-stack">
                <div class="form-group"><label>Nome do Material *</label><input type="text" id="iv-name" class="input" value="${escapeHTML(existing?.name || '')}" required></div>
                <div class="form-row">
                    <div class="form-group"><label>Categoria</label><select id="iv-cat" class="input">
                        ${['expediente', 'copa', 'eletronicos', 'limpeza', 'outros'].map(c => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
                    </select></div>
                    <div class="form-group"><label>Unidade</label><input type="text" id="iv-unit" class="input" value="${escapeHTML(existing?.unit || 'Unidade')}"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Quantidade ${existing ? 'Atual' : 'Inicial'}</label><input type="number" id="iv-qty" class="input" min="0" value="${existing?.qty ?? 0}" ${existing ? 'readonly' : ''}></div>
                    <div class="form-group"><label>Estoque Mínimo (Alerta)</label><input type="number" id="iv-min" class="input" min="0" value="${existing?.min_qty ?? 3}"></div>
                </div>
                <div class="form-group"><label>Localização</label><input type="text" id="iv-loc" class="input" value="${escapeHTML(existing?.location || 'Almoxarifado IAD')}"></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="iv-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Item</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#iv-close').addEventListener('click', close);
    modalRoot.querySelector('#iv-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-inv').addEventListener('submit', async (e) => {
        e.preventDefault();
        const item = {
            id: existing?.id || generateId('inv'),
            name: modalRoot.querySelector('#iv-name').value.trim(),
            category: modalRoot.querySelector('#iv-cat').value,
            unit: modalRoot.querySelector('#iv-unit').value.trim() || 'Unidade',
            qty: existing ? existing.qty : (parseInt(modalRoot.querySelector('#iv-qty').value, 10) || 0),
            min_qty: parseInt(modalRoot.querySelector('#iv-min').value, 10) || 3,
            location: modalRoot.querySelector('#iv-loc').value.trim() || 'Almoxarifado IAD',
            active: true,
            last_modified: new Date().toISOString()
        };
        await store.upsertRecord('v2_inventory', 'inventory', item);
        showToast(existing ? 'Material atualizado!' : 'Item adicionado ao almoxarifado!', 'success');
        close();
        onSaved();
    });
}

function openInventoryMoveModal(item, dir, onSaved) {
    const isEntry = dir === 'entrada';
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card">
            <div class="modal-header">
                <h3><i class="fa-solid fa-boxes-stacked"></i> ${isEntry ? 'Registrar Entrada (+)' : 'Registrar Saída (-)'} — ${escapeHTML(item.name)}</h3>
                <button class="btn-icon" id="im-close"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="form-v2-inv-move" class="modal-body form-stack">
                <div class="info-note" id="im-preview">Saldo atual: <strong>${item.qty} ${escapeHTML(item.unit || 'Unidade')}</strong></div>
                <div class="form-group">
                    <label>Quantidade *</label>
                    <input type="number" id="im-qty" class="input" min="1" ${!isEntry ? `max="${Math.max(0, Number(item.qty))}"` : ''} value="1" required>
                </div>
                <div class="form-group">
                    <label>Quem retirou / Destino (Opcional)</label>
                    <input type="text" id="im-dest" class="input" placeholder="Ex: Prof. João / Sala J01">
                </div>
                <div class="form-group">
                    <label>Observação (Opcional)</label>
                    <input type="text" id="im-notes" class="input" placeholder="Ex: Reposição PROINFRA">
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" id="im-cancel">Cancelar</button>
                    <button type="submit" class="btn btn-primary">${isEntry ? 'Confirmar Entrada' : 'Confirmar Saída'}</button>
                </div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#im-close').addEventListener('click', close);
    modalRoot.querySelector('#im-cancel').addEventListener('click', close);
    modalRoot.querySelector('#im-qty').addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10) || 0;
        const next = Math.max(0, Number(item.qty) + (isEntry ? val : -val));
        modalRoot.querySelector('#im-preview').innerHTML = `Saldo atual: <strong>${item.qty}</strong> → Novo saldo: <strong>${next} ${escapeHTML(item.unit || 'Unidade')}</strong>`;
    });
    modalRoot.querySelector('#form-v2-inv-move').addEventListener('submit', async (e) => {
        e.preventDefault();
        const deltaAbs = parseInt(modalRoot.querySelector('#im-qty').value, 10);
        if (isNaN(deltaAbs) || deltaAbs <= 0) {
            return showToast('Informe uma quantidade válida maior que zero.', 'warning');
        }
        if (!isEntry && deltaAbs > Number(item.qty)) {
            return showToast(`Quantidade maior que o saldo atual (${item.qty}).`, 'warning');
        }
        const delta = isEntry ? deltaAbs : -deltaAbs;
        const nextQty = Math.max(0, Number(item.qty) + delta);
        const dest = modalRoot.querySelector('#im-dest').value.trim();
        const obs = modalRoot.querySelector('#im-notes').value.trim();
        const notes = [dest ? `Destino/Retirada: ${dest}` : '', obs].filter(Boolean).join(' • ');

        await store.upsertRecord('v2_inventory', 'inventory', {
            ...item,
            qty: nextQty,
            last_modified: new Date().toISOString()
        });
        await store.upsertRecord('v2_inventory_logs', 'inventoryLogs', {
            id: generateId('ilog'),
            inventory_id: item.id,
            item_name: item.name,
            movement_type: dir,
            qty_delta: delta,
            qty_after: nextQty,
            user_name: store.getLoggedUserName(),
            notes,
            created_at: new Date().toISOString()
        });
        showToast(`Estoque atualizado: ${item.name} → ${nextQty}`, 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 4. CONTRATOS & TERCEIRIZADOS (ALERTA <= 120d + EMAIL 1 ABA)
// ============================================================================
export function renderContracts(container) {
    const contracts = (store.state.contracts || []).filter(c => c.active !== false);
    const today = new Date();
    const expiring = contracts.filter(c => {
        if (!c.validity_date) return false;
        const days = Math.ceil((new Date(`${c.validity_date}T12:00:00`) - today) / (1000 * 60 * 60 * 24));
        return days >= 0 && days <= 120;
    });

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-file-contract"></i> Gestão Contratual</span>
                <h1>Contratos e Terceirizados</h1>
                <p class="subtitle">Monitoramento de vigências (alerta automático de 120 dias), fiscais, processos SEI e renovação.</p>
            </div>
            <div class="header-actions">
                <button type="button" class="btn btn-secondary" id="btn-sync-legacy-contracts"><i class="fa-solid fa-arrows-rotate"></i> Sincronizar do Sistema Atual</button>
                <button type="button" class="btn btn-primary" id="btn-new-contract"><i class="fa-solid fa-plus"></i> Novo Contrato</button>
            </div>
        </div>

        ${store.state.contractsFromLegacy ? `
            <div class="banner-alert banner-info mb-md">
                <i class="fa-solid fa-database"></i>
                <div style="flex:1;">
                    <strong>Dados exibidos em leitura do Sistema Atual (v1):</strong> A tabela <code>v2_contracts</code> ainda não possui registros salvos. Salve uma cópia independente para editar ou gerenciar livremente na v2.0.
                </div>
                <button type="button" class="btn btn-sm btn-primary" id="btn-banner-sync-legacy-contracts"><i class="fa-solid fa-cloud-arrow-down"></i> Salvar na Base v2</button>
            </div>
        ` : ''}

        ${expiring.length > 0 ? `
        <div class="banner-alert banner-warning mb-md">
            <i class="fa-solid fa-triangle-exclamation"></i>
            <div><strong>${expiring.length} contrato(s) vencendo em até 120 dias:</strong> ${expiring.map(c => `${escapeHTML(c.company)} (${formatDateBR(c.validity_date)})`).join(' • ')}</div>
        </div>` : ''}

        <div class="card"><div class="card-body table-wrap">
            ${contracts.length === 0 ? '<p class="empty-muted p-lg">Nenhum contrato cadastrado.</p>' : `
            <table class="data-table">
                <thead><tr><th>Contratada</th><th>Nº Contrato</th><th>Vigência</th><th>Responsável / Suplente</th><th>Tipo</th><th>SEI</th><th>Ações</th></tr></thead>
                <tbody>
                    ${contracts.map(c => {
                        const seiLink = sanitizeUrl(c.process_sei);
                        return `
                            <tr>
                                <td><strong>${escapeHTML(c.company)}</strong><div class="text-xs text-muted">${escapeHTML(c.email || '')}</div></td>
                                <td>${escapeHTML(c.number || '—')}</td>
                                <td class="nowrap">${formatDateBR(c.validity_date)}</td>
                                <td>${escapeHTML(c.responsible || '—')}<div class="text-xs text-muted">${c.alternate ? 'Supl.: ' + escapeHTML(c.alternate) : ''}</div></td>
                                <td><span class="badge badge-neutral">${escapeHTML(c.type || 'F')}</span></td>
                                <td>${seiLink ? `<a href="${escapeHTML(seiLink)}" target="_blank" rel="noopener" class="badge badge-info">SEI</a>` : escapeHTML(c.process_sei || '—')}</td>
                                <td class="nowrap">
                                    <button class="btn-icon" data-ct-mail="${escapeHTML(c.id)}" title="Solicitar Renovação por E-mail"><i class="fa-solid fa-envelope"></i></button>
                                    <button class="btn-icon" data-ct-edit="${escapeHTML(c.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                                    <button class="btn-icon text-danger" data-ct-del="${escapeHTML(c.id)}" title="Excluir"><i class="fa-solid fa-trash"></i></button>
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    const runSyncLegacyContracts = async (btn) => {
        if (btn) btn.disabled = true;
        const res = await store.importLegacyContractsToV2();
        if (btn) btn.disabled = false;
        if (!res.success) {
            return showToast(res.message || 'Nenhum contrato encontrado no sistema atual.', 'warning');
        }
        if (res.imported > 0) {
            showToast(`${res.imported} contrato(s) importado(s) para a base v2!`, 'success');
        } else {
            showToast('Todos os contratos do sistema atual já estão sincronizados na base v2.', 'info');
        }
        renderContracts(container);
    };

    container.querySelector('#btn-sync-legacy-contracts')?.addEventListener('click', (e) => runSyncLegacyContracts(e.currentTarget));
    container.querySelector('#btn-banner-sync-legacy-contracts')?.addEventListener('click', (e) => runSyncLegacyContracts(e.currentTarget));
    container.querySelector('#btn-new-contract').addEventListener('click', () => openContractModal(null, () => renderContracts(container)));
    container.querySelectorAll('[data-ct-edit]').forEach(b => b.addEventListener('click', () => {
        const c = contracts.find(x => x.id === b.dataset.ctEdit);
        if (c) openContractModal(c, () => renderContracts(container));
    }));
    container.querySelectorAll('[data-ct-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Inativar este contrato?')) return;
        if (store.state.contractsFromLegacy) {
            const syncRes = await store.importLegacyContractsToV2();
            if (!syncRes.success) {
                return showToast(syncRes.message || 'Falha ao salvar cópia na base v2 antes de inativar.', 'error');
            }
        }
        await store.softDeleteRecord('v2_contracts', 'contracts', b.dataset.ctDel, { active: false });
        renderContracts(container);
    }));
    container.querySelectorAll('[data-ct-mail]').forEach(b => b.addEventListener('click', () => {
        const c = contracts.find(x => x.id === b.dataset.ctMail);
        if (!c) return;
        const subject = `Renovação de Contrato Nº ${c.number || ''} - ${c.company}`;
        const body = `Prezados,\n\nSolicitamos o envio da documentação necessária para renovação do contrato nº ${c.number || '____'}, referente ao processo ${c.process_sei || '____'}.\n\n1. Ofício manifestando concordância quanto à prorrogação;\n2. SICAF, TCU, CADIN, CNIA e Declaração art. 7º XXXIII CF;\n3. Contrato Social atualizado.\n\nAtenciosamente,\nSecretaria do IAD/UFJF`;
        const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(c.email || '')}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        window.open(url, '_blank');
    }));
}

function openContractModal(existing, onSaved) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active"><div class="modal-card modal-lg">
            <div class="modal-header"><h3>${existing ? 'Editar Contrato' : 'Novo Contrato'}</h3><button class="btn-icon" id="ct-close"><i class="fa-solid fa-xmark"></i></button></div>
            <form id="form-v2-ct" class="modal-body form-stack">
                <div class="form-row">
                    <div class="form-group"><label>Empresa Contratada *</label><input type="text" id="ct-comp" class="input" value="${escapeHTML(existing?.company || '')}" required></div>
                    <div class="form-group"><label>E-mail</label><input type="email" id="ct-mail" class="input" value="${escapeHTML(existing?.email || '')}"></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Nº Contrato</label><input type="text" id="ct-num" class="input" value="${escapeHTML(existing?.number || '')}"></div>
                    <div class="form-group"><label>Vigência</label><input type="date" id="ct-val" class="input" value="${escapeHTML(existing?.validity_date || '')}"></div>
                    <div class="form-group"><label>Tipo</label><select id="ct-type" class="input"><option value="F" ${existing?.type === 'F' ? 'selected' : ''}>Fiscal (F)</option><option value="G" ${existing?.type === 'G' ? 'selected' : ''}>Gestor (G)</option><option value="S" ${existing?.type === 'S' ? 'selected' : ''}>Serviço (S)</option></select></div>
                </div>
                <div class="form-row">
                    <div class="form-group"><label>Responsável</label><input type="text" id="ct-resp" class="input" value="${escapeHTML(existing?.responsible || '')}"></div>
                    <div class="form-group"><label>Suplente</label><input type="text" id="ct-alt" class="input" value="${escapeHTML(existing?.alternate || '')}"></div>
                    <div class="form-group"><label>Processo / Link SEI</label><input type="text" id="ct-sei" class="input" value="${escapeHTML(existing?.process_sei || '')}"></div>
                </div>
                <div class="form-group"><label>Observações</label><textarea id="ct-notes" class="input" rows="2">${escapeHTML(existing?.notes || '')}</textarea></div>
                <div class="modal-footer"><button type="button" class="btn btn-secondary" id="ct-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Salvar Contrato</button></div>
            </form>
        </div></div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#ct-close').addEventListener('click', close);
    modalRoot.querySelector('#ct-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-ct').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (store.state.contractsFromLegacy) {
            const syncRes = await store.importLegacyContractsToV2();
            if (!syncRes.success) {
                return showToast(syncRes.message || 'Falha ao salvar cópia na base v2 antes de editar.', 'error');
            }
        }
        const rec = {
            id: existing?.id || generateId('ct'),
            company: modalRoot.querySelector('#ct-comp').value.trim(),
            email: modalRoot.querySelector('#ct-mail').value.trim(),
            number: modalRoot.querySelector('#ct-num').value.trim(),
            validity_date: modalRoot.querySelector('#ct-val').value || null,
            type: modalRoot.querySelector('#ct-type').value,
            responsible: modalRoot.querySelector('#ct-resp').value.trim(),
            alternate: modalRoot.querySelector('#ct-alt').value.trim(),
            process_sei: modalRoot.querySelector('#ct-sei').value.trim(),
            notes: modalRoot.querySelector('#ct-notes').value.trim(),
            active: true,
            created_at: existing?.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_contracts', 'contracts', rec);
        showToast('Contrato salvo!', 'success');
        close();
        onSaved();
    });
}

// ============================================================================
// 5. INTERRUPÇÕES DE SERVIÇOS (LUZ, INTERNET, ELEVADOR, ÁGUA)
// ============================================================================
export function renderInterruptions(container) {
    const list = (store.state.interruptions || []).filter(i => i.active !== false);
    const totals = { Luz: 0, Internet: 0, Elevador: 0 };

    const calcMin = (d, u) => {
        if (!d || !u) return 0;
        const [h1, m1] = d.split(':').map(Number);
        const [h2, m2] = u.split(':').map(Number);
        let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
        if (diff < 0) diff += 1440;
        return diff;
    };
    const fmtMin = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;

    list.forEach(i => {
        if (totals[i.service] !== undefined) totals[i.service] += calcMin(i.time_down, i.time_up);
    });

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-bolt"></i> Registro Predial</span>
                <h1>Interrupções de Serviços</h1>
                <p class="subtitle">Monitoramento de quedas de energia, internet, elevador e abastecimento de água no IAD.</p>
            </div>
        </div>

        <div class="kpi-grid mb-lg">
            <div class="kpi-card kpi-amber"><div class="kpi-icon"><i class="fa-solid fa-lightbulb"></i></div><div class="kpi-meta"><span class="kpi-value">${fmtMin(totals.Luz)}</span><span class="kpi-label">Total sem Luz</span></div></div>
            <div class="kpi-card kpi-terracotta"><div class="kpi-icon"><i class="fa-solid fa-wifi"></i></div><div class="kpi-meta"><span class="kpi-value">${fmtMin(totals.Internet)}</span><span class="kpi-label">Total sem Internet</span></div></div>
            <div class="kpi-card kpi-charcoal"><div class="kpi-icon"><i class="fa-solid fa-elevator"></i></div><div class="kpi-meta"><span class="kpi-value">${fmtMin(totals.Elevador)}</span><span class="kpi-label">Total Elevador Parado</span></div></div>
        </div>

        <div class="dashboard-grid">
            <div class="card">
                <div class="card-header"><h3>Registrar Nova Ocorrência</h3></div>
                <div class="card-body">
                    <form id="form-v2-int" class="form-stack">
                        <div class="form-row">
                            <div class="form-group"><label>Data *</label><input type="date" id="int-date" class="input" value="${getLocalISODate()}" required></div>
                            <div class="form-group"><label>Serviço *</label><select id="int-svc" class="input"><option value="Luz">Luz / Energia</option><option value="Internet">Internet / Rede</option><option value="Elevador">Elevador</option><option value="Água">Água</option></select></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Hora da Queda *</label><input type="time" id="int-down" class="input" required></div>
                            <div class="form-group"><label>Hora do Retorno</label><input type="time" id="int-up" class="input"></div>
                        </div>
                        <div class="form-group"><label>Observações</label><input type="text" id="int-notes" class="input" placeholder="Ex: Queda em todo o Bloco F"></div>
                        <button type="submit" class="btn btn-primary">Registrar Interrupção</button>
                    </form>
                </div>
            </div>

            <div class="card">
                <div class="card-header"><h3>Histórico de Interrupções (${list.length})</h3></div>
                <div class="card-body table-wrap">
                    ${list.length === 0 ? '<p class="empty-muted">Nenhuma interrupção registrada.</p>' : `
                    <table class="data-table">
                        <thead><tr><th>Data</th><th>Serviço</th><th>Queda → Retorno</th><th>Duração</th><th>Ação</th></tr></thead>
                        <tbody>
                            ${list.map(i => `
                                <tr>
                                    <td>${formatDateBR(i.interruption_date)}</td>
                                    <td><strong>${escapeHTML(i.service)}</strong></td>
                                    <td>${escapeHTML(i.time_down)} → ${escapeHTML(i.time_up || 'Em aberto')}</td>
                                    <td>${i.time_up ? fmtMin(calcMin(i.time_down, i.time_up)) : '—'}</td>
                                    <td><button class="btn-icon text-danger" data-int-del="${escapeHTML(i.id)}"><i class="fa-solid fa-trash"></i></button></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>`}
                </div>
            </div>
        </div>
    `;

    container.querySelector('#form-v2-int').addEventListener('submit', async (e) => {
        e.preventDefault();
        const rec = {
            id: generateId('int'),
            interruption_date: container.querySelector('#int-date').value,
            service: container.querySelector('#int-svc').value,
            time_down: container.querySelector('#int-down').value,
            time_up: container.querySelector('#int-up').value || '',
            notes: container.querySelector('#int-notes').value.trim(),
            active: true,
            created_by: store.getLoggedUserName(),
            created_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_interruptions', 'interruptions', rec);
        showToast('Interrupção registrada!', 'success');
        renderInterruptions(container);
    });

    container.querySelectorAll('[data-int-del]').forEach(b => b.addEventListener('click', async () => {
        await store.softDeleteRecord('v2_interruptions', 'interruptions', b.dataset.intDel, { active: false });
        renderInterruptions(container);
    }));
}

function exportExcelOrCSV(filename, rows) {
    if (window.XLSX) {
        const ws = window.XLSX.utils.json_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Dados');
        window.XLSX.writeFile(wb, filename);
        return;
    }
    const headers = Object.keys(rows[0] || {});
    const csv = '\ufeff' + [headers.join(';'), ...rows.map(r => headers.map(h => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename.replace(/\.xlsx$/, '.csv');
    a.click();
}
