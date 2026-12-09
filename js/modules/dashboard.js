/**
 * Módulo Dashboard Executivo & Mural de Recados (Administradores da Secretaria)
 */

import { store } from '../services/store.js';
import { getEffectiveClassesForDate } from '../services/calendar-sync.js';
import { escapeHTML, formatDateBR, formatDateTimeBR, generateId, getLocalISODate, showToast } from '../utils/dom.js';

export function renderDashboard(container, navigateTo) {
    const s = store.state;
    const today = getLocalISODate();

    const todayClasses = getEffectiveClassesForDate(today, s);
    const todayBookings = (s.bookings || []).filter(
        b => b.booking_date === today && b.status === 'confirmado'
    );

    const pendingModCount =
        (s.bookings || []).filter(b => b.status === 'pendente').length +
        (s.requisitions || []).filter(r => r.status === 'triagem').length +
        (s.loans || []).filter(l => l.status === 'pre_solicitado').length +
        (s.pendingUsers || []).filter(u => u.status === 'pendente').length;

    const activeLoans = (s.loans || []).filter(l => l.status === 'ativo');
    const openReqs = (s.requisitions || []).filter(r => ['triagem', 'pendente', 'em_andamento'].includes(r.status));

    const nowDate = new Date();
    const expiringContracts = (s.contracts || []).filter(c => {
        if (!c.validity_date || c.active === false) return false;
        const diffDays = Math.ceil((new Date(`${c.validity_date}T12:00:00`) - nowDate) / (1000 * 60 * 60 * 24));
        return diffDays >= 0 && diffDays <= 120;
    });

    const activeSem = store.getActiveSemester();

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-building-columns"></i> Secretaria do IAD • Semestre ${escapeHTML(activeSem?.title || '')}</span>
                <h1>Painel Executivo</h1>
                <p class="subtitle">Visão consolidada do dia (${escapeHTML(formatDateBR(today))}) — operações, espaços e pendências.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" data-nav="agenda"><i class="fa-solid fa-calendar-plus"></i> Nova Reserva</button>
                <button class="btn btn-primary" data-nav="reunioes"><i class="fa-solid fa-file-signature"></i> Nova Ata / Convocação</button>
            </div>
        </div>

        <div class="kpi-grid">
            <div class="kpi-card kpi-amber" data-nav="agenda" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-calendar-day"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${todayClasses.length + todayBookings.length}</span>
                    <span class="kpi-label">Eventos Hoje (${todayClasses.length} aulas • ${todayBookings.length} reservas)</span>
                </div>
            </div>
            <div class="kpi-card kpi-terracotta" data-nav="moderacao" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-inbox"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${pendingModCount}</span>
                    <span class="kpi-label">Fila de Moderação Pendente</span>
                </div>
            </div>
            <div class="kpi-card kpi-charcoal" data-nav="emprestimos" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-handshake"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${activeLoans.length}</span>
                    <span class="kpi-label">Empréstimos em Aberto</span>
                </div>
            </div>
            <div class="kpi-card kpi-beige" data-nav="requisicoes" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-screwdriver-wrench"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${openReqs.length}</span>
                    <span class="kpi-label">Chamados PROINFRA Ativos</span>
                </div>
            </div>
        </div>

        ${expiringContracts.length > 0 ? `
        <div class="banner-alert banner-warning mb-lg">
            <i class="fa-solid fa-triangle-exclamation"></i>
            <div>
                <strong>Atenção aos Contratos:</strong> ${expiringContracts.length} contrato(s) com vencimento em até 120 dias:
                ${expiringContracts.map(c => `<span class="chip chip-warn">${escapeHTML(c.company)} (${formatDateBR(c.validity_date)})</span>`).join(' ')}
            </div>
            <button class="btn btn-sm btn-secondary" data-nav="contratos">Gerenciar</button>
        </div>` : ''}

        <div class="quick-strip mb-lg">
            <button class="quick-pill" data-action="open-loan-term"><i class="fa-solid fa-print"></i> Imprimir Termo de Empréstimo</button>
            <button class="quick-pill" data-nav="emprestimos"><i class="fa-solid fa-box-open"></i> Registrar Empréstimo</button>
            <button class="quick-pill" data-nav="requisicoes"><i class="fa-solid fa-wrench"></i> Nova Requisição PROINFRA</button>
            <button class="quick-pill" data-nav="interrupcoes"><i class="fa-solid fa-bolt"></i> Registrar Interrupção</button>
            <button class="quick-pill" data-nav="catalogo"><i class="fa-solid fa-address-book"></i> Catálogo Telefônico</button>
            <button class="quick-pill" data-nav="orgaos-pessoas"><i class="fa-solid fa-envelopes-bulk"></i> E-mails em Lote</button>
        </div>

        <div class="dashboard-grid">
            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-clock"></i> Agenda de Hoje (${formatDateBR(today)})</h3>
                    <button class="btn btn-ghost btn-sm" data-nav="agenda">Ver Timeline <i class="fa-solid fa-arrow-right"></i></button>
                </div>
                <div class="card-body">
                    ${renderTodayAgendaTable(todayClasses, todayBookings)}
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-handshake"></i> Empréstimos Ativos</h3>
                    <button class="btn btn-ghost btn-sm" data-nav="emprestimos">Todos <i class="fa-solid fa-arrow-right"></i></button>
                </div>
                <div class="card-body">
                    ${activeLoans.length === 0
                        ? '<p class="empty-muted">Nenhum equipamento emprestado no momento.</p>'
                        : `<div class="compact-list">${activeLoans.slice(0, 5).map(l => `
                            <div class="compact-row">
                                <div>
                                    <strong>${escapeHTML(l.material)}</strong> <span class="badge badge-neutral">x${l.qty}</span>
                                    <div class="text-xs text-muted">${escapeHTML(l.requester_name)} • ${escapeHTML(l.destination)}</div>
                                </div>
                                <span class="badge badge-amber">${formatDateBR(l.date_out)}</span>
                            </div>`).join('')}</div>`}
                </div>
            </div>

            <div class="card dashboard-span-2">
                <div class="card-header">
                    <h3><i class="fa-solid fa-thumbtack"></i> Mural de Recados da Secretaria</h3>
                </div>
                <div class="card-body">
                    <form id="dashboard-note-form" class="inline-form mb-md">
                        <input type="text" id="dashboard-note-input" class="input" placeholder="Escreva um recado rápido para a equipe da Secretaria..." required>
                        <button type="submit" class="btn btn-primary"><i class="fa-solid fa-plus"></i> Fixar Recado</button>
                    </form>
                    <div class="notes-grid">
                        ${(s.notes || []).length === 0
                            ? '<p class="empty-muted">Nenhum recado registrado.</p>'
                            : (s.notes || []).map(n => `
                                <div class="note-card">
                                    <p>${escapeHTML(n.text)}</p>
                                    <div class="note-footer">
                                        <span>${escapeHTML(n.author)} • ${formatDateTimeBR(n.created_at)}</span>
                                        <button class="btn-icon text-danger" data-delete-note="${escapeHTML(n.id)}" title="Remover recado">
                                            <i class="fa-solid fa-trash"></i>
                                        </button>
                                    </div>
                                </div>
                            `).join('')}
                    </div>
                </div>
            </div>
        </div>
    `;

    container.querySelectorAll('[data-nav]').forEach(el => {
        el.addEventListener('click', () => navigateTo(el.dataset.nav));
    });

    container.querySelector('[data-action="open-loan-term"]')?.addEventListener('click', () => {
        navigateTo('emprestimos', { openTerm: true });
    });

    const noteForm = container.querySelector('#dashboard-note-form');
    noteForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = container.querySelector('#dashboard-note-input');
        const text = input.value.trim();
        if (!text) return;
        const user = store.state.sessionUser;
        await store.upsertRecord('v2_notes', 'notes', {
            id: generateId('note'),
            text,
            author: user?.nome || user?.name || 'Secretaria',
            pinned: true,
            active: true,
            created_at: new Date().toISOString()
        });
        await store.logAudit('NOTE_CREATE', `Recado adicionado: ${text.slice(0, 60)}`, 'v2_notes');
        showToast('Recado publicado no mural.', 'success');
        renderDashboard(container, navigateTo);
    });

    container.querySelectorAll('[data-delete-note]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.dataset.deleteNote;
            await store.softDeleteRecord('v2_notes', 'notes', id, { active: false });
            showToast('Recado removido.', 'info');
            renderDashboard(container, navigateTo);
        });
    });
}

function renderTodayAgendaTable(classes, bookings) {
    const combined = [
        ...classes.map(c => ({
            time: `${c.start_time} - ${c.end_time}`,
            room: c.room_code,
            title: c.subject,
            sub: c.professor || c.department,
            type: 'Aula'
        })),
        ...bookings.map(b => ({
            time: `${b.start_time} - ${b.end_time}`,
            room: b.room_code,
            title: b.title,
            sub: b.requester_name,
            type: 'Reserva'
        }))
    ].sort((a, b) => a.time.localeCompare(b.time));

    if (combined.length === 0) {
        return '<p class="empty-muted">Nenhuma aula ou reserva confirmada para hoje.</p>';
    }

    return `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Horário</th>
                        <th>Sala</th>
                        <th>Atividade</th>
                        <th>Tipo</th>
                    </tr>
                </thead>
                <tbody>
                    ${combined.slice(0, 8).map(item => `
                        <tr>
                            <td class="nowrap"><strong>${escapeHTML(item.time)}</strong></td>
                            <td><span class="badge badge-charcoal">${escapeHTML(item.room)}</span></td>
                            <td>
                                <strong>${escapeHTML(item.title)}</strong>
                                <div class="text-xs text-muted">${escapeHTML(item.sub || '')}</div>
                            </td>
                            <td><span class="badge ${item.type === 'Aula' ? 'badge-beige' : 'badge-amber'}">${item.type}</span></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}
