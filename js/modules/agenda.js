/**
 * Módulo Agendamentos & Horários — Agenda Unificada de Eventos, Recorrência estilo Google Agenda,
 * Turnos Oficiais (08–12 / 14–18 / 18–22), Busca de Salas Vagas, Grade Semanal,
 * Importador CSV/Excel, Exportador .ICS e Sync Google Agenda Único (secretaria.iad@ufjf.br).
 */

import { store } from '../services/store.js';
import {
    UNIFIED_GOOGLE_CALENDAR,
    buildICSContent,
    checkBookingConflicts,
    computeFreeSlotsForDate,
    downloadICS,
    generateRecurrenceDates,
    getEffectiveClassesForDate,
    resolveEventVisualKind,
    triggerGoogleCalendarSync
} from '../services/calendar-sync.js';
import { IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import { PERIOD_TIMES, SHIFT_SHORTCUTS } from '../data/default-settings-seed.js';
import {
    addDaysISO,
    escapeHTML,
    formatDateBR,
    generateId,
    getDayOfWeekPT,
    getLocalISODate,
    showToast,
    toMinutes
} from '../utils/dom.js';

const uiState = {
    activeTab: 'timeline', // 'timeline' | 'vagos' | 'reservas'
    selectedDate: getLocalISODate(),
    timelineMode: 'day', // 'day' | 'week'
    blockFilter: '',
    gradeDept: 'Todas',
    gradeDay: getDayOfWeekPT(getLocalISODate()) === 'Domingo' ? 'Segunda' : getDayOfWeekPT(getLocalISODate()),
    vagosRoomFilter: ''
};

export function renderAgenda(container, options = {}) {
    if (options.initialTab) uiState.activeTab = options.initialTab;

    const s = store.state;
    const isAdmin = s.isAdmin;
    const isLogged = Boolean(s.sessionUser);
    const activeSem = store.getActiveSemester();
    const reservableRooms = (s.rooms || []).filter(r => r.active !== false && r.reservavel !== false);
    const blocks = Array.from(new Set(reservableRooms.map(r => r.block))).sort();

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-calendar-check"></i> Espaços do IAD • Semestre ${escapeHTML(activeSem?.title || 'Atual')}</span>
                <h1>${isAdmin ? 'Agendamentos & Eventos' : 'Salas Vagas & Agenda'}</h1>
                <p class="subtitle">Consulte salas vagas, visualize a timeline das 08h às 22h e agende aulas semanais ou eventos pontuais/recorrentes.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-export-ics" title="Exportar agenda e grade do semestre para .ics">
                    <i class="fa-solid fa-file-export"></i> Exportar .ICS
                </button>
                ${isAdmin ? `
                <button class="btn btn-secondary" id="btn-sync-gcal" title="Sincronizar com Google Agenda (${escapeHTML(UNIFIED_GOOGLE_CALENDAR.email)})">
                    <i class="fa-brands fa-google"></i> Sincronizar Google Agenda
                </button>
                ` : ''}
                ${isLogged ? `
                <button class="btn btn-primary" id="btn-new-booking">
                    <i class="fa-solid fa-calendar-plus"></i> ${isAdmin ? 'Novo Evento / Aula' : 'Solicitar Agendamento'}
                </button>
                ` : ''}
            </div>
        </div>

        <div class="calendar-legend-strip mb-md">
            <span class="legend-chip"><span class="dot dot-aulas"></span> Aula (Semanal)</span>
            <span class="legend-chip"><span class="dot dot-eventos"></span> Evento / Reserva</span>
            <span class="legend-chip"><span class="dot dot-reunioes"></span> Reunião</span>
            <span class="legend-chip"><span class="dot dot-pendente"></span> Pendente</span>
            <span class="legend-chip text-muted"><i class="fa-brands fa-google"></i> Agenda única: <strong>${escapeHTML(UNIFIED_GOOGLE_CALENDAR.email)}</strong></span>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${uiState.activeTab === 'timeline' ? 'active' : ''}" data-agenda-tab="timeline">
                <i class="fa-solid fa-timeline"></i> Timeline (08h–22h)
            </button>
            <button class="tab-pill ${uiState.activeTab === 'vagos' ? 'active' : ''}" data-agenda-tab="vagos">
                <i class="fa-solid fa-magnifying-glass-location"></i> Salas Vagas
            </button>
            <button class="tab-pill ${uiState.activeTab === 'reservas' ? 'active' : ''}" data-agenda-tab="reservas">
                <i class="fa-solid fa-list-check"></i> Eventos & Reservas (${(s.bookings || []).filter(b => b.status !== 'cancelado').length})
            </button>
        </div>

        <div id="agenda-tab-content"></div>
    `;

    container.querySelectorAll('[data-agenda-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
            uiState.activeTab = btn.dataset.agendaTab;
            renderAgenda(container);
        });
    });

    container.querySelector('#btn-new-booking')?.addEventListener('click', () => {
        openBookingModal({ booking_date: uiState.selectedDate }, () => renderAgenda(container));
    });

    container.querySelector('#btn-export-ics')?.addEventListener('click', () => {
        const ics = buildICSContent({
            bookings: s.bookings || [],
            classes: s.classes || [],
            classExceptions: s.classExceptions || [],
            semester: activeSem
        });
        downloadICS(`agenda-iad-${activeSem?.title || 'ufjf'}.ics`, ics);
        showToast('Arquivo .ICS gerado com datas do semestre ativo!', 'success');
    });

    container.querySelector('#btn-sync-gcal')?.addEventListener('click', async () => {
        const btn = container.querySelector('#btn-sync-gcal');
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sincronizando...';
        const res = await triggerGoogleCalendarSync({ action: 'reconcile' }, s.settings);
        if (res.skipped) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-brands fa-google"></i> Sincronizar Google Agenda';
            showToast('Configure a URL do Web App Google Agenda em Secretaria → Configurações.', 'warning');
            return;
        }
        const resClasses = await triggerGoogleCalendarSync({ action: 'sync_classes' }, s.settings);
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-brands fa-google"></i> Sincronizar Google Agenda';
        if (res.ok || resClasses.ok) {
            showToast(`Sincronização enviada para ${UNIFIED_GOOGLE_CALENDAR.email}!`, 'success');
        } else {
            showToast(`Aviso na sincronização: ${res.error || 'verifique a URL do Apps Script'}`, 'error');
        }
    });

    const contentEl = container.querySelector('#agenda-tab-content');
    if (uiState.activeTab === 'timeline') {
        renderTimelineTab(contentEl, reservableRooms, blocks, () => renderAgenda(container));
    } else if (uiState.activeTab === 'vagos') {
        renderVagosTab(contentEl, reservableRooms, () => renderAgenda(container));
    } else {
        renderReservasTab(contentEl, () => renderAgenda(container));
    }
}

export function renderHorarios(container) {
    const s = store.state;
    const isAdmin = s.isAdmin;
    const activeSem = store.getActiveSemester();

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-clock"></i> Grade Semestral • Turnos 08–12 / 14–18 / 18–22</span>
                <h1>Horários & Grade de Aulas</h1>
                <p class="subtitle">Organização por turnos oficiais (Manhã 08h–12h, Tarde 14h–18h, Noite 18h–22h) no semestre ${escapeHTML(activeSem?.title || 'Atual')}.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="hor-export-ics"><i class="fa-solid fa-file-export"></i> Exportar .ICS</button>
                ${isAdmin ? `
                <button class="btn btn-secondary" id="hor-import-btn"><i class="fa-solid fa-file-import"></i> Importar CSV / Excel</button>
                <button class="btn btn-primary" id="hor-new-class"><i class="fa-solid fa-plus"></i> Nova Aula (15 semanas)</button>
                ` : ''}
            </div>
        </div>
        <div id="horarios-body"></div>
    `;

    container.querySelector('#hor-export-ics')?.addEventListener('click', () => {
        const ics = buildICSContent({
            bookings: s.bookings || [],
            classes: s.classes || [],
            classExceptions: s.classExceptions || [],
            semester: activeSem
        });
        downloadICS(`horarios-iad-${activeSem?.title || 'ufjf'}.ics`, ics);
        showToast('Arquivo .ICS gerado!', 'success');
    });

    container.querySelector('#hor-import-btn')?.addEventListener('click', () => {
        openGradeImportModal(() => renderHorarios(container));
    });

    container.querySelector('#hor-new-class')?.addEventListener('click', () => {
        openBookingModal({ event_category: 'aula' }, () => renderHorarios(container));
    });

    renderGradeTab(container.querySelector('#horarios-body'), () => renderHorarios(container));
}

function renderTimelineTab(target, reservableRooms, blocks, onRefresh) {
    const s = store.state;
    const isLogged = Boolean(s.sessionUser);
    const activeSem = store.getActiveSemester();
    const holidays = Array.isArray(activeSem?.holidays) ? activeSem.holidays : [];
    const isHoliday = holidays.includes(uiState.selectedDate);

    const filteredRooms = reservableRooms
        .filter(r => !uiState.blockFilter || r.block === uiState.blockFilter);

    // Turnos oficiais: 08:00 até 22:00 (14 faixas de 1h: 08h..21h)
    const HOURS = Array.from({ length: 14 }, (_, i) => i + 8);

    const dayName = getDayOfWeekPT(uiState.selectedDate);
    const classesToday = getEffectiveClassesForDate(uiState.selectedDate, s);
    const bookingsToday = (s.bookings || []).filter(
        b => b.booking_date === uiState.selectedDate && (b.status === 'confirmado' || b.status === 'pendente')
    );

    target.innerHTML = `
        <div class="card mb-md">
            <div class="card-body filter-bar">
                <div class="filter-group">
                    <label>Data</label>
                    <div class="flex-row gap-xs">
                        <button class="btn btn-ghost btn-sm" id="tl-prev-day" title="Dia anterior"><i class="fa-solid fa-chevron-left"></i></button>
                        <input type="date" id="tl-date" class="input" value="${uiState.selectedDate}">
                        <button class="btn btn-ghost btn-sm" id="tl-next-day" title="Próximo dia"><i class="fa-solid fa-chevron-right"></i></button>
                        <button class="btn btn-secondary btn-sm" id="tl-today">Hoje</button>
                    </div>
                </div>
                <div class="filter-group">
                    <label>Bloco</label>
                    <select id="tl-block" class="input">
                        <option value="">Todos os Blocos (${reservableRooms.length} salas)</option>
                        ${blocks.map(b => `<option value="${escapeHTML(b)}" ${uiState.blockFilter === b ? 'selected' : ''}>${escapeHTML(b)}</option>`).join('')}
                    </select>
                </div>
                <div class="filter-group">
                    <label>Visão</label>
                    <div class="segmented-control">
                        <button class="seg-btn ${uiState.timelineMode === 'day' ? 'active' : ''}" data-tl-mode="day">Dia (Timeline)</button>
                        <button class="seg-btn ${uiState.timelineMode === 'week' ? 'active' : ''}" data-tl-mode="week">Semana</button>
                    </div>
                </div>
            </div>
        </div>

        ${isHoliday ? `
        <div class="banner-alert banner-info mb-md">
            <i class="fa-solid fa-umbrella-beach"></i>
            <div><strong>Feriado / Recesso configurado no semestre (${formatDateBR(uiState.selectedDate)}):</strong> A grade regular de aulas está automaticamente suspensa nesta data.</div>
        </div>` : ''}

        ${uiState.timelineMode === 'day' ? `
        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-grip-lines"></i> ${escapeHTML(dayName)}, ${formatDateBR(uiState.selectedDate)} — ${filteredRooms.length} espaços exibidos</h3>
                ${isLogged ? '<span class="text-xs text-muted">Clique em uma linha de sala para agendar evento</span>' : '<span class="text-xs text-muted">Faça login para solicitar agendamentos</span>'}
            </div>
            <div class="timeline-scroll">
                <div class="timeline-grid" style="min-width: 920px;">
                    <div class="timeline-header-row">
                        <div class="timeline-room-col">Espaço</div>
                        <div class="timeline-hours-track timeline-hours-14">
                            ${HOURS.map(h => `<div class="timeline-hour-cell">${String(h).padStart(2, '0')}h</div>`).join('')}
                        </div>
                    </div>
                    ${filteredRooms.map(room => {
                        const roomClasses = classesToday.filter(c => c.room_code === room.code);
                        const roomBookings = bookingsToday.filter(b => b.room_code === room.code);

                        const events = [
                            ...roomClasses.map(c => ({
                                start: c.start_time,
                                end: c.end_time,
                                title: c.subject,
                                sub: c.professor,
                                kind: 'aulas'
                            })),
                            ...roomBookings.map(b => ({
                                start: b.start_time,
                                end: b.end_time,
                                title: b.title,
                                sub: b.requester_name,
                                kind: resolveEventVisualKind(b)
                            }))
                        ];

                        return `
                            <div class="timeline-row ${isLogged ? 'clickable-room' : ''}" data-tl-room="${escapeHTML(room.code)}">
                                <div class="timeline-room-col">
                                    <div class="room-code-line">
                                        <strong>${escapeHTML(room.code)}</strong>
                                    </div>
                                    <span class="room-sub">${escapeHTML(room.old_name || room.category)}</span>
                                </div>
                                <div class="timeline-hours-track timeline-hours-14">
                                    ${HOURS.map(() => '<div class="timeline-slot-bg"></div>').join('')}
                                    ${events.map(ev => renderTimelineBlock(ev)).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        </div>` : renderWeekSummary(uiState.selectedDate, filteredRooms, s)}
    `;

    target.querySelector('#tl-date')?.addEventListener('change', (e) => {
        uiState.selectedDate = e.target.value || getLocalISODate();
        renderTimelineTab(target, reservableRooms, blocks, onRefresh);
    });
    target.querySelector('#tl-prev-day')?.addEventListener('click', () => {
        uiState.selectedDate = addDaysISO(uiState.selectedDate, -1);
        renderTimelineTab(target, reservableRooms, blocks, onRefresh);
    });
    target.querySelector('#tl-next-day')?.addEventListener('click', () => {
        uiState.selectedDate = addDaysISO(uiState.selectedDate, 1);
        renderTimelineTab(target, reservableRooms, blocks, onRefresh);
    });
    target.querySelector('#tl-today')?.addEventListener('click', () => {
        uiState.selectedDate = getLocalISODate();
        renderTimelineTab(target, reservableRooms, blocks, onRefresh);
    });
    target.querySelector('#tl-block')?.addEventListener('change', (e) => {
        uiState.blockFilter = e.target.value;
        renderTimelineTab(target, reservableRooms, blocks, onRefresh);
    });
    target.querySelectorAll('[data-tl-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            uiState.timelineMode = btn.dataset.tlMode;
            renderTimelineTab(target, reservableRooms, blocks, onRefresh);
        });
    });

    if (isLogged) {
        target.querySelectorAll('[data-tl-room]').forEach(row => {
            row.addEventListener('click', () => {
                openBookingModal({ room_code: row.dataset.tlRoom, booking_date: uiState.selectedDate }, onRefresh);
            });
        });
    }
}

function renderTimelineBlock(ev) {
    const dayStart = 8 * 60;
    const dayEnd = 22 * 60;
    const totalSpan = 14 * 60; // 08:00 -> 22:00
    const sMin = Math.max(dayStart, toMinutes(ev.start));
    const eMin = Math.min(dayEnd, toMinutes(ev.end));
    if (Number.isNaN(sMin) || Number.isNaN(eMin) || eMin <= sMin) return '';

    const leftPct = ((sMin - dayStart) / totalSpan) * 100;
    const widthPct = Math.max(2.5, ((eMin - sMin) / totalSpan) * 100);
    return `
        <div class="timeline-block tl-${escapeHTML(ev.kind)}"
             style="left: ${leftPct.toFixed(2)}%; width: ${widthPct.toFixed(2)}%;"
             title="${escapeHTML(`${ev.start}-${ev.end} | ${ev.title} (${ev.sub || ''})`)}">
            <span class="tl-time">${escapeHTML(ev.start)}</span>
            <span class="tl-title">${escapeHTML(ev.title)}</span>
        </div>
    `;
}

function renderWeekSummary(baseDate, filteredRooms, state) {
    const startOfWeekDate = new Date(`${baseDate}T12:00:00`);
    const dayIdx = startOfWeekDate.getDay();
    const diffToMon = dayIdx === 0 ? -6 : 1 - dayIdx;
    startOfWeekDate.setDate(startOfWeekDate.getDate() + diffToMon);
    const monISO = getLocalISODate(startOfWeekDate);
    const weekDays = Array.from({ length: 6 }, (_, i) => addDaysISO(monISO, i));

    return `
        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-calendar-week"></i> Visão Semanal (${formatDateBR(weekDays[0])} a ${formatDateBR(weekDays[5])})</h3>
            </div>
            <div class="card-body week-grid">
                ${weekDays.map(dISO => {
                    const classes = getEffectiveClassesForDate(dISO, state)
                        .filter(c => filteredRooms.some(r => r.code === c.room_code));
                    const bookings = (state.bookings || []).filter(
                        b => b.booking_date === dISO &&
                            (b.status === 'confirmado' || b.status === 'pendente') &&
                            filteredRooms.some(r => r.code === b.room_code)
                    );
                    const dow = getDayOfWeekPT(dISO);
                    return `
                        <div class="week-col">
                            <div class="week-col-header">
                                <strong>${escapeHTML(dow)}</strong>
                                <span>${formatDateBR(dISO)}</span>
                            </div>
                            <div class="week-col-body">
                                ${classes.length + bookings.length === 0 ? '<p class="text-xs text-muted">Livre</p>' : ''}
                                ${classes.map(c => `
                                    <div class="week-chip chip-aulas">
                                        <strong>[${escapeHTML(c.room_code)}]</strong> ${escapeHTML(c.start_time)} — ${escapeHTML(c.subject)}
                                    </div>
                                `).join('')}
                                ${bookings.map(b => `
                                    <div class="week-chip ${b.status === 'pendente' ? 'chip-pending' : 'chip-reserva'}">
                                        <strong>[${escapeHTML(b.room_code)}]</strong> ${escapeHTML(b.start_time)} — ${escapeHTML(b.title)}
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        </div>
    `;
}

function renderVagosTab(target, reservableRooms, onRefresh) {
    const s = store.state;
    const isLogged = Boolean(s.sessionUser);
    const results = computeFreeSlotsForDate(uiState.selectedDate, s, uiState.vagosRoomFilter);

    target.innerHTML = `
        <div class="card mb-md">
            <div class="card-body filter-bar">
                <div class="filter-group">
                    <label>Data da Consulta</label>
                    <input type="date" id="vagos-date" class="input" value="${uiState.selectedDate}">
                </div>
                <div class="filter-group">
                    <label>Filtrar Sala Específica</label>
                    <select id="vagos-room" class="input">
                        <option value="">Todas as salas reserváveis (${reservableRooms.length})</option>
                        ${reservableRooms.map(r => `<option value="${escapeHTML(r.code)}" ${uiState.vagosRoomFilter === r.code ? 'selected' : ''}>${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.category)}</option>`).join('')}
                    </select>
                </div>
                <div class="filter-group">
                    <label>Atalhos Rápidos</label>
                    <div class="flex-row gap-xs">
                        <button class="btn btn-sm btn-secondary" data-quick-offset="0">Hoje</button>
                        <button class="btn btn-sm btn-secondary" data-quick-offset="1">Amanhã</button>
                        <button class="btn btn-sm btn-secondary" data-quick-offset="7">+7 dias</button>
                    </div>
                </div>
            </div>
        </div>

        <div class="vagos-grid">
            ${results.filter(r => r.free.length > 0).map(r => `
                <div class="vago-card">
                    <div class="vago-head">
                        <div>
                            <span class="badge badge-charcoal">${escapeHTML(r.room.code)}</span>
                            <strong>${escapeHTML(r.room.old_name || r.room.category)}</strong>
                        </div>
                        <span class="text-xs text-muted">${escapeHTML(r.room.block)}</span>
                    </div>
                    <div class="vago-slots">
                        ${r.free.map(slot => `
                            <button class="slot-btn"
                                data-slot-room="${escapeHTML(r.room.code)}"
                                data-slot-start="${escapeHTML(slot.start)}"
                                data-slot-end="${escapeHTML(slot.end)}"
                                ${!isLogged ? 'disabled title="Faça login para agendar"' : ''}>
                                <span><i class="fa-regular fa-circle-check"></i> ${escapeHTML(slot.start)} – ${escapeHTML(slot.end)}</span>
                                ${isLogged ? '<span class="slot-cta">Agendar</span>' : ''}
                            </button>
                        `).join('')}
                    </div>
                    ${r.occupied.length > 0 ? `
                    <details class="vago-occupied">
                        <summary>${r.occupied.length} horário(s) ocupado(s)</summary>
                        ${r.occupied.map(o => `<div class="occ-line">${escapeHTML(o.start)}–${escapeHTML(o.end)} • ${escapeHTML(o.label)}</div>`).join('')}
                    </details>` : ''}
                </div>
            `).join('')}
        </div>
    `;

    target.querySelector('#vagos-date')?.addEventListener('change', (e) => {
        uiState.selectedDate = e.target.value || getLocalISODate();
        renderVagosTab(target, reservableRooms, onRefresh);
    });
    target.querySelector('#vagos-room')?.addEventListener('change', (e) => {
        uiState.vagosRoomFilter = e.target.value;
        renderVagosTab(target, reservableRooms, onRefresh);
    });
    target.querySelectorAll('[data-quick-offset]').forEach(btn => {
        btn.addEventListener('click', () => {
            uiState.selectedDate = addDaysISO(getLocalISODate(), Number(btn.dataset.quickOffset));
            renderVagosTab(target, reservableRooms, onRefresh);
        });
    });
    target.querySelectorAll('.slot-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openBookingModal({
                room_code: btn.dataset.slotRoom,
                booking_date: uiState.selectedDate,
                start_time: btn.dataset.slotStart,
                end_time: btn.dataset.slotEnd
            }, onRefresh);
        });
    });
}

function renderGradeTab(target, onRefresh) {
    const s = store.state;
    const isAdmin = s.isAdmin;
    const activeSem = store.getActiveSemester();
    const days = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

    const classes = (s.classes || [])
        .filter(c => c.active !== false && c.day_of_week === uiState.gradeDay)
        .filter(c => uiState.gradeDept === 'Todas' || c.department === uiState.gradeDept)
        .sort((a, b) => (a.start_time || '').localeCompare(b.start_time || ''));

    const deptFilters = ['Todas', ...IAD_DEPARTMENTS.filter(d => d.startsWith('Departamento'))];

    const byShift = [
        { key: 'Manhã', label: 'Manhã (08:00 – 12:00)', items: classes.filter(c => c.period === 'Manhã' || toMinutes(c.start_time) < 12 * 60) },
        { key: 'Tarde', label: 'Tarde (14:00 – 18:00)', items: classes.filter(c => c.period === 'Tarde' || (toMinutes(c.start_time) >= 12 * 60 && toMinutes(c.start_time) < 18 * 60)) },
        { key: 'Noite', label: 'Noite (18:00 – 22:00)', items: classes.filter(c => c.period === 'Noite' || toMinutes(c.start_time) >= 18 * 60) }
    ];

    target.innerHTML = `
        <div class="card mb-md">
            <div class="card-body">
                <div class="flex-between flex-wrap gap-md mb-md">
                    <div class="tabs-bar">
                        ${days.map(d => `<button class="tab-pill ${uiState.gradeDay === d ? 'active' : ''}" data-grade-day="${d}">${d}</button>`).join('')}
                    </div>
                    ${isAdmin ? `
                    <button class="btn btn-primary btn-sm" id="btn-add-class"><i class="fa-solid fa-plus"></i> Nova Aula na Grade</button>
                    ` : ''}
                </div>
                <div class="flex-row flex-wrap gap-xs">
                    ${deptFilters.map(dept => `
                        <button class="chip-filter ${uiState.gradeDept === dept ? 'active' : ''}" data-grade-dept="${escapeHTML(dept)}">${escapeHTML(dept)}</button>
                    `).join('')}
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-chalkboard"></i> Aulas de ${escapeHTML(uiState.gradeDay)} — Semestre ${escapeHTML(activeSem?.title || '')}</h3>
                <span class="badge badge-neutral">${classes.length} aula(s)</span>
            </div>
            <div class="card-body">
                ${classes.length === 0 ? `
                    <div class="empty-muted p-lg">
                        Nenhuma aula cadastrada para ${escapeHTML(uiState.gradeDay)} neste filtro.
                        ${isAdmin ? ' Use "Nova Aula na Grade", "Importar CSV / Excel" ou crie um evento tipo "Aula (Semanal)" em Agendamentos.' : ''}
                    </div>
                ` : byShift.filter(sh => sh.items.length > 0).map(sh => `
                    <div class="mb-md">
                        <div class="shift-section-title"><i class="fa-regular fa-clock"></i> ${escapeHTML(sh.label)}</div>
                        <div class="classes-grid">
                            ${sh.items.map(c => `
                                <div class="class-card">
                                    <div class="class-card-top">
                                        <span class="badge badge-charcoal">${escapeHTML(c.room_code)}</span>
                                        <span class="badge badge-amber">${escapeHTML(c.start_time)} – ${escapeHTML(c.end_time)}</span>
                                    </div>
                                    <h4>${escapeHTML(c.subject)}</h4>
                                    <p class="text-sm"><i class="fa-solid fa-user-tie"></i> ${escapeHTML(c.professor || 'Docente a definir')}</p>
                                    <p class="text-xs text-muted">${escapeHTML(c.department || '')} ${c.course ? '• ' + escapeHTML(c.course) : ''}</p>
                                    ${isAdmin ? `
                                    <div class="class-card-actions">
                                        <button class="btn btn-xs btn-secondary" data-liberar-class="${escapeHTML(c.id)}" title="Liberar sala em uma data específica (feriado/cancelamento)">
                                            <i class="fa-solid fa-calendar-minus"></i> Liberar Data
                                        </button>
                                        <button class="btn-icon" data-edit-class="${escapeHTML(c.id)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
                                        <button class="btn-icon text-danger" data-del-class="${escapeHTML(c.id)}" title="Excluir"><i class="fa-solid fa-trash"></i></button>
                                    </div>
                                    ` : ''}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    target.querySelectorAll('[data-grade-day]').forEach(b => {
        b.addEventListener('click', () => {
            uiState.gradeDay = b.dataset.gradeDay;
            renderGradeTab(target, onRefresh);
        });
    });
    target.querySelectorAll('[data-grade-dept]').forEach(b => {
        b.addEventListener('click', () => {
            uiState.gradeDept = b.dataset.gradeDept;
            renderGradeTab(target, onRefresh);
        });
    });

    target.querySelector('#btn-add-class')?.addEventListener('click', () => {
        openClassModal({ day_of_week: uiState.gradeDay }, onRefresh);
    });
    target.querySelectorAll('[data-edit-class]').forEach(b => {
        b.addEventListener('click', () => {
            const cls = (s.classes || []).find(x => x.id === b.dataset.editClass);
            if (cls) openClassModal(cls, onRefresh);
        });
    });
    target.querySelectorAll('[data-del-class]').forEach(b => {
        b.addEventListener('click', async () => {
            if (!confirm('Remover esta aula da grade semanal?')) return;
            await store.softDeleteRecord('v2_classes', 'classes', b.dataset.delClass, { active: false });
            showToast('Aula removida da grade.', 'info');
            onRefresh();
        });
    });
    target.querySelectorAll('[data-liberar-class]').forEach(b => {
        b.addEventListener('click', () => {
            const cls = (s.classes || []).find(x => x.id === b.dataset.liberarClass);
            if (cls) openClassExceptionModal(cls, onRefresh);
        });
    });
}

function renderReservasTab(target, onRefresh) {
    const s = store.state;
    const isAdmin = s.isAdmin;
    const list = (s.bookings || [])
        .filter(b => b.status !== 'cancelado')
        .sort((a, b) => (a.booking_date + a.start_time).localeCompare(b.booking_date + b.start_time));

    target.innerHTML = `
        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-calendar-check"></i> Eventos & Reservas Agendadas</h3>
                <span class="text-xs text-muted">Google Agenda única: ${escapeHTML(UNIFIED_GOOGLE_CALENDAR.email)}</span>
            </div>
            <div class="card-body">
                ${list.length === 0 ? '<p class="empty-muted">Nenhum evento ou reserva cadastrado.</p>' : `
                <div class="table-wrap"><table class="data-table">
                    <thead>
                        <tr>
                            <th>Data</th><th>Horário</th><th>Sala</th><th>Evento / Finalidade</th><th>Responsável</th><th>Tipo</th><th>Status</th>
                            ${isAdmin ? '<th>Ações</th>' : ''}
                        </tr>
                    </thead>
                    <tbody>
                        ${list.map(b => {
                            const catLabel = b.event_category === 'reuniao_orgao' ? 'Reunião' : (b.event_category === 'evento_institucional' ? 'Evento Inst.' : 'Evento / Reserva');
                            return `
                            <tr>
                                <td class="nowrap"><strong>${formatDateBR(b.booking_date)}</strong></td>
                                <td class="nowrap">${escapeHTML(b.start_time)} – ${escapeHTML(b.end_time)}</td>
                                <td><span class="badge badge-charcoal">${escapeHTML(b.room_code)}</span></td>
                                <td><strong>${escapeHTML(b.title)}</strong>${b.recurrence_group_id ? ' <span class="badge badge-orange" title="Série recorrente">Recorrente</span>' : ''}</td>
                                <td>${escapeHTML(b.requester_name)}</td>
                                <td><span class="text-xs">${escapeHTML(catLabel)}</span></td>
                                <td><span class="badge ${b.status === 'confirmado' ? 'badge-success' : (b.status === 'pendente' ? 'badge-amber' : 'badge-danger')}">${escapeHTML(b.status)}</span></td>
                                ${isAdmin ? `
                                <td class="nowrap">
                                    ${b.status === 'pendente' ? `
                                        <button class="btn-icon text-success" data-approve-bk="${escapeHTML(b.id)}" title="Aprovar"><i class="fa-solid fa-circle-check"></i></button>
                                        <button class="btn-icon text-danger" data-reject-bk="${escapeHTML(b.id)}" title="Rejeitar"><i class="fa-solid fa-circle-xmark"></i></button>
                                    ` : ''}
                                    <button class="btn-icon text-danger" data-cancel-bk="${escapeHTML(b.id)}" title="Cancelar este evento"><i class="fa-solid fa-ban"></i></button>
                                    ${b.recurrence_group_id ? `<button class="btn btn-xs btn-ghost text-danger" data-cancel-series="${escapeHTML(b.recurrence_group_id)}" title="Cancelar toda a série recorrente">Cancelar Série</button>` : ''}
                                </td>` : ''}
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table></div>`}
            </div>
        </div>
    `;

    target.querySelectorAll('[data-approve-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const b = (s.bookings || []).find(x => x.id === btn.dataset.approveBk);
            if (!b) return;
            await store.upsertRecord('v2_bookings', 'bookings', {
                ...b,
                status: 'confirmado',
                approved_by: s.sessionUser?.nome || 'Secretaria',
                updated_at: new Date().toISOString()
            });
            await triggerGoogleCalendarSync({ action: 'upsert', id: b.id, type: 'booking' }, s.settings);
            showToast('Evento confirmado!', 'success');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-reject-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const b = (s.bookings || []).find(x => x.id === btn.dataset.rejectBk);
            if (!b || !confirm('Rejeitar esta solicitação?')) return;
            await store.upsertRecord('v2_bookings', 'bookings', {
                ...b,
                status: 'rejeitado',
                updated_at: new Date().toISOString()
            });
            await triggerGoogleCalendarSync({ action: 'delete', id: b.id, type: 'booking' }, s.settings);
            showToast('Solicitação rejeitada.', 'info');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-cancel-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Cancelar este evento na agenda?')) return;
            await store.softDeleteRecord('v2_bookings', 'bookings', btn.dataset.cancelBk, {
                status: 'cancelado',
                updated_at: new Date().toISOString()
            });
            await triggerGoogleCalendarSync({ action: 'delete', id: btn.dataset.cancelBk, type: 'booking' }, s.settings);
            showToast('Evento cancelado.', 'info');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-cancel-series]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const gid = btn.dataset.cancelSeries;
            const series = (s.bookings || []).filter(b => b.recurrence_group_id === gid && b.status !== 'cancelado');
            if (!series.length || !confirm(`Cancelar todos os ${series.length} eventos desta série recorrente?`)) return;
            for (const item of series) {
                await store.softDeleteRecord('v2_bookings', 'bookings', item.id, {
                    status: 'cancelado',
                    updated_at: new Date().toISOString()
                });
            }
            await triggerGoogleCalendarSync({ action: 'reconcile' }, s.settings);
            showToast(`Série cancelada (${series.length} eventos).`, 'info');
            onRefresh();
        });
    });
}

// ----------------------------------------------------------------------------
// MODAL UNIFICADO DE EVENTOS (AULA 15 SEMANAS / EVENTO / REUNIÃO + RECORRÊNCIA)
// ----------------------------------------------------------------------------

export function openBookingModal(prefill = {}, onSaved = () => {}) {
    const user = store.state.sessionUser;
    if (!user) {
        showToast('Faça login para solicitar um agendamento de sala.', 'warning');
        return;
    }

    const s = store.state;
    const isAdmin = s.isAdmin;
    const reservableRooms = (s.rooms || []).filter(r => r.active !== false && r.reservavel !== false);
    const defaultDate = prefill.booking_date || getLocalISODate();
    const initialCat = prefill.event_category || 'reserva_pontual';
    const initialRecMode = initialCat === 'aula' ? 'weekly_15' : 'none';
    const weekDayOptions = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const defaultDow = getDayOfWeekPT(defaultDate);

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="modal-booking">
            <div class="modal-card modal-lg">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-calendar-plus"></i> ${isAdmin ? 'Novo Evento / Aula / Reserva' : 'Solicitar Agendamento de Sala'}</h3>
                    <button class="btn-icon" id="close-booking-modal"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="form-v2-booking" class="modal-body form-stack">
                    <div class="form-row">
                        <div class="form-group">
                            <label>Tipo de Evento *</label>
                            <select id="bk-category" class="input" required>
                                <option value="reserva_pontual" ${initialCat === 'reserva_pontual' ? 'selected' : ''}>Evento / Reserva</option>
                                ${isAdmin ? `<option value="aula" ${initialCat === 'aula' ? 'selected' : ''}>Aula (Semanal — 15 semanas / Grade)</option>` : ''}
                                <option value="reuniao_orgao" ${initialCat === 'reuniao_orgao' ? 'selected' : ''}>Reunião (Colegiado, NDE, Depto, Conselho)</option>
                                <option value="evento_institucional" ${initialCat === 'evento_institucional' ? 'selected' : ''}>Evento Institucional</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Sala / Espaço *</label>
                            <select id="bk-room" class="input" required>
                                <option value="">Selecione...</option>
                                ${reservableRooms.map(r => `<option value="${escapeHTML(r.code)}" ${prefill.room_code === r.code ? 'selected' : ''}>${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.category)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="form-group">
                        <label>Atalhos de Turno / Duração (2h ou 4h)</label>
                        <div class="flex-row flex-wrap gap-xs">
                            ${SHIFT_SHORTCUTS.map(sh => `
                                <button type="button" class="chip-filter" data-shift-start="${sh.start}" data-shift-end="${sh.end}">${escapeHTML(sh.label)}</button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Data de Início *</label>
                            <input type="date" id="bk-date" class="input" value="${defaultDate}" ${isAdmin ? '' : `min="${getLocalISODate()}"`} required>
                        </div>
                        <div class="form-group">
                            <label>Início *</label>
                            <input type="time" id="bk-start" class="input" value="${prefill.start_time || '14:00'}" required>
                        </div>
                        <div class="form-group">
                            <label>Término *</label>
                            <input type="time" id="bk-end" class="input" value="${prefill.end_time || '18:00'}" required>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Título / Disciplina / Finalidade *</label>
                            <input type="text" id="bk-title" class="input" value="${escapeHTML(prefill.title || '')}" placeholder="Ex: Desenho de Observação I, Banca de TCC, Reunião..." required>
                        </div>
                        <div class="form-group">
                            <label>Responsável / Docente / Solicitante *</label>
                            <input type="text" id="bk-resp" class="input" value="${escapeHTML(prefill.requester_name || user.nome || user.name || '')}" required>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Repetição (estilo Google Agenda)</label>
                            <select id="bk-rec-mode" class="input">
                                <option value="none" ${initialRecMode === 'none' ? 'selected' : ''}>Não se repete (Eventual / Pontual)</option>
                                <option value="weekly_15" ${initialRecMode === 'weekly_15' ? 'selected' : ''}>Semanalmente — 15 semanas (Semestre / Aula)</option>
                                <option value="weekly_custom">Semanalmente — personalizar nº de semanas ou data final</option>
                                <option value="biweekly">Quinzenalmente</option>
                                <option value="daily">Diariamente</option>
                                <option value="custom_days">Personalizado (escolher dias da semana + semanas)</option>
                            </select>
                        </div>
                        <div class="form-group" id="bk-organ-wrap">
                            <label>Órgão / Departamento (Opcional)</label>
                            <select id="bk-organ" class="input">
                                <option value="">Nenhum / Geral</option>
                                ${(s.organs || []).filter(o => o && o.active !== false).map(o => `<option value="${escapeHTML(o.id)}" ${prefill.organ_id === o.id ? 'selected' : ''}>${escapeHTML(o.name)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div id="bk-rec-options" class="rec-options-box hidden">
                        <div class="form-row">
                            <div class="form-group">
                                <label id="bk-rec-count-label">Nº de semanas / ocorrências</label>
                                <input type="number" id="bk-rec-weeks" class="input" min="1" max="52" value="15">
                            </div>
                            <div class="form-group">
                                <label>Ou repetir até a data final (opcional)</label>
                                <input type="date" id="bk-rec-end" class="input" value="">
                            </div>
                        </div>
                        <div id="bk-rec-days-wrap" class="form-group hidden mt-xs">
                            <label>Dias da semana</label>
                            <div class="flex-row flex-wrap gap-xs">
                                ${weekDayOptions.map(d => `
                                    <label class="organ-chip ${d === defaultDow ? 'selected' : ''}">
                                        <input type="checkbox" class="bk-dow-cb" value="${d}" ${d === defaultDow ? 'checked' : ''}>
                                        <span>${d}</span>
                                    </label>
                                `).join('')}
                            </div>
                        </div>
                        <div id="bk-rec-summary" class="text-xs text-muted mt-xs"></div>
                    </div>

                    <div class="form-group">
                        <label>Observações</label>
                        <textarea id="bk-desc" class="input" rows="2" placeholder="Equipamentos necessários, nº de participantes, observações...">${escapeHTML(prefill.description || '')}</textarea>
                    </div>

                    <div id="bk-conflict-box" class="hidden"></div>

                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="cancel-booking-modal">Cancelar</button>
                        <button type="submit" class="btn btn-primary">${isAdmin ? 'Salvar na Agenda' : 'Enviar Solicitação'}</button>
                    </div>
                </form>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#close-booking-modal').addEventListener('click', close);
    modalRoot.querySelector('#cancel-booking-modal').addEventListener('click', close);

    const catSel = modalRoot.querySelector('#bk-category');
    const recSel = modalRoot.querySelector('#bk-rec-mode');
    const recBox = modalRoot.querySelector('#bk-rec-options');
    const recWeeksInput = modalRoot.querySelector('#bk-rec-weeks');
    const recEndInput = modalRoot.querySelector('#bk-rec-end');
    const recDaysWrap = modalRoot.querySelector('#bk-rec-days-wrap');
    const recSummary = modalRoot.querySelector('#bk-rec-summary');
    const recCountLabel = modalRoot.querySelector('#bk-rec-count-label');

    let manualDowTouched = false;
    const getRecurrenceDatesFromForm = () => {
        const baseDate = modalRoot.querySelector('#bk-date').value;
        const mode = recSel.value;
        const weeksCount = parseInt(recWeeksInput.value, 10) || 15;
        const endDate = recEndInput.value;
        const showDowPicker = mode === 'custom_days' || (catSel.value === 'aula' && (mode === 'weekly_15' || mode === 'weekly_custom'));
        const weekdays = showDowPicker
            ? Array.from(modalRoot.querySelectorAll('.bk-dow-cb:checked')).map(cb => cb.value)
            : [];
        return generateRecurrenceDates({ startDate: baseDate, mode, weeksCount, endDate, weekdays });
    };

    const syncRecurrenceUI = () => {
        const mode = recSel.value;
        const isAula = catSel.value === 'aula';
        const showDowPicker = mode === 'custom_days' || (isAula && (mode === 'weekly_15' || mode === 'weekly_custom'));
        if (mode === 'none') {
            recBox.classList.add('hidden');
            return;
        }
        recBox.classList.remove('hidden');
        recCountLabel.textContent = mode === 'daily' ? 'Nº de dias' : 'Nº de semanas / repetições';
        recDaysWrap.classList.toggle('hidden', !showDowPicker);

        const dates = getRecurrenceDatesFromForm();
        if (dates.length > 0) {
            const integratesGrade = isAula && (mode === 'weekly_15' || mode === 'weekly_custom' || mode === 'custom_days');
            recSummary.innerHTML = `<strong>${dates.length} ocorrência(s)</strong>: de ${formatDateBR(dates[0])} até ${formatDateBR(dates[dates.length - 1])}${integratesGrade ? ' • Integrado automaticamente à Grade Horária / Aulas do Dia.' : ''}`;
        }
    };

    modalRoot.querySelector('#bk-date')?.addEventListener('change', (e) => {
        if (!manualDowTouched) {
            const dow = getDayOfWeekPT(e.target.value);
            modalRoot.querySelectorAll('.bk-dow-cb').forEach(cb => {
                cb.checked = cb.value === dow;
                cb.closest('.organ-chip')?.classList.toggle('selected', cb.checked);
            });
        }
        checkLiveConflicts();
    });

    catSel.addEventListener('change', () => {
        if (catSel.value === 'aula') {
            recSel.value = 'weekly_15';
            recWeeksInput.value = '15';
        } else if (recSel.value === 'weekly_15') {
            recSel.value = 'none';
        }
        syncRecurrenceUI();
        checkLiveConflicts();
    });

    recSel.addEventListener('change', () => {
        if (recSel.value === 'weekly_15') recWeeksInput.value = '15';
        else if (recSel.value === 'weekly_custom' && recWeeksInput.value === '15') recWeeksInput.value = '4';
        else if (recSel.value === 'biweekly') recWeeksInput.value = '4';
        else if (recSel.value === 'daily') recWeeksInput.value = '5';
        syncRecurrenceUI();
        checkLiveConflicts();
    });

    modalRoot.querySelectorAll('.bk-dow-cb').forEach(cb => {
        cb.addEventListener('change', () => {
            manualDowTouched = true;
            cb.closest('.organ-chip')?.classList.toggle('selected', cb.checked);
            syncRecurrenceUI();
            checkLiveConflicts();
        });
    });

    modalRoot.querySelectorAll('[data-shift-start]').forEach(btn => {
        btn.addEventListener('click', () => {
            modalRoot.querySelector('#bk-start').value = btn.dataset.shiftStart;
            modalRoot.querySelector('#bk-end').value = btn.dataset.shiftEnd;
            checkLiveConflicts();
        });
    });

    const checkLiveConflicts = () => {
        syncRecurrenceUI();
        const roomCode = modalRoot.querySelector('#bk-room').value;
        const date = modalRoot.querySelector('#bk-date').value;
        const startTime = modalRoot.querySelector('#bk-start').value;
        const endTime = modalRoot.querySelector('#bk-end').value;
        const box = modalRoot.querySelector('#bk-conflict-box');

        if (!roomCode || !date || !startTime || !endTime) {
            box.className = 'hidden';
            return { hasConflict: false };
        }

        const seriesDates = getRecurrenceDatesFromForm();
        const allItems = [];
        seriesDates.forEach(d => {
            const res = checkBookingConflicts({ date: d, startTime, endTime, roomCode }, store.state);
            res.conflicts.forEach(c => allItems.push(`${formatDateBR(d)}: ${c.label} (${c.start}-${c.end})`));
        });

        if (allItems.length > 0) {
            box.className = 'banner-alert banner-warning';
            const previewList = allItems.slice(0, 5).map(x => escapeHTML(x)).join('; ');
            const extra = allItems.length > 5 ? ` (+${allItems.length - 5} outro(s))` : '';
            box.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><div><strong>Conflito detectado:</strong> ${previewList}${extra}</div>`;
        } else {
            box.className = 'banner-alert banner-success';
            box.innerHTML = `<i class="fa-solid fa-circle-check"></i><div>Horário livre em <strong>${escapeHTML(roomCode)}</strong>${seriesDates.length > 1 ? ` em todas as ${seriesDates.length} datas` : ' na data selecionada'}.</div>`;
        }
        return { hasConflict: allItems.length > 0 };
    };

    ['#bk-room', '#bk-start', '#bk-end', '#bk-rec-weeks', '#bk-rec-end'].forEach(sel => {
        modalRoot.querySelector(sel)?.addEventListener('change', checkLiveConflicts);
    });
    syncRecurrenceUI();
    checkLiveConflicts();

    modalRoot.querySelector('#form-v2-booking').addEventListener('submit', async (e) => {
        e.preventDefault();
        const room_code = modalRoot.querySelector('#bk-room').value;
        const event_category = catSel.value;
        const baseDate = modalRoot.querySelector('#bk-date').value;
        const start_time = modalRoot.querySelector('#bk-start').value;
        const end_time = modalRoot.querySelector('#bk-end').value;
        const title = modalRoot.querySelector('#bk-title').value.trim();
        const organ_id = modalRoot.querySelector('#bk-organ').value;
        const requester_name = modalRoot.querySelector('#bk-resp').value.trim();
        const description = modalRoot.querySelector('#bk-desc').value.trim();

        if (toMinutes(end_time) <= toMinutes(start_time)) {
            showToast('O horário de término deve ser maior que o de início.', 'error');
            return;
        }

        const datesToCreate = getRecurrenceDatesFromForm();
        const allConflicts = [];
        datesToCreate.forEach(d => {
            const c = checkBookingConflicts({ date: d, startTime: start_time, endTime: end_time, roomCode: room_code }, store.state);
            if (c.hasConflict) {
                allConflicts.push(`${formatDateBR(d)}: ${c.conflicts.map(x => x.label).join(', ')}`);
            }
        });

        if (allConflicts.length > 0) {
            if (!isAdmin) {
                showToast(`Conflito de horário detectado em ${allConflicts[0]}. Escolha outro horário/sala.`, 'error', 5000);
                return;
            }
            if (!confirm(`Existem conflitos nas datas:\n${allConflicts.slice(0, 8).join('\n')}\n\nDeseja registrar mesmo assim?`)) {
                return;
            }
        }

        // CASO AULA (SEMANAL): integra diretamente na Grade Horária (v2_classes) e Aulas do Dia!
        const recMode = recSel.value;
        const isWeeklyClass = event_category === 'aula' && isAdmin && ['weekly_15', 'weekly_custom', 'custom_days'].includes(recMode);
        if (isWeeklyClass) {
            const activeSem = store.getActiveSemester();
            const selectedDows = Array.from(modalRoot.querySelectorAll('.bk-dow-cb:checked')).map(cb => cb.value);
            const targetDays = selectedDows.length > 0 ? selectedDows : [getDayOfWeekPT(baseDate) || 'Segunda'];
            const startHour = parseInt(start_time.split(':')[0], 10);
            const period = startHour < 12 ? 'Manhã' : (startHour < 18 ? 'Tarde' : 'Noite');
            const selectedOrgan = (store.state.organs || []).find(o => o.id === organ_id);

            for (const dow of targetDays) {
                if (dow === 'Domingo') continue;
                const clsRecord = {
                    id: generateId('cls'),
                    semester_id: activeSem?.id || 'sem-2026-2',
                    day_of_week: dow,
                    period,
                    start_time,
                    end_time,
                    room_code,
                    subject: title,
                    professor: requester_name,
                    department: selectedOrgan?.department || 'Departamento de Artes e Design',
                    course: selectedOrgan?.course || '',
                    active: true,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                };
                const saveRes = await store.upsertRecord('v2_classes', 'classes', clsRecord);
                if (!saveRes.success) {
                    showToast(`Erro ao salvar aula (${dow}): ${saveRes.error?.message || 'falha no servidor'}`, 'error');
                    return;
                }
            }
            await triggerGoogleCalendarSync({ action: 'sync_classes' }, store.state.settings);
            await store.logAudit('CLASS_CREATE', `Aula semanal (${targetDays.join(', ')}) em ${room_code}: ${title}`, 'v2_classes');
            showToast(`Aula "${title}" adicionada à grade e aos Horários!`, 'success');
            close();
            onSaved();
            return;
        }

        // CASO EVENTO / RESERVA / REUNIÃO (ou aula pontual): salva em v2_bookings agrupados por recurrence_group_id
        const groupId = datesToCreate.length > 1 ? generateId('grp') : '';
        const status = isAdmin ? 'confirmado' : 'pendente';

        let savedCount = 0;
        let lastSavedId = '';
        for (const d of datesToCreate) {
            const record = {
                id: generateId('bk'),
                room_code,
                booking_date: d,
                start_time,
                end_time,
                title,
                description,
                requester_name,
                requester_email: user.email || '',
                requester_user_id: user.id || '',
                organ_id,
                event_category,
                status,
                recurrence_group_id: groupId,
                google_calendar_key: UNIFIED_GOOGLE_CALENDAR.key,
                approved_by: isAdmin ? (user.nome || 'Secretaria') : '',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            const saveRes = await store.upsertRecord('v2_bookings', 'bookings', record);
            if (!saveRes.success) {
                showToast(`Erro ao salvar evento (${formatDateBR(d)}): ${saveRes.error?.message || 'falha no servidor'}`, 'error');
                return;
            }
            savedCount++;
            lastSavedId = record.id;
        }
        if (status === 'confirmado') {
            if (savedCount === 1 && lastSavedId) {
                await triggerGoogleCalendarSync({ action: 'upsert', id: lastSavedId, type: 'booking' }, store.state.settings);
            } else if (savedCount > 1) {
                await triggerGoogleCalendarSync({ action: 'reconcile' }, store.state.settings);
            }
        }

        await store.logAudit('BOOKING_CREATE', `${savedCount} evento(s) em ${room_code} (${title}) [${status}]`, 'v2_bookings');
        showToast(isAdmin ? `${savedCount} evento(s) confirmado(s) na agenda!` : 'Solicitação enviada para aprovação da Secretaria!', 'success');
        close();
        onSaved();
    });
}

export function openClassModal(prefill = {}, onSaved = () => {}) {
    const s = store.state;
    const reservableRooms = (s.rooms || []).filter(r => r.active !== false && r.reservavel !== false);
    const activeSem = store.getActiveSemester();
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-chalkboard-user"></i> ${prefill.id ? 'Editar Aula na Grade' : 'Adicionar Aula na Grade Semestral'}</h3>
                    <button class="btn-icon" id="cls-close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="form-v2-class" class="modal-body form-stack">
                    <div class="form-row">
                        <div class="form-group">
                            <label>Dia da Semana *</label>
                            <select id="cls-day" class="input" required>
                                ${['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map(d => `<option value="${d}" ${prefill.day_of_week === d ? 'selected' : ''}>${d}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Turno *</label>
                            <select id="cls-period" class="input" required>
                                ${Object.keys(PERIOD_TIMES).map(p => `<option value="${p}" ${prefill.period === p ? 'selected' : ''}>${p} (${PERIOD_TIMES[p].start}–${PERIOD_TIMES[p].end})</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label>Início *</label>
                            <input type="time" id="cls-start" class="input" value="${prefill.start_time || '08:00'}" required>
                        </div>
                        <div class="form-group">
                            <label>Término *</label>
                            <input type="time" id="cls-end" class="input" value="${prefill.end_time || '12:00'}" required>
                        </div>
                        <div class="form-group">
                            <label>Sala *</label>
                            <select id="cls-room" class="input" required>
                                ${reservableRooms.map(r => `<option value="${escapeHTML(r.code)}" ${prefill.room_code === r.code ? 'selected' : ''}>${escapeHTML(r.code)} (${escapeHTML(r.old_name || '')})</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="form-group">
                        <label>Disciplina / Atividade *</label>
                        <input type="text" id="cls-subject" class="input" value="${escapeHTML(prefill.subject || '')}" required>
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label>Docente</label>
                            <input type="text" id="cls-prof" class="input" value="${escapeHTML(prefill.professor || '')}">
                        </div>
                        <div class="form-group">
                            <label>Departamento *</label>
                            <select id="cls-dept" class="input" required>
                                ${IAD_DEPARTMENTS.filter(d => d.startsWith('Departamento')).map(d => `<option value="${escapeHTML(d)}" ${prefill.department === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="cls-cancel">Cancelar</button>
                        <button type="submit" class="btn btn-primary">Salvar Aula</button>
                    </div>
                </form>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#cls-close').addEventListener('click', close);
    modalRoot.querySelector('#cls-cancel').addEventListener('click', close);

    modalRoot.querySelector('#cls-period').addEventListener('change', (e) => {
        const pt = PERIOD_TIMES[e.target.value];
        if (pt) {
            modalRoot.querySelector('#cls-start').value = pt.start;
            modalRoot.querySelector('#cls-end').value = pt.end;
        }
    });

    modalRoot.querySelector('#form-v2-class').addEventListener('submit', async (e) => {
        e.preventDefault();
        const record = {
            id: prefill.id || generateId('cls'),
            semester_id: prefill.semester_id || activeSem?.id || 'sem-2026-2',
            day_of_week: modalRoot.querySelector('#cls-day').value,
            period: modalRoot.querySelector('#cls-period').value,
            start_time: modalRoot.querySelector('#cls-start').value,
            end_time: modalRoot.querySelector('#cls-end').value,
            room_code: modalRoot.querySelector('#cls-room').value,
            subject: modalRoot.querySelector('#cls-subject').value.trim(),
            professor: modalRoot.querySelector('#cls-prof').value.trim(),
            department: modalRoot.querySelector('#cls-dept').value,
            active: true,
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_classes', 'classes', record);
        showToast('Aula salva na grade semanal.', 'success');
        close();
        onSaved();
    });
}

function openClassExceptionModal(cls, onSaved = () => {}) {
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-calendar-minus"></i> Liberar Sala Pontualmente</h3>
                    <button class="btn-icon" id="exc-close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="form-v2-exc" class="modal-body form-stack">
                    <div class="info-note">
                        Libera a sala <strong>${escapeHTML(cls.room_code)}</strong> (${escapeHTML(cls.start_time)}–${escapeHTML(cls.end_time)}) em uma data específica, sem apagar a aula <strong>${escapeHTML(cls.subject)}</strong> da grade semanal.
                    </div>
                    <div class="form-group">
                        <label>Data da Liberação *</label>
                        <input type="date" id="exc-date" class="input" value="${uiState.selectedDate}" required>
                    </div>
                    <div class="form-group">
                        <label>Motivo</label>
                        <input type="text" id="exc-reason" class="input" value="Aula cancelada / Recesso docente" required>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="exc-cancel">Cancelar</button>
                        <button type="submit" class="btn btn-primary">Confirmar Liberação</button>
                    </div>
                </form>
            </div>
        </div>
    `;
    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#exc-close').addEventListener('click', close);
    modalRoot.querySelector('#exc-cancel').addEventListener('click', close);
    modalRoot.querySelector('#form-v2-exc').addEventListener('submit', async (e) => {
        e.preventDefault();
        const exc = {
            id: generateId('exc'),
            class_id: cls.id,
            room_code: cls.room_code,
            exception_date: modalRoot.querySelector('#exc-date').value,
            reason: modalRoot.querySelector('#exc-reason').value.trim(),
            status: 'liberada',
            created_by: store.state.sessionUser?.nome || 'Secretaria',
            created_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_class_exceptions', 'classExceptions', exc);
        await store.logAudit('CLASS_EXCEPTION', `Sala ${cls.room_code} liberada em ${exc.exception_date}`, 'v2_class_exceptions', exc.id);
        showToast(`Sala ${cls.room_code} liberada para reservas em ${formatDateBR(exc.exception_date)}!`, 'success');
        close();
        onSaved();
    });
}

function openGradeImportModal(onSaved = () => {}) {
    const activeSem = store.getActiveSemester();
    const modalRoot = document.getElementById('modal-root');

    modalRoot.innerHTML = `
        <div class="modal-backdrop active">
            <div class="modal-card modal-lg">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-file-import"></i> Importar Grade Semestral (CSV ou Excel)</h3>
                    <button class="btn-icon" id="imp-close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body form-stack">
                    <div class="info-note">
                        Colunas aceitas: <code>dia</code> (Segunda..Sábado), <code>inicio</code> (08:00), <code>fim</code> (12:00), <code>sala</code> (A01), <code>disciplina</code>, <code>professor</code>, <code>departamento</code>, <code>periodo</code>.
                    </div>
                    <div class="form-group">
                        <label>Selecione arquivo .CSV ou .XLSX</label>
                        <input type="file" id="imp-file" class="input" accept=".csv,.xlsx,.xls">
                    </div>
                    <div id="imp-preview" class="text-sm text-muted">Nenhum arquivo carregado ainda.</div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="imp-cancel">Fechar</button>
                        <button type="button" class="btn btn-primary" id="imp-confirm" disabled>Importar Registros</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#imp-close').addEventListener('click', close);
    modalRoot.querySelector('#imp-cancel').addEventListener('click', close);

    let parsedRows = [];

    modalRoot.querySelector('#imp-file').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const previewEl = modalRoot.querySelector('#imp-preview');
        const btnConfirm = modalRoot.querySelector('#imp-confirm');

        try {
            if (file.name.toLowerCase().endsWith('.csv')) {
                const text = await file.text();
                parsedRows = parseCSVGrade(text);
            } else if (window.XLSX) {
                const buf = await file.arrayBuffer();
                const wb = window.XLSX.read(buf, { type: 'array' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const json = window.XLSX.utils.sheet_to_json(ws, { raw: false, defval: '' });
                parsedRows = normalizeImportedRows(json);
            } else {
                showToast('Para Excel (.xlsx), verifique conexão com a biblioteca XLSX ou envie um arquivo .CSV.', 'warning');
                return;
            }

            previewEl.innerHTML = `<strong>${parsedRows.length} aula(s)</strong> identificadas para o semestre <strong>${escapeHTML(activeSem?.title || '')}</strong>.`;
            btnConfirm.disabled = parsedRows.length === 0;
        } catch (err) {
            previewEl.textContent = `Erro ao ler arquivo: ${err.message}`;
        }
    });

    modalRoot.querySelector('#imp-confirm').addEventListener('click', async () => {
        for (const row of parsedRows) {
            await store.upsertRecord('v2_classes', 'classes', {
                id: generateId('cls'),
                semester_id: activeSem?.id || 'sem-2026-2',
                ...row,
                active: true,
                updated_at: new Date().toISOString()
            });
        }
        await store.logAudit('GRADE_IMPORT', `${parsedRows.length} aulas importadas para ${activeSem?.title || ''}`, 'v2_classes');
        showToast(`${parsedRows.length} aulas importadas com sucesso!`, 'success');
        close();
        onSaved();
    });
}

function splitCSVLine(line, sep) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                cur += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === sep && !inQuotes) {
            out.push(cur.trim());
            cur = '';
        } else {
            cur += ch;
        }
    }
    out.push(cur.trim());
    return out;
}

export function parseCSVGrade(csvText) {
    const lines = csvText.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) return [];
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = splitCSVLine(lines[0], sep).map(h => h.toLowerCase());
    const rows = lines.slice(1).map(line => {
        const vals = splitCSVLine(line, sep);
        const obj = {};
        headers.forEach((h, i) => { obj[h] = vals[i] || ''; });
        return obj;
    });
    return normalizeImportedRows(rows);
}

function normalizeHHMM(val, fallback = '08:00') {
    const m = String(val || '').trim().match(/^(\d{1,2})\s*[:h]\s*(\d{2})?$/i);
    if (!m) return fallback;
    const h = String(Math.min(23, Math.max(0, Number(m[1])))).padStart(2, '0');
    const min = String(Math.min(59, Math.max(0, Number(m[2] || 0)))).padStart(2, '0');
    return `${h}:${min}`;
}

function normalizeImportedRows(rows) {
    return rows.map(r => {
        const pick = (...keys) => {
            for (const k of keys) {
                const found = Object.keys(r).find(rk => rk.toLowerCase().includes(k));
                if (found && r[found]) return String(r[found]).trim();
            }
            return '';
        };
        const start_time = normalizeHHMM(pick('inicio', 'início', 'start'), '08:00');
        const end_time = normalizeHHMM(pick('fim', 'término', 'end'), '12:00');
        const hour = parseInt(start_time.split(':')[0], 10);
        const period = pick('periodo', 'período') || (hour < 12 ? 'Manhã' : (hour < 18 ? 'Tarde' : 'Noite'));
        return {
            day_of_week: pick('dia', 'day') || 'Segunda',
            period,
            start_time,
            end_time,
            room_code: pick('sala', 'room') || 'A01',
            subject: pick('disciplina', 'subject', 'materia') || 'Disciplina',
            professor: pick('prof', 'docente'),
            department: pick('dep', 'depart') || 'Departamento de Artes e Design',
            course: pick('curso', 'course')
        };
    }).filter(x => x.subject && x.room_code);
}
