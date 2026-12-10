/**
 * Módulo Fila de Moderação Unificada (Secretaria Admin)
 * - Reservas de Sala pendentes
 * - Chamados de Manutenção PROINFRA em triagem
 * - Pré-solicitações de Empréstimo (confirmação presencial)
 * - Cadastros de Usuários (secretaria_usuarios)
 */

import { store } from '../services/store.js';
import { authService, generateTemporaryPassword, isSecretariaAdmin } from '../services/auth-service.js';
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

export function isSelfUser(targetUser, currentUser) {
    if (!targetUser || !currentUser) return false;
    if (currentUser.id && targetUser.id && String(currentUser.id) === String(targetUser.id)) {
        return true;
    }
    const curEmail = String(currentUser.email || '').trim().toLowerCase();
    const targetEmail = String(targetUser.email || '').trim().toLowerCase();
    if (curEmail && targetEmail && curEmail === targetEmail) {
        return true;
    }
    return false;
}

export function canDeleteModUser(targetUser, currentUser) {
    return Boolean(targetUser && targetUser.id && !isSelfUser(targetUser, currentUser));
}

function openDeleteUserConfirmModal(targetUser, onConfirmed) {
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot) return;

    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="del-user-backdrop">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-triangle-exclamation text-danger"></i> Confirmar Exclusão de Usuário</h3>
                    <button type="button" class="btn-icon" id="del-user-close" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body form-stack">
                    <div class="banner-alert banner-danger">
                        <i class="fa-solid fa-circle-exclamation"></i>
                        <div>
                            <strong>Atenção: ação irreversível.</strong> Esta exclusão remove permanentemente o cadastro e o acesso deste usuário em <code>secretaria_usuarios</code>.
                        </div>
                    </div>

                    <div class="info-note">
                        <div><strong>Nome:</strong> ${escapeHTML(targetUser.nome || '—')}</div>
                        <div><strong>E-mail:</strong> ${escapeHTML(targetUser.email || '—')}</div>
                        <div><strong>SIAPE / Matrícula:</strong> ${escapeHTML(targetUser.siape || '—')}</div>
                    </div>

                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="del-user-cancel">Cancelar</button>
                        <button type="button" class="btn btn-danger" id="del-user-confirm">
                            <i class="fa-solid fa-trash"></i> Excluir Permanentemente
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#del-user-close')?.addEventListener('click', close);
    modalRoot.querySelector('#del-user-cancel')?.addEventListener('click', close);
    modalRoot.querySelector('#del-user-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'del-user-backdrop') close();
    });

    const confirmBtn = modalRoot.querySelector('#del-user-confirm');
    confirmBtn?.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Excluindo...';
        const ok = await onConfirmed();
        if (ok) {
            close();
        } else {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = '<i class="fa-solid fa-trash"></i> Excluir Permanentemente';
        }
    });
}

function openResetPasswordModal(targetUser, onDone) {
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot || !targetUser) return;

    const initialTemp = generateTemporaryPassword();

    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="rst-pwd-backdrop">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-key"></i> Resetar Senha do Usuário</h3>
                    <button type="button" class="btn-icon" id="rst-pwd-close" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body form-stack">
                    <div class="banner-alert banner-warning">
                        <i class="fa-solid fa-circle-info"></i>
                        <div>
                            Esta nova senha substituirá a atual em <code>secretaria_usuarios</code> e passará a valer imediatamente tanto na <strong>Secretaria Virtual</strong> quanto no sistema de <strong>Licitação (DFD)</strong>.
                        </div>
                    </div>

                    <div class="info-note">
                        <div><strong>Usuário:</strong> ${escapeHTML(targetUser.nome || '—')}</div>
                        <div><strong>E-mail:</strong> ${escapeHTML(targetUser.email || '—')}</div>
                        <div><strong>SIAPE / Matrícula:</strong> ${escapeHTML(targetUser.siape || '—')}</div>
                    </div>

                    <form id="form-reset-user-pwd" class="form-stack">
                        <div class="form-group">
                            <label for="rst-pwd-input">Nova Senha Temporária (mín. 6 caracteres) *</label>
                            <div class="flex-row gap-sm">
                                <input type="text" id="rst-pwd-input" class="input mono-text" value="${escapeHTML(initialTemp)}" minlength="6" required autocomplete="off">
                                <button type="button" class="btn btn-secondary btn-sm nowrap" id="rst-gen-btn" title="Gerar nova senha aleatória">
                                    <i class="fa-solid fa-shuffle"></i> Gerar Outra
                                </button>
                            </div>
                        </div>

                        <div id="rst-pwd-result" class="hidden"></div>

                        <div class="modal-footer" id="rst-pwd-actions">
                            <button type="button" class="btn btn-secondary" id="rst-pwd-cancel">Cancelar</button>
                            <button type="submit" class="btn btn-primary" id="rst-pwd-submit">
                                <i class="fa-solid fa-key"></i> Redefinir Senha
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#rst-pwd-close')?.addEventListener('click', close);
    modalRoot.querySelector('#rst-pwd-cancel')?.addEventListener('click', close);
    modalRoot.querySelector('#rst-pwd-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'rst-pwd-backdrop') close();
    });

    const pwdInput = modalRoot.querySelector('#rst-pwd-input');
    modalRoot.querySelector('#rst-gen-btn')?.addEventListener('click', () => {
        if (pwdInput) {
            pwdInput.value = generateTemporaryPassword();
            pwdInput.focus();
            pwdInput.select();
        }
    });

    const form = modalRoot.querySelector('#form-reset-user-pwd');
    const submitBtn = modalRoot.querySelector('#rst-pwd-submit');
    const resultBox = modalRoot.querySelector('#rst-pwd-result');

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (store.isDemoSession()) {
            showToast('Modo demonstração: redefinição de senha desabilitada para proteger a base real.', 'info');
            return;
        }
        const novaSenha = (pwdInput?.value || '').trim();
        if (novaSenha.length < 6) {
            showToast('Informe uma senha com no mínimo 6 caracteres.', 'warning');
            return;
        }

        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Redefinindo...';

        const res = await authService.resetarSenhaUsuario(targetUser.id, novaSenha);
        if (!res.success) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fa-solid fa-key"></i> Redefinir Senha';
            showToast(`Erro ao redefinir senha: ${res.error?.message || 'Execute sql/02_v2_auth_and_rls.sql'}`, 'error');
            return;
        }

        await store.logAudit(
            'MOD_RESET_PASSWORD',
            `Senha redefinida pelo administrador para ${targetUser.nome || ''} (${targetUser.email || ''})`,
            'secretaria_usuarios',
            targetUser.id
        );

        const instructionsText =
            `Olá, ${targetUser.nome || 'servidor(a)'}!\n\n` +
            `Sua senha de acesso à Secretaria Virtual do IAD / UFJF foi redefinida conforme solicitação.\n\n` +
            `• E-mail / Login: ${targetUser.email || targetUser.siape}\n` +
            `• Senha temporária: ${novaSenha}\n\n` +
            `Após entrar, você pode alterá-la pelo ícone de chave no canto inferior esquerdo do menu.`;

        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(targetUser.email || '')}&su=${encodeURIComponent('Redefinição de Senha — Secretaria Virtual IAD/UFJF')}&body=${encodeURIComponent(instructionsText)}`;

        if (pwdInput) pwdInput.readOnly = true;
        modalRoot.querySelector('#rst-gen-btn')?.setAttribute('disabled', 'true');
        submitBtn.classList.add('hidden');
        const cancelBtn = modalRoot.querySelector('#rst-pwd-cancel');
        if (cancelBtn) cancelBtn.textContent = 'Fechar';

        resultBox.className = 'banner-alert banner-success';
        resultBox.innerHTML = `
            <i class="fa-solid fa-circle-check"></i>
            <div style="flex:1;">
                <strong>Senha redefinida com sucesso!</strong> Enviei abaixo as opções para repassar a senha temporária ao usuário:
                <div class="flex-row flex-wrap gap-sm mt-sm">
                    <button type="button" class="btn btn-xs btn-secondary" id="rst-copy-btn">
                        <i class="fa-regular fa-copy"></i> Copiar Instruções + Senha
                    </button>
                    ${targetUser.email ? `
                    <a href="${escapeHTML(gmailUrl)}" target="_blank" rel="noopener" class="btn btn-xs btn-primary">
                        <i class="fa-solid fa-paper-plane"></i> Enviar por Gmail
                    </a>` : ''}
                </div>
            </div>
        `;

        resultBox.querySelector('#rst-copy-btn')?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(instructionsText);
                showToast('Instruções e senha temporária copiadas!', 'success');
            } catch {
                showToast('Copie manualmente a senha exibida acima.', 'info');
            }
        });

        showToast(`Senha de ${targetUser.nome || targetUser.email} redefinida!`, 'success');
        if (typeof onDone === 'function') onDone();
    });
}

function renderModUsers(target, users, onRefresh) {
    const currentUser = store.state.sessionUser;

    target.innerHTML = `
        <div class="card"><div class="card-body table-wrap">
            ${!users.length ? '<p class="empty-muted">Nenhum usuário carregado de secretaria_usuarios.</p>' : `
            <table class="data-table">
                <thead><tr><th>Nome</th><th>E-mail / SIAPE</th><th>Cargo / Setor</th><th>Perfil Efetivo</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                    ${users.map(u => {
                        const adminEfetivo = isSecretariaAdmin(u);
                        const self = isSelfUser(u, currentUser);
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
                                    <button type="button" class="btn btn-xs btn-secondary" data-reset-pwd="${escapeHTML(u.id)}" title="Definir nova senha temporária"><i class="fa-solid fa-key"></i> Resetar Senha</button>
                                    ${self
                                        ? '<span class="badge badge-info" title="Conta atualmente conectada">Você</span>'
                                        : (canDeleteModUser(u, currentUser)
                                            ? `<button type="button" class="btn btn-xs btn-danger" data-delete-usr="${escapeHTML(u.id)}" title="Excluir usuário permanentemente"><i class="fa-solid fa-trash"></i> Excluir</button>`
                                            : '')}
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

    target.querySelectorAll('[data-delete-usr]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (store.isDemoSession()) {
                showToast('Modo demonstração: exclusão de usuários desabilitada para proteger a base real.', 'info');
                return;
            }
            const uid = btn.dataset.deleteUsr;
            const targetUser = users.find(u => String(u.id) === String(uid));
            if (!targetUser) return;
            if (!canDeleteModUser(targetUser, store.state.sessionUser)) {
                showToast('Você não pode excluir o próprio usuário conectado.', 'warning');
                return;
            }

            openDeleteUserConfirmModal(targetUser, async () => {
                const res = await authService.excluirUsuario(targetUser.id);
                if (res.success) {
                    store.state.pendingUsers = (store.state.pendingUsers || []).filter(u => String(u.id) !== String(targetUser.id));
                    await store.logAudit(
                        'MOD_DELETE_USER',
                        `Usuário excluído: ${targetUser.nome || ''} (${targetUser.email || ''} • SIAPE ${targetUser.siape || '—'})`,
                        'secretaria_usuarios',
                        targetUser.id
                    );
                    await store.loadAllAdminData();
                    showToast(`Usuário ${targetUser.nome || targetUser.email} excluído com sucesso.`, 'success');
                    onRefresh();
                    return true;
                }
                showToast(`Erro ao excluir: ${res.error?.message || 'Execute sql/02_v2_auth_and_rls.sql'}`, 'error');
                return false;
            });
        });
    });

    target.querySelectorAll('[data-reset-pwd]').forEach(btn => {
        btn.addEventListener('click', () => {
            const uid = btn.dataset.resetPwd;
            const targetUser = users.find(u => String(u.id) === String(uid));
            if (!targetUser) return;
            openResetPasswordModal(targetUser);
        });
    });
}
