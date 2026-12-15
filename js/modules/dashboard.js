/**
 * Módulo Painel de Gestão — Aulas do Dia (recolhível e ocultando aulas passadas),
 * Agendamentos para o Dia, Itens Emprestados, Encontrar Sala Vaga (tempo real)
 * e Mural de Recados estilo Quadro Branco Escolar (Post-it, Escrito à mão, Recado por voz).
 */

import { store } from '../services/store.js';
import { computeAvailableRoomsForWindow, getEffectiveClassesForDate } from '../services/calendar-sync.js';
import { openBookingModal } from './agenda.js';
import { openLoanModal } from './operations.js';
import { PERIOD_TIMES } from '../data/default-settings-seed.js';
import {
    POSTIT_COLORS,
    getLatestMuralTimestamp,
    getUnreadMuralNotes,
    markMuralSeen,
    parseMuralNote,
    serializeMuralNote
} from '../utils/mural-notes.js';
import {
    escapeHTML,
    formatDateBR,
    formatDateTimeBR,
    generateId,
    getLocalISODate,
    normalizeStr,
    showToast,
    toMinutes
} from '../utils/dom.js';

let classesCollapsed = false;
let showPastClasses = false;
let classesDeptFilter = 'ALL'; // 'ALL' | 'Música' | 'Artes'

export function classifyClassDepartmentGroup(cls = {}) {
    const dept = String(cls?.department || '').trim();
    const course = String(cls?.course || '').trim();
    const combined = normalizeStr(`${dept} ${course}`);
    if (combined.includes('musica') || /\bdmu\b/.test(combined)) {
        return 'Música';
    }
    if (!dept && /^E\d+/i.test(String(cls?.room_code || '').trim())) {
        return 'Música';
    }
    return 'Artes';
}

function getCurrentHHMM(now = new Date()) {
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function renderDashboard(container, navigateTo, options = {}) {
    const s = store.state;
    const now = new Date();
    const today = getLocalISODate(now);
    const nowHHMM = getCurrentHHMM(now);

    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    const todayClasses = getEffectiveClassesForDate(today, s)
        .slice()
        .sort((a, b) => (toMinutes(a.start_time) || 0) - (toMinutes(b.start_time) || 0));

    const pastClasses = todayClasses.filter(c => {
        const em = toMinutes(c.end_time);
        return Number.isFinite(em) ? em <= nowMinutes : (c.end_time || '') <= nowHHMM;
    });
    const activeOrNextClasses = todayClasses.filter(c => {
        const em = toMinutes(c.end_time);
        return Number.isFinite(em) ? em > nowMinutes : (c.end_time || '') > nowHHMM;
    });
    const displayedClasses = showPastClasses ? todayClasses : activeOrNextClasses;
    const musicClasses = displayedClasses.filter(c => classifyClassDepartmentGroup(c) === 'Música');
    const artesClasses = displayedClasses.filter(c => classifyClassDepartmentGroup(c) === 'Artes');

    const renderClassRows = (list, areaLabel) => list.map(c => {
        const sm = toMinutes(c.start_time);
        const em = toMinutes(c.end_time);
        const isNow = Number.isFinite(sm) && Number.isFinite(em) ? (sm <= nowMinutes && em > nowMinutes) : (c.start_time <= nowHHMM && c.end_time > nowHHMM);
        const isPast = Number.isFinite(em) ? em <= nowMinutes : (c.end_time || '') <= nowHHMM;
        const areaBadgeClass = areaLabel === 'Música' ? 'badge-area-musica' : 'badge-area-artes';
        return `
            <tr class="${isPast ? 'row-muted' : ''}">
                <td class="nowrap"><strong>${escapeHTML(c.start_time)} – ${escapeHTML(c.end_time)}</strong></td>
                <td><span class="badge badge-charcoal">${escapeHTML(c.room_code)}</span></td>
                <td>
                    <div class="flex-row flex-wrap gap-xs">
                        <strong>${escapeHTML(c.subject)}</strong>
                        <span class="badge ${areaBadgeClass}">${escapeHTML(areaLabel)}</span>
                    </div>
                    <div class="text-xs text-muted">${escapeHTML(c.department || c.course || '')}</div>
                </td>
                <td>${escapeHTML(c.professor || 'A definir')}</td>
                <td>
                    ${isNow
                        ? '<span class="badge badge-success"><i class="fa-solid fa-circle-dot"></i> Em andamento</span>'
                        : (isPast
                            ? '<span class="badge badge-neutral">Encerrada</span>'
                            : '<span class="badge badge-amber">Próxima</span>')}
                </td>
            </tr>
        `;
    }).join('');

    const renderDeptSubsection = (areaLabel, list) => {
        const isMusica = areaLabel === 'Música';
        const sectionClass = isMusica ? 'classes-dept-musica' : 'classes-dept-artes';
        const badgeClass = isMusica ? 'badge-area-musica' : 'badge-area-artes';
        const iconClass = isMusica ? 'fa-music' : 'fa-palette';
        return `
            <div class="classes-dept-section ${sectionClass}">
                <div class="classes-dept-header">
                    <span class="flex-row gap-xs">
                        <i class="fa-solid ${iconClass}"></i>
                        <span>${escapeHTML(areaLabel)}</span>
                    </span>
                    <span class="badge ${badgeClass}">${list.length} aula(s)</span>
                </div>
                ${list.length === 0 ? `
                    <p class="empty-muted p-md">Nenhuma aula de ${escapeHTML(areaLabel)} neste recorte.</p>
                ` : `
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead><tr><th>Horário</th><th>Sala</th><th>Disciplina</th><th>Docente</th><th>Status</th></tr></thead>
                            <tbody>${renderClassRows(list, areaLabel)}</tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    };

    const todayBookings = (s.bookings || [])
        .filter(b => b.booking_date === today && (b.status === 'confirmado' || b.status === 'pendente'))
        .sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));

    const activeLoans = (s.loans || []).filter(l => l.status === 'ativo');
    const pendingModCount =
        (s.bookings || []).filter(b => b.status === 'pendente').length +
        (s.requisitions || []).filter(r => r.status === 'triagem').length +
        (s.loans || []).filter(l => l.status === 'pre_solicitado').length +
        (s.pendingUsers || []).filter(u => u.status === 'pendente').length;

    const openReqs = (s.requisitions || []).filter(r => ['triagem', 'pendente', 'em_andamento'].includes(r.status));
    const unreadMural = getUnreadMuralNotes(s.notes || [], s.sessionUser);

    const expiringContracts = (s.contracts || []).filter(c => {
        if (!c.validity_date || c.active === false) return false;
        const diffDays = Math.ceil((new Date(`${c.validity_date}T12:00:00`) - now) / (1000 * 60 * 60 * 24));
        return diffDays >= 0 && diffDays <= 120;
    });

    const activeSem = store.getActiveSemester();

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-building-columns"></i> Secretaria do IAD • Semestre ${escapeHTML(activeSem?.title || '')}</span>
                <h1>Painel de Gestão</h1>
                <p class="subtitle">Visão operacional de hoje (${escapeHTML(formatDateBR(today))} • ${escapeHTML(nowHHMM)}) — aulas, agendamentos, empréstimos e espaços.</p>
            </div>
            <div class="header-actions">
                <button type="button" class="btn btn-primary" id="btn-find-free-room">
                    <i class="fa-solid fa-door-open"></i> Encontrar Sala Vaga
                </button>
                <button type="button" class="btn btn-secondary mural-trigger-btn" id="btn-open-mural">
                    <i class="fa-solid fa-chalkboard"></i> Mural de Recados
                    ${unreadMural.length > 0 ? `<span class="mural-unread-pill"><span class="pulse-dot"></span> ${unreadMural.length} novo(s)</span>` : ''}
                </button>
                <button type="button" class="btn btn-secondary" id="btn-dash-new-event">
                    <i class="fa-solid fa-calendar-plus"></i> Novo Evento
                </button>
            </div>
        </div>

        <div class="kpi-grid">
            <div class="kpi-card kpi-amber" data-nav="horarios" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-chalkboard-user"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${activeOrNextClasses.length}<small class="text-xs text-muted"> / ${todayClasses.length}</small></span>
                    <span class="kpi-label">Aulas Atuais/Próximas Hoje</span>
                </div>
            </div>
            <div class="kpi-card kpi-terracotta" data-nav="agenda" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-calendar-check"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${todayBookings.length}</span>
                    <span class="kpi-label">Agendamentos para Hoje</span>
                </div>
            </div>
            <div class="kpi-card kpi-charcoal" data-nav="emprestimos" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-handshake"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${activeLoans.length}</span>
                    <span class="kpi-label">Itens Emprestados</span>
                </div>
            </div>
            <div class="kpi-card" data-nav="moderacao" role="button" tabindex="0">
                <div class="kpi-icon"><i class="fa-solid fa-inbox"></i></div>
                <div class="kpi-meta">
                    <span class="kpi-value">${pendingModCount + openReqs.length}</span>
                    <span class="kpi-label">Pendências (${pendingModCount} mod. • ${openReqs.length} PROINFRA)</span>
                </div>
            </div>
        </div>

        ${expiringContracts.length > 0 ? `
        <div class="banner-alert banner-warning mb-lg">
            <i class="fa-solid fa-triangle-exclamation"></i>
            <div>
                <strong>Atenção aos Contratos:</strong> ${expiringContracts.length} contrato(s) com vencimento em até 120 dias:
                ${expiringContracts.map(c => `<span class="chip">${escapeHTML(c.company)} (${formatDateBR(c.validity_date)})</span>`).join(' ')}
            </div>
            <button class="btn btn-sm btn-secondary" data-nav="contratos">Gerenciar</button>
        </div>` : ''}

        <div class="dashboard-grid">
            <!-- CARD 1: AULAS DO DIA (RECOLHÍVEL + OCULTA PASSADAS POR PADRÃO) -->
            <div class="card dashboard-span-2" id="card-today-classes">
                <div class="card-header">
                    <div class="flex-row flex-wrap gap-sm">
                        <h3><i class="fa-solid fa-chalkboard-user"></i> Aulas do Dia (${formatDateBR(today)})</h3>
                        <span class="badge badge-amber">${activeOrNextClasses.length} ativa(s)/próxima(s)</span>
                        <span class="badge badge-area-musica"><i class="fa-solid fa-music"></i> Música (${musicClasses.length})</span>
                        <span class="badge badge-area-artes"><i class="fa-solid fa-palette"></i> Artes (${artesClasses.length})</span>
                        ${pastClasses.length > 0 ? `
                            <label class="checkbox-inline text-xs">
                                <input type="checkbox" id="chk-show-past-classes" ${showPastClasses ? 'checked' : ''}>
                                <span>Ver aulas anteriores (${pastClasses.length})</span>
                            </label>
                        ` : ''}
                    </div>
                    <div class="flex-row gap-xs">
                        <button type="button" class="btn btn-ghost btn-sm" data-nav="horarios">Ver Grade <i class="fa-solid fa-arrow-right"></i></button>
                        <button type="button" class="btn btn-secondary btn-xs" id="btn-toggle-classes">
                            <i class="fa-solid ${classesCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>
                            ${classesCollapsed ? 'Expandir' : 'Recolher'}
                        </button>
                    </div>
                </div>
                <div class="card-body ${classesCollapsed ? 'hidden' : ''}">
                    <div class="tabs-bar mb-md">
                        <button type="button" class="tab-pill ${classesDeptFilter === 'ALL' ? 'active' : ''}" data-cls-dept="ALL">Todas (${displayedClasses.length})</button>
                        <button type="button" class="tab-pill ${classesDeptFilter === 'Música' ? 'active' : ''}" data-cls-dept="Música">Música (${musicClasses.length})</button>
                        <button type="button" class="tab-pill ${classesDeptFilter === 'Artes' ? 'active' : ''}" data-cls-dept="Artes">Artes (${artesClasses.length})</button>
                    </div>
                    ${displayedClasses.length === 0 ? `
                        <p class="empty-muted">
                            ${todayClasses.length === 0
                                ? 'Nenhuma aula prevista na grade para hoje.'
                                : 'Todas as aulas de hoje já encerraram. Marque "Ver aulas anteriores" acima para consultá-las.'}
                        </p>
                    ` : `
                        <div class="classes-dept-groups">
                            ${classesDeptFilter === 'ALL'
                                ? `${renderDeptSubsection('Música', musicClasses)}${renderDeptSubsection('Artes', artesClasses)}`
                                : (classesDeptFilter === 'Música'
                                    ? renderDeptSubsection('Música', musicClasses)
                                    : renderDeptSubsection('Artes', artesClasses))}
                        </div>
                    `}
                </div>
            </div>

            <!-- CARD 2: AGENDAMENTOS PARA O DIA -->
            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-calendar-day"></i> Agendamentos para o Dia</h3>
                    <button type="button" class="btn btn-ghost btn-sm" data-nav="agenda">Ver Agenda <i class="fa-solid fa-arrow-right"></i></button>
                </div>
                <div class="card-body">
                    ${todayBookings.length === 0
                        ? '<p class="empty-muted">Nenhum agendamento ou evento registrado para hoje.</p>'
                        : `<div class="compact-list">${todayBookings.map(b => `
                            <div class="compact-row">
                                <div>
                                    <strong>[${escapeHTML(b.room_code)}] ${escapeHTML(b.title)}</strong>
                                    <div class="text-xs text-muted">${escapeHTML(b.start_time)}–${escapeHTML(b.end_time)} • ${escapeHTML(b.requester_name)}</div>
                                </div>
                                <span class="badge ${b.status === 'confirmado' ? 'badge-success' : 'badge-amber'}">${escapeHTML(b.status)}</span>
                            </div>`).join('')}</div>`}
                </div>
            </div>

            <!-- CARD 3: ITENS EMPRESTADOS -->
            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-handshake"></i> Itens Emprestados (${activeLoans.length})</h3>
                    <div class="flex-row gap-xs">
                        <button type="button" class="btn btn-xs btn-primary" id="dash-new-loan"><i class="fa-solid fa-plus"></i> Novo Empréstimo</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-nav="emprestimos">Gerenciar <i class="fa-solid fa-arrow-right"></i></button>
                    </div>
                </div>
                <div class="card-body">
                    ${activeLoans.length === 0
                        ? '<p class="empty-muted">Nenhum equipamento emprestado no momento.</p>'
                        : `<div class="compact-list">${activeLoans.slice(0, 6).map(l => `
                            <div class="compact-row">
                                <div>
                                    <strong>${escapeHTML(l.material)}</strong> <span class="badge badge-neutral">x${l.qty}</span>
                                    <div class="text-xs text-muted">${escapeHTML(l.requester_name)} • ${escapeHTML(l.destination)} (${formatDateBR(l.date_out)})</div>
                                </div>
                                <div class="flex-row gap-xs">
                                    <button type="button" class="btn btn-xs btn-primary" data-dash-return="${escapeHTML(l.id)}" title="Registrar Devolução">Devolver</button>
                                </div>
                            </div>`).join('')}</div>`}
                </div>
            </div>
        </div>
    `;

    container.querySelectorAll('[data-nav]').forEach(el => {
        el.addEventListener('click', () => navigateTo(el.dataset.nav));
    });

    container.querySelector('#btn-find-free-room')?.addEventListener('click', () => {
        openFindFreeRoomModal(() => renderDashboard(container, navigateTo));
    });

    container.querySelector('#btn-open-mural')?.addEventListener('click', () => {
        openMuralModal(() => renderDashboard(container, navigateTo));
    });

    container.querySelector('#btn-dash-new-event')?.addEventListener('click', () => {
        openBookingModal({ booking_date: today }, () => renderDashboard(container, navigateTo));
    });

    container.querySelector('#btn-toggle-classes')?.addEventListener('click', () => {
        classesCollapsed = !classesCollapsed;
        renderDashboard(container, navigateTo);
    });

    container.querySelector('#chk-show-past-classes')?.addEventListener('change', (e) => {
        showPastClasses = e.target.checked;
        renderDashboard(container, navigateTo);
    });

    container.querySelectorAll('[data-cls-dept]').forEach(btn => {
        btn.addEventListener('click', () => {
            classesDeptFilter = btn.dataset.clsDept || 'ALL';
            renderDashboard(container, navigateTo);
        });
    });

    container.querySelector('#dash-new-loan')?.addEventListener('click', () => {
        openLoanModal(null, () => renderDashboard(container, navigateTo));
    });

    container.querySelectorAll('[data-dash-return]').forEach(b => {
        b.addEventListener('click', async () => {
            const loan = activeLoans.find(x => x.id === b.dataset.dashReturn);
            if (!loan || !confirm(`Registrar devolução de "${loan.material}" por ${loan.requester_name}?`)) return;
            await store.upsertRecord('v2_loans', 'loans', {
                ...loan,
                status: 'devolvido',
                resp_sec_in: store.getLoggedUserName(),
                date_in: new Date().toISOString(),
                updated_at: new Date().toISOString()
            });
            await store.logAudit('LOAN_RETURN', `Devolvido: ${loan.material} (${loan.requester_name})`, 'v2_loans', loan.id);
            showToast('Devolução registrada!', 'success');
            renderDashboard(container, navigateTo);
        });
    });

    if (options.openMural) {
        setTimeout(() => openMuralModal(() => renderDashboard(container, navigateTo)), 30);
    }
}

// ----------------------------------------------------------------------------
// MODAL: ENCONTRAR SALA VAGA (ANÁLISE IMEDIATA DE DIA/HORA + OUTROS DIAS/TURNOS)
// ----------------------------------------------------------------------------
export function openFindFreeRoomModal(onBooked = () => {}) {
    const now = new Date();
    const today = getLocalISODate(now);
    const curHour = now.getHours();
    const curMin = now.getMinutes();

    let defaultStart = '08:00';
    let defaultEnd = '10:00';
    let isNowInsideHours = false;
    if (curHour >= 8 && curHour < 22) {
        isNowInsideHours = true;
        defaultStart = `${String(curHour).padStart(2, '0')}:${String(curMin).padStart(2, '0')}`;
        if (curHour >= 20) {
            defaultEnd = '22:00';
        } else {
            defaultEnd = `${String(curHour + 2).padStart(2, '0')}:${String(curMin).padStart(2, '0')}`;
        }
    } else if (curHour >= 22) {
        defaultStart = '18:00';
        defaultEnd = '22:00';
    }

    const filterState = {
        date: today,
        startTime: defaultStart,
        endTime: defaultEnd,
        block: '',
        search: ''
    };

    const reservableRooms = (store.state.rooms || []).filter(r => r.active !== false && r.reservavel !== false);
    const blocks = Array.from(new Set(reservableRooms.map(r => r.block))).sort();

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="fr-backdrop">
            <div class="modal-card modal-lg">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-door-open"></i> Encontrar Sala Vaga</h3>
                    <button type="button" class="btn-icon" id="fr-close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body form-stack">
                    <div class="info-note" id="fr-status-note"></div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Dia</label>
                            <input type="date" id="fr-date" class="input" value="${escapeHTML(filterState.date)}">
                        </div>
                        <div class="form-group">
                            <label>Início</label>
                            <input type="time" id="fr-start" class="input" value="${escapeHTML(filterState.startTime)}">
                        </div>
                        <div class="form-group">
                            <label>Término</label>
                            <input type="time" id="fr-end" class="input" value="${escapeHTML(filterState.endTime)}">
                        </div>
                        <div class="form-group">
                            <label>Bloco</label>
                            <select id="fr-block" class="input">
                                <option value="">Todos</option>
                                ${blocks.map(b => `<option value="${escapeHTML(b)}">${escapeHTML(b)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="flex-between flex-wrap gap-xs">
                        <div class="flex-row flex-wrap gap-xs" id="fr-shift-chips">
                            ${Object.entries(PERIOD_TIMES).map(([p, t]) => `
                                <button type="button" class="chip-filter ${filterState.startTime === t.start && filterState.endTime === t.end ? 'active' : ''}" data-fr-shift="${p}">
                                    ${p} (${t.start}–${t.end})
                                </button>
                            `).join('')}
                        </div>
                        <input type="search" id="fr-search" class="input input-sm" placeholder="Filtrar sala ou bloco..." value="${escapeHTML(filterState.search)}" style="max-width:210px;">
                    </div>

                    <div id="fr-results-area" class="form-stack"></div>
                </div>
            </div>
        </div>
    `;

    const renderResultsArea = () => {
        const statusNote = modalRoot.querySelector('#fr-status-note');
        if (statusNote) {
            statusNote.innerHTML = filterState.date === today && isNowInsideHours
                ? `<i class="fa-solid fa-circle-check"></i> Analisando salas livres <strong>neste momento</strong> (${formatDateBR(filterState.date)}, janela ${escapeHTML(filterState.startTime)}–${escapeHTML(filterState.endTime)}).`
                : `<i class="fa-regular fa-clock"></i> Analisando salas livres para <strong>${formatDateBR(filterState.date)}</strong> das <strong>${escapeHTML(filterState.startTime)}</strong> às <strong>${escapeHTML(filterState.endTime)}</strong>.`;
        }

        modalRoot.querySelectorAll('[data-fr-shift]').forEach(btn => {
            const pt = PERIOD_TIMES[btn.dataset.frShift];
            btn.classList.toggle('active', Boolean(pt && filterState.startTime === pt.start && filterState.endTime === pt.end));
        });

        const { freeRooms, occupiedRooms } = computeAvailableRoomsForWindow({
            date: filterState.date,
            startTime: filterState.startTime,
            endTime: filterState.endTime,
            blockFilter: filterState.block,
            search: filterState.search
        }, store.state);

        const area = modalRoot.querySelector('#fr-results-area');
        if (!area) return;
        area.innerHTML = `
            <div class="flex-between">
                <strong><span class="badge badge-success">${freeRooms.length}</span> sala(s) vaga(s)</strong>
                <span class="text-xs text-muted">${occupiedRooms.length} sala(s) ocupada(s) neste horário</span>
            </div>
            <div class="free-rooms-list">
                ${freeRooms.length === 0 ? '<p class="empty-muted p-md">Nenhuma sala vaga encontrada para este horário/filtro.</p>' : freeRooms.map(item => `
                    <div class="free-room-item">
                        <div>
                            <span class="badge badge-charcoal">${escapeHTML(item.room.code)}</span>
                            <strong>${escapeHTML(item.room.old_name || item.room.category)}</strong>
                            <div class="text-xs text-muted">${escapeHTML(item.room.block)} • Livre até ${escapeHTML(item.freeUntil)}</div>
                        </div>
                        <button type="button" class="btn btn-xs btn-primary" data-fr-book="${escapeHTML(item.room.code)}">
                            <i class="fa-solid fa-calendar-plus"></i> Agendar
                        </button>
                    </div>
                `).join('')}
            </div>
        `;

        area.querySelectorAll('[data-fr-book]').forEach(btn => {
            btn.addEventListener('click', () => {
                openBookingModal({
                    room_code: btn.dataset.frBook,
                    booking_date: filterState.date,
                    start_time: filterState.startTime,
                    end_time: filterState.endTime
                }, onBooked);
            });
        });
    };

    modalRoot.querySelector('#fr-close')?.addEventListener('click', () => { modalRoot.innerHTML = ''; });
    modalRoot.querySelector('#fr-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'fr-backdrop') modalRoot.innerHTML = '';
    });
    modalRoot.querySelector('#fr-date')?.addEventListener('change', (e) => { filterState.date = e.target.value || today; renderResultsArea(); });
    modalRoot.querySelector('#fr-start')?.addEventListener('change', (e) => { filterState.startTime = e.target.value || defaultStart; renderResultsArea(); });
    modalRoot.querySelector('#fr-end')?.addEventListener('change', (e) => { filterState.endTime = e.target.value || defaultEnd; renderResultsArea(); });
    modalRoot.querySelector('#fr-block')?.addEventListener('change', (e) => { filterState.block = e.target.value; renderResultsArea(); });
    modalRoot.querySelector('#fr-search')?.addEventListener('input', (e) => {
        filterState.search = e.target.value;
        renderResultsArea();
    });

    modalRoot.querySelectorAll('[data-fr-shift]').forEach(btn => {
        btn.addEventListener('click', () => {
            const pt = PERIOD_TIMES[btn.dataset.frShift];
            if (pt) {
                filterState.startTime = pt.start;
                filterState.endTime = pt.end;
                modalRoot.querySelector('#fr-start').value = pt.start;
                modalRoot.querySelector('#fr-end').value = pt.end;
                renderResultsArea();
            }
        });
    });

    renderResultsArea();
}

// ----------------------------------------------------------------------------
// MODAL: MURAL DE RECADOS — QUADRO BRANCO ESCOLAR (POST-IT / MANUSCRITO / VOZ)
// ----------------------------------------------------------------------------
export function openMuralModal(onUpdated = () => {}) {
    const user = store.state.sessionUser;
    const authorName = user?.nome || user?.name || 'Secretaria';

    // Marca mural como lido imediatamente ao abrir e atualiza Sino de Notificações
    markMuralSeen(user, getLatestMuralTimestamp(store.state.notes || []));
    store.notify();

    let activeTool = 'postit'; // 'postit' | 'handwriting' | 'voice'
    let selectedColor = POSTIT_COLORS[0].bg;
    let penColor = '#1E1E1E';
    let penWidth = 3;
    let isEraser = false;
    let drawCaption = '';
    let voiceCaption = '';
    let isClosed = false;

    // Estado de áudio
    let mediaRecorder = null;
    let audioChunks = [];
    let recordedAudioUrl = '';
    let recordedDuration = 0;
    let recTimer = null;
    let isRecording = false;
    let recSessionToken = 0;

    const modalRoot = document.getElementById('modal-root');

    const cleanupMedia = () => {
        recSessionToken++;
        if (recTimer) { clearInterval(recTimer); recTimer = null; }
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            try { mediaRecorder.stop(); } catch (_) {}
        }
        mediaRecorder = null;
        isRecording = false;
    };

    const renderBoard = () => {
        if (isClosed) return;
        const notes = (store.state.notes || []).filter(n => n.active !== false);

        modalRoot.innerHTML = `
            <div class="modal-backdrop active" id="mural-backdrop">
                <div class="modal-card modal-xl whiteboard-modal">
                    <div class="modal-header whiteboard-header">
                        <div class="flex-row gap-sm">
                            <i class="fa-solid fa-chalkboard"></i>
                            <h3>Mural de Recados — Quadro Branco da Secretaria</h3>
                        </div>
                        <button type="button" class="btn-icon" id="wb-close" title="Fechar Quadro"><i class="fa-solid fa-xmark"></i></button>
                    </div>

                    <div class="whiteboard-surface">
                        <div class="whiteboard-notes-area" id="wb-notes-area">
                            ${notes.length === 0 ? `
                                <div class="whiteboard-empty">
                                    <i class="fa-regular fa-note-sticky"></i>
                                    <p>Quadro branco limpo! Fixe um post-it, escreva à mão ou grave um recado de voz na bandeja abaixo.</p>
                                </div>
                            ` : notes.map((n, idx) => {
                                const parsed = parseMuralNote(n.text);
                                const tiltClass = idx % 3 === 0 ? 'tilt-l' : (idx % 3 === 1 ? 'tilt-r' : '');
                                if (parsed.kind === 'handwriting' && parsed.imageDataUrl) {
                                    return `
                                        <div class="wb-note wb-note-drawing ${tiltClass}">
                                            <div class="wb-pin"></div>
                                             ${parsed.caption ? `<div class="wb-note-caption">${escapeHTML(parsed.caption)}</div>` : ''}
                                             <img src="${escapeHTML(parsed.imageDataUrl)}" alt="Recado manuscrito" class="wb-drawing-img">
                                            <div class="wb-note-foot">
                                                <span>${escapeHTML(n.author)} • ${formatDateTimeBR(n.created_at)}</span>
                                                <button type="button" class="btn-icon text-danger" data-wb-del="${escapeHTML(n.id)}" title="Apagar do quadro"><i class="fa-solid fa-eraser"></i></button>
                                            </div>
                                        </div>
                                    `;
                                }
                                if (parsed.kind === 'voice' && parsed.audioDataUrl) {
                                    return `
                                        <div class="wb-note wb-note-voice ${tiltClass}">
                                            <div class="wb-pin"></div>
                                            <div class="wb-voice-badge"><i class="fa-solid fa-microphone"></i> Recado de Voz ${parsed.durationSec ? `(${parsed.durationSec}s)` : ''}</div>
                                            ${parsed.caption ? `<div class="wb-note-caption">${escapeHTML(parsed.caption)}</div>` : ''}
                                            <audio controls src="${escapeHTML(parsed.audioDataUrl)}" class="wb-audio-player"></audio>
                                            <div class="wb-note-foot">
                                                <span>${escapeHTML(n.author)} • ${formatDateTimeBR(n.created_at)}</span>
                                                <button type="button" class="btn-icon text-danger" data-wb-del="${escapeHTML(n.id)}" title="Apagar do quadro"><i class="fa-solid fa-eraser"></i></button>
                                            </div>
                                        </div>
                                    `;
                                }
                                return `
                                    <div class="wb-note wb-note-postit ${tiltClass}" style="background:${escapeHTML(parsed.color || '#FEF08A')};">
                                        <div class="wb-pin"></div>
                                        <p class="wb-postit-text">${escapeHTML(parsed.text)}</p>
                                        <div class="wb-note-foot">
                                            <span>${escapeHTML(n.author)} • ${formatDateTimeBR(n.created_at)}</span>
                                            <button type="button" class="btn-icon text-danger" data-wb-del="${escapeHTML(n.id)}" title="Retirar post-it"><i class="fa-solid fa-trash"></i></button>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>

                        <!-- BANDEJA DO QUADRO BRANCO (MARCADORES, POST-IT, VOZ) -->
                        <div class="whiteboard-tray">
                            <div class="wb-tools-tabs">
                                <button type="button" class="wb-tool-btn ${activeTool === 'postit' ? 'active' : ''}" data-wb-tool="postit">
                                    <i class="fa-regular fa-note-sticky"></i> Post-it
                                </button>
                                <button type="button" class="wb-tool-btn ${activeTool === 'handwriting' ? 'active' : ''}" data-wb-tool="handwriting">
                                    <i class="fa-solid fa-pen-nib"></i> Escrito à mão
                                </button>
                                <button type="button" class="wb-tool-btn ${activeTool === 'voice' ? 'active' : ''}" data-wb-tool="voice">
                                    <i class="fa-solid fa-microphone"></i> Recado por Voz
                                </button>
                            </div>

                            ${activeTool === 'postit' ? `
                                <form id="wb-postit-form" class="wb-tool-panel">
                                    <div class="flex-row flex-wrap gap-xs mb-xs">
                                        <span class="text-xs text-muted">Cor do Post-it:</span>
                                        ${POSTIT_COLORS.map(c => `
                                            <button type="button" class="wb-color-swatch ${selectedColor === c.bg ? 'selected' : ''}" data-pi-color="${c.bg}" style="background:${c.bg};border-color:${c.border};" title="${escapeHTML(c.label)}"></button>
                                        `).join('')}
                                    </div>
                                    <div class="inline-form">
                                        <input type="text" id="wb-postit-input" class="input" placeholder="Escreva um recadinho para a equipe..." required>
                                        <button type="submit" class="btn btn-primary"><i class="fa-solid fa-thumbtack"></i> Fixar Post-it</button>
                                    </div>
                                </form>
                            ` : ''}

                            ${activeTool === 'handwriting' ? `
                                <div class="wb-tool-panel">
                                    <div class="flex-between flex-wrap gap-xs mb-xs">
                                        <div class="flex-row flex-wrap gap-xs">
                                            <span class="text-xs text-muted">Marcadores:</span>
                                            ${[['#1E1E1E', 'Preto'], ['#B11116', 'Vermelho'], ['#F15A22', 'Laranja IAD'], ['#1D4ED8', 'Azul']].map(([hex, lbl]) => `
                                                <button type="button" class="wb-marker-btn ${!isEraser && penColor === hex ? 'active' : ''}" data-pen-color="${hex}" style="background:${hex};" title="${lbl}"></button>
                                            `).join('')}
                                            <button type="button" class="btn btn-xs ${isEraser ? 'btn-primary' : 'btn-secondary'}" id="wb-eraser-btn"><i class="fa-solid fa-eraser"></i> Borracha</button>
                                            <button type="button" class="btn btn-xs btn-secondary" id="wb-clear-canvas">Limpar</button>
                                        </div>
                                        <input type="text" id="wb-draw-caption" class="input input-sm" placeholder="Título opcional..." value="${escapeHTML(drawCaption)}" style="max-width:200px;">
                                    </div>
                                    <div class="wb-canvas-wrap">
                                        <canvas id="wb-canvas" width="560" height="170"></canvas>
                                    </div>
                                    <div class="flex-row" style="justify-content:flex-end;margin-top:8px;">
                                        <button type="button" class="btn btn-primary btn-sm" id="wb-save-drawing"><i class="fa-solid fa-thumbtack"></i> Fixar no Quadro</button>
                                    </div>
                                </div>
                            ` : ''}

                            ${activeTool === 'voice' ? `
                                <div class="wb-tool-panel">
                                    <div class="flex-row flex-wrap gap-sm mb-xs">
                                        <button type="button" class="btn btn-sm ${isRecording ? 'btn-danger' : 'btn-primary'}" id="wb-rec-toggle">
                                            <i class="fa-solid ${isRecording ? 'fa-stop' : 'fa-microphone'}"></i>
                                            ${isRecording ? 'Parar Gravação' : 'Gravar Recado (máx. 45s)'}
                                        </button>
                                        <span id="wb-rec-timer" class="text-sm">${isRecording ? `Gravando: ${recordedDuration}s / 45s` : (recordedAudioUrl ? `Áudio pronto (${recordedDuration}s)` : 'Pronto para gravar')}</span>
                                        <input type="text" id="wb-voice-caption" class="input input-sm" placeholder="Assunto do recado (opcional)..." value="${escapeHTML(voiceCaption)}" style="max-width:240px;">
                                    </div>
                                    ${recordedAudioUrl ? `
                                        <div class="flex-between flex-wrap gap-sm mt-xs">
                                            <audio controls src="${escapeHTML(recordedAudioUrl)}" style="height:36px;flex:1;"></audio>
                                            <button type="button" class="btn btn-primary btn-sm" id="wb-save-voice"><i class="fa-solid fa-thumbtack"></i> Fixar Recado de Voz</button>
                                        </div>
                                    ` : ''}
                                    <div id="wb-voice-error" class="text-xs text-danger mt-xs"></div>
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;

        const closeModal = () => {
            isClosed = true;
            cleanupMedia();
            markMuralSeen(user, getLatestMuralTimestamp(store.state.notes || []));
            modalRoot.innerHTML = '';
            onUpdated();
        };

        modalRoot.querySelector('#wb-close')?.addEventListener('click', closeModal);
        modalRoot.querySelector('#mural-backdrop')?.addEventListener('click', (e) => {
            if (e.target.id === 'mural-backdrop') closeModal();
        });

        modalRoot.querySelectorAll('[data-wb-tool]').forEach(btn => {
            btn.addEventListener('click', () => {
                cleanupMedia();
                activeTool = btn.dataset.wbTool;
                renderBoard();
            });
        });

        modalRoot.querySelectorAll('[data-wb-del]').forEach(btn => {
            btn.addEventListener('click', async () => {
                await store.softDeleteRecord('v2_notes', 'notes', btn.dataset.wbDel, { active: false });
                showToast('Recado removido do quadro.', 'info');
                renderBoard();
            });
        });

        // Tool 1: Post-it
        modalRoot.querySelectorAll('[data-pi-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                selectedColor = sw.dataset.piColor;
                modalRoot.querySelectorAll('[data-pi-color]').forEach(x => x.classList.remove('selected'));
                sw.classList.add('selected');
            });
        });

        modalRoot.querySelector('#wb-postit-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const text = modalRoot.querySelector('#wb-postit-input').value.trim();
            if (!text) return;
            const nowIso = new Date().toISOString();
            const savedRes = await store.upsertRecord('v2_notes', 'notes', {
                id: generateId('note'),
                text: serializeMuralNote({ kind: 'postit', color: selectedColor, text }),
                author: authorName,
                pinned: true,
                active: true,
                created_at: nowIso
            });
            markMuralSeen(user, getLatestMuralTimestamp(store.state.notes || [], savedRes?.data?.created_at || nowIso));
            await store.logAudit('MURAL_POSTIT', `Post-it fixado: ${text.slice(0, 50)}`, 'v2_notes');
            showToast('Post-it fixado no quadro!', 'success');
            renderBoard();
        });

        // Tool 2: Escrito à mão (Canvas)
        if (activeTool === 'handwriting') {
            const canvas = modalRoot.querySelector('#wb-canvas');
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            let drawing = false;
            let hasStrokes = false;

            const getPos = (ev) => {
                const rect = canvas.getBoundingClientRect();
                const scaleX = canvas.width / rect.width;
                const scaleY = canvas.height / rect.height;
                return {
                    x: (ev.clientX - rect.left) * scaleX,
                    y: (ev.clientY - rect.top) * scaleY
                };
            };

            canvas.addEventListener('pointerdown', (ev) => {
                drawing = true;
                hasStrokes = true;
                canvas.setPointerCapture?.(ev.pointerId);
                const p = getPos(ev);
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
            });

            canvas.addEventListener('pointermove', (ev) => {
                if (!drawing) return;
                const p = getPos(ev);
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                ctx.strokeStyle = isEraser ? '#FFFFFF' : penColor;
                ctx.lineWidth = isEraser ? 16 : penWidth;
                ctx.lineTo(p.x, p.y);
                ctx.stroke();
            });

            const endStroke = () => { drawing = false; };
            canvas.addEventListener('pointerup', endStroke);
            canvas.addEventListener('pointercancel', endStroke);

            modalRoot.querySelectorAll('[data-pen-color]').forEach(mb => {
                mb.addEventListener('click', () => {
                    isEraser = false;
                    penColor = mb.dataset.penColor;
                    modalRoot.querySelectorAll('[data-pen-color]').forEach(x => x.classList.remove('active'));
                    mb.classList.add('active');
                    modalRoot.querySelector('#wb-eraser-btn')?.classList.replace('btn-primary', 'btn-secondary');
                });
            });

            modalRoot.querySelector('#wb-eraser-btn')?.addEventListener('click', (e) => {
                isEraser = !isEraser;
                e.currentTarget.className = `btn btn-xs ${isEraser ? 'btn-primary' : 'btn-secondary'}`;
            });

            modalRoot.querySelector('#wb-clear-canvas')?.addEventListener('click', () => {
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                hasStrokes = false;
            });

            modalRoot.querySelector('#wb-draw-caption')?.addEventListener('input', (e) => {
                drawCaption = e.target.value;
            });

            modalRoot.querySelector('#wb-save-drawing')?.addEventListener('click', async () => {
                if (!hasStrokes) {
                    return showToast('Desenhe ou escreva algo no quadro antes de fixar.', 'warning');
                }
                // Exporta imagem compacta otimizada
                const imageDataUrl = canvas.toDataURL('image/webp', 0.8);
                const caption = modalRoot.querySelector('#wb-draw-caption')?.value.trim() || '';
                const nowIso = new Date().toISOString();
                const savedRes = await store.upsertRecord('v2_notes', 'notes', {
                    id: generateId('note'),
                    text: serializeMuralNote({ kind: 'handwriting', imageDataUrl, caption }),
                    author: authorName,
                    pinned: true,
                    active: true,
                    created_at: nowIso
                });
                drawCaption = '';
                markMuralSeen(user, getLatestMuralTimestamp(store.state.notes || [], savedRes?.data?.created_at || nowIso));
                await store.logAudit('MURAL_DRAWING', 'Recado manuscrito fixado no quadro', 'v2_notes');
                showToast('Recado escrito à mão fixado no quadro!', 'success');
                renderBoard();
            });
        }

        // Tool 3: Recado por Voz
        if (activeTool === 'voice') {
            modalRoot.querySelector('#wb-voice-caption')?.addEventListener('input', (e) => {
                voiceCaption = e.target.value;
            });

            modalRoot.querySelector('#wb-rec-toggle')?.addEventListener('click', async () => {
                const errEl = modalRoot.querySelector('#wb-voice-error');
                if (isRecording && mediaRecorder) {
                    mediaRecorder.stop();
                    return;
                }

                if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                    errEl.textContent = 'Gravação de áudio não suportada neste navegador ou contexto sem HTTPS/microfone.';
                    return;
                }

                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    if (isClosed || activeTool !== 'voice') {
                        stream.getTracks().forEach(t => t.stop());
                        return;
                    }
                    audioChunks = [];
                    recordedAudioUrl = '';
                    recordedDuration = 0;
                    const myToken = ++recSessionToken;
                    const recorder = new MediaRecorder(stream);
                    mediaRecorder = recorder;
                    const recMimeType = recorder.mimeType || 'audio/webm';

                    recorder.ondataavailable = (ev) => {
                        if (ev.data && ev.data.size > 0) audioChunks.push(ev.data);
                    };

                    recorder.onstop = () => {
                        stream.getTracks().forEach(t => t.stop());
                        if (recTimer) { clearInterval(recTimer); recTimer = null; }
                        isRecording = false;
                        if (isClosed || myToken !== recSessionToken) return;
                        const blob = new Blob(audioChunks, { type: recMimeType });
                        const reader = new FileReader();
                        reader.onload = () => {
                            if (isClosed || myToken !== recSessionToken) return;
                            recordedAudioUrl = String(reader.result || '');
                            renderBoard();
                        };
                        reader.readAsDataURL(blob);
                    };

                    isRecording = true;
                    recorder.start();
                    recTimer = setInterval(() => {
                        if (isClosed || myToken !== recSessionToken) {
                            clearInterval(recTimer);
                            return;
                        }
                        recordedDuration++;
                        const timerEl = modalRoot.querySelector('#wb-rec-timer');
                        if (timerEl) timerEl.textContent = `Gravando: ${recordedDuration}s / 45s`;
                        if (recordedDuration >= 45 && recorder.state === 'recording') {
                            recorder.stop();
                        }
                    }, 1000);
                    renderBoard();
                } catch (err) {
                    errEl.textContent = `Não foi possível acessar o microfone (${err.message || 'permissão negada'}). Você ainda pode deixar Post-it ou recado escrito à mão.`;
                }
            });

            modalRoot.querySelector('#wb-save-voice')?.addEventListener('click', async () => {
                if (!recordedAudioUrl) return;
                const caption = modalRoot.querySelector('#wb-voice-caption')?.value.trim() || '';
                const nowIso = new Date().toISOString();
                const savedRes = await store.upsertRecord('v2_notes', 'notes', {
                    id: generateId('note'),
                    text: serializeMuralNote({
                        kind: 'voice',
                        audioDataUrl: recordedAudioUrl,
                        durationSec: recordedDuration,
                        caption
                    }),
                    author: authorName,
                    pinned: true,
                    active: true,
                    created_at: nowIso
                });
                markMuralSeen(user, getLatestMuralTimestamp(store.state.notes || [], savedRes?.data?.created_at || nowIso));
                recordedAudioUrl = '';
                recordedDuration = 0;
                voiceCaption = '';
                await store.logAudit('MURAL_VOICE', 'Recado de voz fixado no quadro', 'v2_notes');
                showToast('Recado de voz fixado no quadro!', 'success');
                renderBoard();
            });
        }
    };

    renderBoard();
}
