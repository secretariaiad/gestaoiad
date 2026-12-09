/**
 * Portal do Usuário Simples — Solicitações (Manutenção/PROINFRA, Pré-Empréstimo e Minhas Solicitações)
 */

import { store } from '../services/store.js';
import { PROINFRA_SECTORS } from '../data/proinfra-sectors-seed.js';
import { escapeHTML, formatDateBR, formatDateTimeBR, generateId, getLocalISODate, showToast } from '../utils/dom.js';

export function renderPortalRequests(container, navigateTo, openAuthModal) {
    const user = store.state.sessionUser;
    if (!user) {
        container.innerHTML = `
            <div class="empty-hero card">
                <i class="fa-solid fa-lock"></i>
                <h2>Acesso Restrito a Usuários Autenticados</h2>
                <p>Faça login com seu e-mail institucional ou SIAPE para solicitar reservas de sala, chamados de manutenção (PROINFRA) e pré-empréstimos de equipamentos.</p>
                <div class="flex-center gap-sm mt-md">
                    <button class="btn btn-primary" id="portal-btn-login"><i class="fa-solid fa-right-to-bracket"></i> Entrar / Solicitar Acesso</button>
                    <button class="btn btn-secondary" data-nav="agenda"><i class="fa-solid fa-calendar"></i> Consultar Agenda Pública</button>
                </div>
            </div>
        `;
        container.querySelector('#portal-btn-login')?.addEventListener('click', openAuthModal);
        container.querySelector('[data-nav="agenda"]')?.addEventListener('click', () => navigateTo('agenda'));
        return;
    }

    const email = (user.email || '').toLowerCase();
    const myBookings = (store.state.bookings || []).filter(b => (b.requester_email || '').toLowerCase() === email);
    const myReqs = (store.state.requisitions || []).filter(r => (r.requester_email || '').toLowerCase() === email);
    const myLoans = (store.state.loans || []).filter(l => (l.requester_email || '').toLowerCase() === email);

    const physicalRooms = (store.state.rooms || []).filter(r => r.active !== false && !r.code.startsWith('WC'));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-user-check"></i> Portal de Serviços IAD</span>
                <h1>Minhas Solicitações & Pedidos</h1>
                <p class="subtitle">Acompanhe reservas de sala, chamados de manutenção e pré-empréstimos de equipamentos.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-primary" data-nav="agenda"><i class="fa-solid fa-calendar-plus"></i> Solicitar Reserva de Sala</button>
            </div>
        </div>

        <div class="portal-forms-grid mb-lg">
            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-screwdriver-wrench"></i> Solicitar Manutenção / PROINFRA</h3>
                </div>
                <div class="card-body">
                    <form id="portal-req-form" class="form-stack">
                        <div class="form-row">
                            <div class="form-group">
                                <label>Setor / Tipo de Serviço *</label>
                                <select id="portal-req-sector" class="input" required>
                                    <option value="">Selecione...</option>
                                    ${PROINFRA_SECTORS.map(sec => `<option value="${escapeHTML(sec)}">${escapeHTML(sec)}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group">
                                <label>Sala / Local *</label>
                                <select id="portal-req-room" class="input" required>
                                    <option value="">Selecione...</option>
                                    ${physicalRooms.map(r => `<option value="${escapeHTML(r.code)}">${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.location)}</option>`).join('')}
                                    <option value="Área Comum / Corredor">Área Comum / Corredor</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group">
                            <label>Descrição do Problema *</label>
                            <textarea id="portal-req-desc" class="input" rows="2" placeholder="Descreva com clareza o ocorrido (ex: lâmpada queimada, vazamento, projetor sem imagem)..." required></textarea>
                        </div>
                        <button type="submit" class="btn btn-primary"><i class="fa-solid fa-paper-plane"></i> Enviar para Triagem da Secretaria</button>
                    </form>
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-handshake"></i> Pré-Solicitar Empréstimo de Equipamento</h3>
                </div>
                <div class="card-body">
                    <div class="info-note mb-sm">
                        <i class="fa-solid fa-circle-info"></i> A pré-solicitação agiliza seu atendimento; a retirada e assinatura do termo são confirmadas presencialmente na Secretaria.
                    </div>
                    <form id="portal-loan-form" class="form-stack">
                        <div class="form-row">
                            <div class="form-group">
                                <label>Equipamento / Material *</label>
                                <input type="text" id="portal-loan-material" class="input" placeholder="Ex: Projetor, Cabo HDMI, Extensão" required>
                            </div>
                            <div class="form-group" style="max-width: 110px;">
                                <label>Qtd *</label>
                                <input type="number" id="portal-loan-qty" class="input" min="1" value="1" required>
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <label>Destino / Sala de Uso *</label>
                                <input type="text" id="portal-loan-dest" class="input" placeholder="Ex: Sala H01 / Auditório F05" required>
                            </div>
                            <div class="form-group">
                                <label>Previsão de Devolução *</label>
                                <input type="date" id="portal-loan-return" class="input" min="${getLocalISODate()}" required>
                            </div>
                        </div>
                        <button type="submit" class="btn btn-secondary"><i class="fa-solid fa-paper-plane"></i> Enviar Pré-Solicitação</button>
                    </form>
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-list-check"></i> Acompanhamento dos Meus Pedidos</h3>
            </div>
            <div class="card-body">
                <div class="tabs-bar mb-md">
                    <button class="tab-pill active" data-portal-tab="bookings">Reservas de Sala (${myBookings.length})</button>
                    <button class="tab-pill" data-portal-tab="reqs">Manutenção / PROINFRA (${myReqs.length})</button>
                    <button class="tab-pill" data-portal-tab="loans">Pré-Empréstimos (${myLoans.length})</button>
                </div>

                <div id="portal-tab-bookings" class="portal-tab-panel">
                    ${renderMyBookingsTable(myBookings)}
                </div>
                <div id="portal-tab-reqs" class="portal-tab-panel hidden">
                    ${renderMyReqsTable(myReqs)}
                </div>
                <div id="portal-tab-loans" class="portal-tab-panel hidden">
                    ${renderMyLoansTable(myLoans)}
                </div>
            </div>
        </div>
    `;

    container.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => navigateTo(b.dataset.nav)));

    // Tab switching
    container.querySelectorAll('[data-portal-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            container.querySelectorAll('[data-portal-tab]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            container.querySelectorAll('.portal-tab-panel').forEach(p => p.classList.add('hidden'));
            container.querySelector(`#portal-tab-${btn.dataset.portalTab}`)?.classList.remove('hidden');
        });
    });

    // Submit PROINFRA request
    container.querySelector('#portal-req-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const sector = container.querySelector('#portal-req-sector').value;
        const room_code = container.querySelector('#portal-req-room').value;
        const description = container.querySelector('#portal-req-desc').value.trim();

        const record = {
            id: generateId('req'),
            number: '',
            sector,
            room_code,
            description,
            requester_name: user.nome || user.name || user.email,
            requester_email: user.email || '',
            requester_user_id: user.id || '',
            responsible_sec: '',
            priority: 'Normal',
            status: 'triagem',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        await store.upsertRecord('v2_requisitions', 'requisitions', record);
        await store.logAudit('PORTAL_REQ', `Chamado enviado para triagem (${sector} / ${room_code})`, 'v2_requisitions', record.id);
        showToast('Solicitação enviada para triagem da Secretaria!', 'success');
        renderPortalRequests(container, navigateTo, openAuthModal);
    });

    // Submit Pre-loan
    container.querySelector('#portal-loan-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const material = container.querySelector('#portal-loan-material').value.trim();
        const qty = parseInt(container.querySelector('#portal-loan-qty').value, 10) || 1;
        const destination = container.querySelector('#portal-loan-dest').value.trim();
        const expected_return_date = container.querySelector('#portal-loan-return').value;

        const record = {
            id: generateId('loan'),
            material,
            qty,
            destination,
            requester_name: user.nome || user.name || user.email,
            requester_email: user.email || '',
            requester_user_id: user.id || '',
            expected_return_date,
            status: 'pre_solicitado',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        await store.upsertRecord('v2_loans', 'loans', record);
        await store.logAudit('PORTAL_PRE_LOAN', `Pré-empréstimo solicitado: ${material} (x${qty})`, 'v2_loans', record.id);
        showToast('Pré-solicitação registrada! Apresente-se à Secretaria para retirar.', 'success');
        renderPortalRequests(container, navigateTo, openAuthModal);
    });

    // Cancel actions (only own pending requests)
    container.querySelectorAll('[data-cancel-booking]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Cancelar esta solicitação de reserva?')) return;
            await store.softDeleteRecord('v2_bookings', 'bookings', btn.dataset.cancelBooking, {
                status: 'cancelado',
                updated_at: new Date().toISOString()
            }, 'id', false);
            showToast('Solicitação de reserva cancelada.', 'info');
            renderPortalRequests(container, navigateTo, openAuthModal);
        });
    });

    container.querySelectorAll('[data-cancel-req]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Cancelar este chamado de manutenção?')) return;
            await store.softDeleteRecord('v2_requisitions', 'requisitions', btn.dataset.cancelReq, {
                status: 'cancelado',
                updated_at: new Date().toISOString()
            }, 'id', false);
            showToast('Chamado cancelado.', 'info');
            renderPortalRequests(container, navigateTo, openAuthModal);
        });
    });

    container.querySelectorAll('[data-cancel-loan]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Cancelar esta pré-solicitação de empréstimo?')) return;
            await store.softDeleteRecord('v2_loans', 'loans', btn.dataset.cancelLoan, {
                status: 'cancelado',
                updated_at: new Date().toISOString()
            }, 'id', false);
            showToast('Pré-solicitação cancelada.', 'info');
            renderPortalRequests(container, navigateTo, openAuthModal);
        });
    });
}

function statusPill(status) {
    const map = {
        pendente: '<span class="badge badge-amber">Pendente</span>',
        triagem: '<span class="badge badge-amber">Em Triagem</span>',
        pre_solicitado: '<span class="badge badge-amber">Aguardando Retirada</span>',
        em_andamento: '<span class="badge badge-info">Em Andamento</span>',
        confirmado: '<span class="badge badge-success">Confirmado</span>',
        ativo: '<span class="badge badge-success">Emprestado</span>',
        concluido: '<span class="badge badge-success">Concluído</span>',
        devolvido: '<span class="badge badge-success">Devolvido</span>',
        rejeitado: '<span class="badge badge-danger">Rejeitado</span>',
        cancelado: '<span class="badge badge-neutral">Cancelado</span>'
    };
    return map[status] || `<span class="badge badge-neutral">${escapeHTML(status)}</span>`;
}

function renderMyBookingsTable(list) {
    if (!list.length) return '<p class="empty-muted">Você ainda não solicitou reservas de sala.</p>';
    return `
        <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Data</th><th>Horário</th><th>Sala</th><th>Finalidade</th><th>Status</th><th>Ação</th></tr></thead>
            <tbody>
                ${list.map(b => `
                    <tr>
                        <td>${formatDateBR(b.booking_date)}</td>
                        <td>${escapeHTML(b.start_time)} – ${escapeHTML(b.end_time)}</td>
                        <td><span class="badge badge-charcoal">${escapeHTML(b.room_code)}</span></td>
                        <td>${escapeHTML(b.title)}</td>
                        <td>${statusPill(b.status)}</td>
                        <td>${b.status === 'pendente' ? `<button class="btn btn-sm btn-ghost text-danger" data-cancel-booking="${escapeHTML(b.id)}">Cancelar</button>` : '—'}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table></div>
    `;
}

function renderMyReqsTable(list) {
    if (!list.length) return '<p class="empty-muted">Você não possui chamados de manutenção registrados.</p>';
    return `
        <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Data</th><th>Setor</th><th>Local</th><th>Descrição</th><th>Nº PROINFRA</th><th>Status</th><th>Ação</th></tr></thead>
            <tbody>
                ${list.map(r => `
                    <tr>
                        <td>${formatDateTimeBR(r.created_at)}</td>
                        <td>${escapeHTML(r.sector)}</td>
                        <td>${escapeHTML(r.room_code)}</td>
                        <td>${escapeHTML(r.description)}</td>
                        <td>${escapeHTML(r.number || '—')}</td>
                        <td>${statusPill(r.status)}</td>
                        <td>${r.status === 'triagem' ? `<button class="btn btn-sm btn-ghost text-danger" data-cancel-req="${escapeHTML(r.id)}">Cancelar</button>` : '—'}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table></div>
    `;
}

function renderMyLoansTable(list) {
    if (!list.length) return '<p class="empty-muted">Nenhuma pré-solicitação de empréstimo registrada.</p>';
    return `
        <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Data Pedido</th><th>Equipamento</th><th>Qtd</th><th>Destino</th><th>Status</th><th>Ação</th></tr></thead>
            <tbody>
                ${list.map(l => `
                    <tr>
                        <td>${formatDateTimeBR(l.created_at)}</td>
                        <td><strong>${escapeHTML(l.material)}</strong></td>
                        <td>${l.qty}</td>
                        <td>${escapeHTML(l.destination)}</td>
                        <td>${statusPill(l.status)}</td>
                        <td>${l.status === 'pre_solicitado' ? `<button class="btn btn-sm btn-ghost text-danger" data-cancel-loan="${escapeHTML(l.id)}">Cancelar</button>` : '—'}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table></div>
    `;
}
