/**
 * Módulo Fila de Moderação Unificada (Secretaria Admin)
 * - Reservas de Sala pendentes
 * - Chamados de Manutenção PROINFRA em triagem
 * - Pré-solicitações de Empréstimo (confirmação presencial)
 * - Cadastros de Usuários (secretaria_usuarios)
 */

import { store } from '../services/store.js';
import { authService, isSecretariaAdmin } from '../services/auth-service.js';
import { checkBookingConflicts, triggerGoogleCalendarSync } from '../services/calendar-sync.js';
import { escapeHTML, formatDateBR, formatDateTimeBR, showToast } from '../utils/dom.js';

let activeModTab = 'reservas'; // 'reservas' | 'triagem' | 'emprestimos' | 'usuarios'

export function renderModeration(container, options = {}) {
    if (options.tab) activeModTab = options.tab;
    const s = store.state;

    const pendingBookings = (s.bookings || []).filter(b => b.status === 'pendente');
    const triageReqs = (s.requisitions || []).filter(r => r.status === 'triagem');
    const preLoans = (s.loans || []).filter(l => l.status === 'pre_solicitado');
    const allUsers = s.pendingUsers || [];
    const pendingUsers = allUsers.filter(u => u.status === 'pendente');

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-shield-check"></i> Controle Administrativo</span>
                <h1>Fila de Moderação Unificada</h1>
                <p class="subtitle">Analise e aprove solicitações de usuários simples e novos cadastros de acesso.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="mod-refresh"><i class="fa-solid fa-rotate"></i> Atualizar Fila</button>
            </div>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${activeModTab === 'reservas' ? 'active' : ''}" data-mod-tab="reservas">
                Reservas de Sala <span class="count-pill">${pendingBookings.length}</span>
            </button>
            <button class="tab-pill ${activeModTab === 'triagem' ? 'active' : ''}" data-mod-tab="triagem">
                Triagem PROINFRA <span class="count-pill">${triageReqs.length}</span>
            </button>
            <button class="tab-pill ${activeModTab === 'emprestimos' ? 'active' : ''}" data-mod-tab="emprestimos">
                Pré-Empréstimos <span class="count-pill">${preLoans.length}</span>
            </button>
            <button class="tab-pill ${activeModTab === 'usuarios' ? 'active' : ''}" data-mod-tab="usuarios">
                Cadastros de Acesso <span class="count-pill">${pendingUsers.length}</span>
            </button>
        </div>

        <div id="mod-tab-content"></div>
    `;

    container.querySelectorAll('[data-mod-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            activeModTab = btn.dataset.modTab;
            renderModeration(container);
        });
    });

    container.querySelector('#mod-refresh')?.addEventListener('click', async () => {
        await store.loadAllAdminData();
        renderModeration(container);
        showToast('Fila atualizada.', 'info');
    });

    const content = container.querySelector('#mod-tab-content');
    if (activeModTab === 'reservas') renderModBookings(content, pendingBookings, () => renderModeration(container));
    else if (activeModTab === 'triagem') renderModTriage(content, triageReqs, () => renderModeration(container));
    else if (activeModTab === 'emprestimos') renderModPreLoans(content, preLoans, () => renderModeration(container));
    else renderModUsers(content, allUsers, () => renderModeration(container));
}

function renderModBookings(target, list, onRefresh) {
    if (!list.length) {
        target.innerHTML = '<div class="card"><div class="card-body empty-muted p-lg">Nenhuma solicitação de reserva pendente.</div></div>';
        return;
    }

    target.innerHTML = `
        <div class="card"><div class="card-body table-wrap">
            <table class="data-table">
                <thead><tr><th>Data / Horário</th><th>Sala</th><th>Finalidade</th><th>Solicitante</th><th>Conflitos</th><th>Ações</th></tr></thead>
                <tbody>
                    ${list.map(b => {
                        const conflict = checkBookingConflicts({
                            date: b.booking_date,
                            startTime: b.start_time,
                            endTime: b.end_time,
                            roomCode: b.room_code,
                            ignoreBookingId: b.id
                        }, store.state);
                        return `
                            <tr>
                                <td class="nowrap"><strong>${formatDateBR(b.booking_date)}</strong><div class="text-xs text-muted">${escapeHTML(b.start_time)} – ${escapeHTML(b.end_time)}</div></td>
                                <td><span class="badge badge-charcoal">${escapeHTML(b.room_code)}</span></td>
                                <td><strong>${escapeHTML(b.title)}</strong><div class="text-xs text-muted">${escapeHTML(b.description || '')}</div></td>
                                <td>${escapeHTML(b.requester_name)}<div class="text-xs text-muted">${escapeHTML(b.requester_email || '')}</div></td>
                                <td>${conflict.hasConflict
                                    ? `<span class="badge badge-danger" title="${escapeHTML(conflict.conflicts.map(c => c.label).join(', '))}">Conflito (${conflict.conflicts.length})</span>`
                                    : '<span class="badge badge-success">Livre</span>'}</td>
                                <td class="nowrap">
                                    <button class="btn btn-sm btn-primary" data-mod-approve-bk="${escapeHTML(b.id)}"><i class="fa-solid fa-check"></i> Aprovar</button>
                                    <button class="btn btn-sm btn-ghost text-danger" data-mod-reject-bk="${escapeHTML(b.id)}"><i class="fa-solid fa-xmark"></i> Recusar</button>
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div></div>
    `;

    target.querySelectorAll('[data-mod-approve-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const b = (store.state.bookings || []).find(x => x.id === btn.dataset.modApproveBk);
            if (!b) return;
            await store.upsertRecord('v2_bookings', 'bookings', {
                ...b,
                status: 'confirmado',
                approved_by: store.state.sessionUser?.nome || 'Secretaria',
                updated_at: new Date().toISOString()
            });
            await triggerGoogleCalendarSync({ action: 'upsert', id: b.id, type: 'booking' }, store.state.settings);
            await store.logAudit('MOD_APPROVE_BOOKING', `Reserva aprovada: ${b.room_code} em ${b.booking_date}`, 'v2_bookings', b.id);
            showToast('Reserva aprovada e sincronizada!', 'success');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-mod-reject-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const b = (store.state.bookings || []).find(x => x.id === btn.dataset.modRejectBk);
            if (!b || !confirm('Recusar esta solicitação de reserva?')) return;
            await store.upsertRecord('v2_bookings', 'bookings', {
                ...b,
                status: 'rejeitado',
                updated_at: new Date().toISOString()
            });
            await store.logAudit('MOD_REJECT_BOOKING', `Reserva rejeitada: ${b.room_code} em ${b.booking_date}`, 'v2_bookings', b.id);
            showToast('Solicitação rejeitada.', 'info');
            onRefresh();
        });
    });
}

function renderModTriage(target, list, onRefresh) {
    if (!list.length) {
        target.innerHTML = '<div class="card"><div class="card-body empty-muted p-lg">Nenhum chamado de usuário aguardando triagem PROINFRA.</div></div>';
        return;
    }

    target.innerHTML = `
        <div class="card"><div class="card-body table-wrap">
            <table class="data-table">
                <thead><tr><th>Data</th><th>Setor</th><th>Local</th><th>Descrição</th><th>Solicitante</th><th>Nº PROINFRA</th><th>Ações</th></tr></thead>
                <tbody>
                    ${list.map(r => `
                        <tr>
                            <td class="nowrap">${formatDateTimeBR(r.created_at)}</td>
                            <td><strong>${escapeHTML(r.sector)}</strong></td>
                            <td>${escapeHTML(r.room_code)}</td>
                            <td>${escapeHTML(r.description)}</td>
                            <td>${escapeHTML(r.requester_name)}</td>
                            <td><input type="text" class="input input-sm" id="triage-num-${escapeHTML(r.id)}" placeholder="Nº SIGA/PROINFRA" style="width:140px;"></td>
                            <td class="nowrap">
                                <button class="btn btn-sm btn-primary" data-accept-req="${escapeHTML(r.id)}"><i class="fa-solid fa-check"></i> Aceitar Chamado</button>
                                <button class="btn btn-sm btn-ghost text-danger" data-reject-req="${escapeHTML(r.id)}"><i class="fa-solid fa-xmark"></i></button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div></div>
    `;

    target.querySelectorAll('[data-accept-req]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.dataset.acceptReq;
            const r = (store.state.requisitions || []).find(x => x.id === id);
            if (!r) return;
            const num = target.querySelector(`#triage-num-${CSS.escape(id)}`)?.value.trim() || '';
            await store.upsertRecord('v2_requisitions', 'requisitions', {
                ...r,
                number: num,
                status: 'pendente',
                responsible_sec: store.state.sessionUser?.nome || 'Secretaria',
                updated_at: new Date().toISOString()
            });
            await store.logAudit('MOD_ACCEPT_REQ', `Chamado movido para fila PROINFRA (${r.sector})`, 'v2_requisitions', id);
            showToast('Chamado aceito na central PROINFRA!', 'success');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-reject-req]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.dataset.rejectReq;
            const r = (store.state.requisitions || []).find(x => x.id === id);
            if (!r || !confirm('Recusar este chamado?')) return;
            await store.upsertRecord('v2_requisitions', 'requisitions', {
                ...r,
                status: 'rejeitado',
                updated_at: new Date().toISOString()
            });
            showToast('Chamado recusado.', 'info');
            onRefresh();
        });
    });
}

function renderModPreLoans(target, list, onRefresh) {
    if (!list.length) {
        target.innerHTML = '<div class="card"><div class="card-body empty-muted p-lg">Nenhuma pré-solicitação de empréstimo aguardando retirada.</div></div>';
        return;
    }

    target.innerHTML = `
        <div class="card"><div class="card-body table-wrap">
            <table class="data-table">
                <thead><tr><th>Solicitado em</th><th>Equipamento</th><th>Qtd</th><th>Destino</th><th>Solicitante</th><th>Ações</th></tr></thead>
                <tbody>
                    ${list.map(l => `
                        <tr>
                            <td class="nowrap">${formatDateTimeBR(l.created_at)}</td>
                            <td><strong>${escapeHTML(l.material)}</strong></td>
                            <td>${l.qty}</td>
                            <td>${escapeHTML(l.destination)}</td>
                            <td>${escapeHTML(l.requester_name)}</td>
                            <td class="nowrap">
                                <button class="btn btn-sm btn-primary" data-confirm-loan="${escapeHTML(l.id)}"><i class="fa-solid fa-handshake"></i> Confirmar Retirada</button>
                                <button class="btn btn-sm btn-ghost text-danger" data-reject-loan="${escapeHTML(l.id)}"><i class="fa-solid fa-xmark"></i></button>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div></div>
    `;

    target.querySelectorAll('[data-confirm-loan]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const l = (store.state.loans || []).find(x => x.id === btn.dataset.confirmLoan);
            if (!l) return;
            await store.upsertRecord('v2_loans', 'loans', {
                ...l,
                status: 'ativo',
                resp_sec_out: store.state.sessionUser?.nome || 'Secretaria',
                date_out: new Date().toISOString(),
                updated_at: new Date().toISOString()
            });
            await store.logAudit('MOD_CONFIRM_LOAN', `Retirada confirmada: ${l.material} (${l.requester_name})`, 'v2_loans', l.id);
            showToast('Retirada confirmada — empréstimo ativo!', 'success');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-reject-loan]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const l = (store.state.loans || []).find(x => x.id === btn.dataset.rejectLoan);
            if (!l || !confirm('Cancelar esta pré-solicitação?')) return;
            await store.upsertRecord('v2_loans', 'loans', {
                ...l,
                status: 'rejeitado',
                updated_at: new Date().toISOString()
            });
            showToast('Pré-solicitação recusada.', 'info');
            onRefresh();
        });
    });
}

function renderModUsers(target, users, onRefresh) {
    target.innerHTML = `
        <div class="card"><div class="card-body table-wrap">
            ${!users.length ? '<p class="empty-muted">Nenhum usuário carregado de secretaria_usuarios.</p>' : `
            <table class="data-table">
                <thead><tr><th>Nome</th><th>E-mail / SIAPE</th><th>Cargo / Setor</th><th>Perfil Efetivo</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                    ${users.map(u => {
                        const adminEfetivo = isSecretariaAdmin(u);
                        return `
                            <tr>
                                <td><strong>${escapeHTML(u.nome)}</strong></td>
                                <td>${escapeHTML(u.email)}<div class="text-xs text-muted">SIAPE: ${escapeHTML(u.siape)}</div></td>
                                <td>${escapeHTML(u.cargo || '—')}<div class="text-xs text-muted">${escapeHTML(u.setor || '—')}</div></td>
                                <td><span class="badge ${adminEfetivo ? 'badge-terracotta' : 'badge-neutral'}">${adminEfetivo ? 'Admin Secretaria' : 'Usuário Simples'}</span></td>
                                <td><span class="badge ${u.status === 'aprovado' ? 'badge-success' : (u.status === 'pendente' ? 'badge-amber' : 'badge-danger')}">${escapeHTML(u.status)}</span></td>
                                <td class="nowrap">
                                    ${u.status !== 'aprovado' ? `<button class="btn btn-xs btn-primary" data-approve-usr="${escapeHTML(u.id)}">Aprovar</button>` : ''}
                                    ${u.status !== 'rejeitado' ? `<button class="btn btn-xs btn-ghost text-danger" data-reject-usr="${escapeHTML(u.id)}">Recusar</button>` : ''}
                                    ${u.status === 'aprovado' ? `<button class="btn btn-xs btn-secondary" data-toggle-adm="${escapeHTML(u.id)}" data-cur="${u.is_admin ? '1' : '0'}">${u.is_admin ? 'Remover Admin' : 'Tornar Admin'}</button>` : ''}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>`}
        </div></div>
    `;

    target.querySelectorAll('[data-approve-usr]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (store.isDemoSession()) {
                showToast('Modo demonstração: moderação de usuários desabilitada para proteger a base real.', 'info');
                return;
            }
            const res = await authService.aprovarUsuario(btn.dataset.approveUsr);
            if (res.success) {
                showToast('Usuário aprovado!', 'success');
                await store.loadAllAdminData();
                onRefresh();
            } else {
                showToast(`Erro ao aprovar: ${res.error?.message || 'verifique RPCs'}`, 'error');
            }
        });
    });

    target.querySelectorAll('[data-reject-usr]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (store.isDemoSession()) {
                showToast('Modo demonstração: moderação de usuários desabilitada para proteger a base real.', 'info');
                return;
            }
            if (!confirm('Recusar o cadastro deste usuário?')) return;
            const res = await authService.rejeitarUsuario(btn.dataset.rejectUsr);
            if (res.success) {
                showToast('Cadastro recusado.', 'info');
                await store.loadAllAdminData();
                onRefresh();
            } else {
                showToast(`Erro ao recusar: ${res.error?.message || ''}`, 'error');
            }
        });
    });

    target.querySelectorAll('[data-toggle-adm]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (store.isDemoSession()) {
                showToast('Modo demonstração: alteração de perfil desabilitada para proteger a base real.', 'info');
                return;
            }
            const next = btn.dataset.cur !== '1';
            const res = await authService.alternarAdmin(btn.dataset.toggleAdm, next);
            if (res.success) {
                showToast('Permissão atualizada!', 'success');
                await store.loadAllAdminData();
                onRefresh();
            } else {
                showToast(`Erro: ${res.error?.message || 'Execute sql/02_v2_auth_and_rls.sql'}`, 'error');
            }
        });
    });
}
