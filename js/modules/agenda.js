/**
 * Módulo Agenda Multi-Salas — Timeline Visual, Busca de Vagos, Grade Semanal,
 * Exceções de Aula, Importador CSV/Excel, Exportador .ICS e Sync Google Agenda.
 */

import { store } from '../services/store.js';
import {
    GOOGLE_CALENDAR_THEMES,
    buildICSContent,
    checkBookingConflicts,
    computeFreeSlotsForDate,
    downloadICS,
    getEffectiveClassesForDate,
    resolveGoogleCalendarInfo,
    triggerGoogleCalendarSync
} from '../services/calendar-sync.js';
import { IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import { PERIOD_TIMES } from '../data/default-settings-seed.js';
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
    activeTab: 'timeline', // 'timeline' | 'vagos' | 'grade' | 'reservas'
    selectedDate: getLocalISODate(),
    timelineMode: 'day', // 'day' | 'week'
    blockFilter: '',
    specialOnly: false,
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
                <span class="eyebrow-tag"><i class="fa-solid fa-calendar-days"></i> Espaços do IAD • Semestre ${escapeHTML(activeSem?.title || 'Atual')}</span>
                <h1>Agenda Multi-Salas & Horários</h1>
                <p class="subtitle">Consulte disponibilidade em tempo real, aulas regulares, espaços especiais e solicite reservas.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="btn-export-ics" title="Exportar agenda e grade do semestre para .ics">
                    <i class="fa-solid fa-file-export"></i> Exportar .ICS
                </button>
                ${isAdmin ? `
                <button class="btn btn-secondary" id="btn-import-grade" title="Importar grade semanal via CSV ou Excel">
                    <i class="fa-solid fa-file-import"></i> Importar Grade
                </button>
                <button class="btn btn-secondary" id="btn-sync-gcal" title="Sincronizar com os 4 calendários Google Agenda">
                    <i class="fa-brands fa-google"></i> Sincronizar Google Agenda
                </button>
                ` : ''}
                ${isLogged ? `
                <button class="btn btn-primary" id="btn-new-booking">
                    <i class="fa-solid fa-calendar-plus"></i> Solicitar Reserva
                </button>
                ` : ''}
            </div>
        </div>

        <div class="calendar-legend-strip mb-md">
            <span class="legend-chip"><span class="dot dot-aulas"></span> ${GOOGLE_CALENDAR_THEMES.aulas.label}</span>
            <span class="legend-chip"><span class="dot dot-reservas"></span> ${GOOGLE_CALENDAR_THEMES.reservas.label}</span>
            <span class="legend-chip"><span class="dot dot-especiais"></span> ${GOOGLE_CALENDAR_THEMES.especiais.label}</span>
            <span class="legend-chip"><span class="dot dot-reunioes"></span> ${GOOGLE_CALENDAR_THEMES.reunioes.label}</span>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${uiState.activeTab === 'timeline' ? 'active' : ''}" data-agenda-tab="timeline">
                <i class="fa-solid fa-timeline"></i> Timeline Multi-Salas
            </button>
            <button class="tab-pill ${uiState.activeTab === 'vagos' ? 'active' : ''}" data-agenda-tab="vagos">
                <i class="fa-solid fa-magnifying-glass-location"></i> Buscar Salas Vagas
            </button>
            <button class="tab-pill ${uiState.activeTab === 'grade' ? 'active' : ''}" data-agenda-tab="grade">
                <i class="fa-solid fa-chalkboard-user"></i> Grade Semanal (${(s.classes || []).length})
            </button>
            <button class="tab-pill ${uiState.activeTab === 'reservas' ? 'active' : ''}" data-agenda-tab="reservas">
                <i class="fa-solid fa-list-check"></i> Reservas & Eventos (${(s.bookings || []).filter(b => b.status !== 'cancelado').length})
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
        openBookingModal({}, () => renderAgenda(container));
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

    container.querySelector('#btn-import-grade')?.addEventListener('click', () => {
        openGradeImportModal(() => renderAgenda(container));
    });

    container.querySelector('#btn-sync-gcal')?.addEventListener('click', async () => {
        const btn = container.querySelector('#btn-sync-gcal');
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sincronizando...';
        const res = await triggerGoogleCalendarSync({ action: 'reconcile' }, s.settings);
        if (res.skipped) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-brands fa-google"></i> Sincronizar Google Agenda';
            showToast('Configure a URL do Web App Google Agenda em Sistema → Configurações.', 'warning');
            return;
        }
        const resClasses = await triggerGoogleCalendarSync({ action: 'sync_classes' }, s.settings);
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-brands fa-google"></i> Sincronizar Google Agenda';
        if (res.ok || resClasses.ok) {
            showToast('Sincronização com os 4 calendários Google Agenda disparada!', 'success');
        } else {
            showToast(`Aviso na sincronização: ${res.error || 'verifique a URL do Apps Script'}`, 'error');
        }
    });

    const contentEl = container.querySelector('#agenda-tab-content');
    if (uiState.activeTab === 'timeline') {
        renderTimelineTab(contentEl, reservableRooms, blocks, () => renderAgenda(container));
    } else if (uiState.activeTab === 'vagos') {
        renderVagosTab(contentEl, reservableRooms, () => renderAgenda(container));
    } else if (uiState.activeTab === 'grade') {
        renderGradeTab(contentEl, () => renderAgenda(container));
    } else {
        renderReservasTab(contentEl, () => renderAgenda(container));
    }
}

function renderTimelineTab(target, reservableRooms, blocks, onRefresh) {
    const s = store.state;
    const isLogged = Boolean(s.sessionUser);
    const activeSem = store.getActiveSemester();
    const holidays = Array.isArray(activeSem?.holidays) ? activeSem.holidays : [];
    const isHoliday = holidays.includes(uiState.selectedDate);

    const filteredRooms = reservableRooms
        .filter(r => !uiState.blockFilter || r.block === uiState.blockFilter)
        .filter(r => !uiState.specialOnly || r.is_special_space);

    const HOURS = Array.from({ length: 16 }, (_, i) => i + 7); // 07h .. 22h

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
                <div class="filter-group">
                    <label class="checkbox-inline">
                        <input type="checkbox" id="tl-special" ${uiState.specialOnly ? 'checked' : ''}>
                        <span>Apenas Espaços Especiais</span>
                    </label>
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
                ${isLogged ? '<span class="text-xs text-muted">Clique em uma linha de sala para solicitar reserva</span>' : '<span class="text-xs text-muted">Faça login para solicitar reservas</span>'}
            </div>
            <div class="timeline-scroll">
                <div class="timeline-grid" style="min-width: 980px;">
                    <div class="timeline-header-row">
                        <div class="timeline-room-col">Espaço</div>
                        <div class="timeline-hours-track">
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
                            ...roomBookings.map(b => {
                                const cal = resolveGoogleCalendarInfo(b, s.rooms);
                                return {
                                    start: b.start_time,
                                    end: b.end_time,
                                    title: b.title,
                                    sub: b.requester_name,
                                    kind: b.status === 'pendente' ? 'pendente' : cal.key
                                };
                            })
                        ];

                        return `
                            <div class="timeline-row ${isLogged ? 'clickable-room' : ''}" data-tl-room="${escapeHTML(room.code)}">
                                <div class="timeline-room-col">
                                    <div class="room-code-line">
                                        <strong>${escapeHTML(room.code)}</strong>
                                        ${room.is_special_space ? '<span class="tag-special" title="Espaço Especial">★</span>' : ''}
                                    </div>
                                    <span class="room-sub">${escapeHTML(room.old_name || room.category)}</span>
                                </div>
                                <div class="timeline-hours-track">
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
    target.querySelector('#tl-special')?.addEventListener('change', (e) => {
        uiState.specialOnly = e.target.checked;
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
    const dayStart = 7 * 60;
    const totalSpan = 16 * 60; // 07:00 -> 23:00
    const sMin = Math.max(dayStart, toMinutes(ev.start));
    const eMin = Math.min(23 * 60, toMinutes(ev.end));
    if (Number.isNaN(sMin) || Number.isNaN(eMin) || eMin <= sMin) return '';

    const leftPct = ((sMin - dayStart) / totalSpan) * 100;
    const widthPct = Math.max(2.2, ((eMin - sMin) / totalSpan) * 100);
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
                        ${r.room.is_special_space ? '<span class="badge badge-terracotta">Espaço Especial</span>' : `<span class="text-xs text-muted">${escapeHTML(r.room.block)}</span>`}
                    </div>
                    <div class="vago-slots">
                        ${r.free.map(slot => `
                            <button class="slot-btn"
                                data-slot-room="${escapeHTML(r.room.code)}"
                                data-slot-start="${escapeHTML(slot.start)}"
                                data-slot-end="${escapeHTML(slot.end)}"
                                ${!isLogged ? 'disabled title="Faça login para reservar"' : ''}>
                                <span><i class="fa-regular fa-circle-check"></i> ${escapeHTML(slot.start)} – ${escapeHTML(slot.end)}</span>
                                ${isLogged ? '<span class="slot-cta">Reservar</span>' : ''}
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
            </div>
            <div class="card-body">
                ${classes.length === 0 ? `
                    <div class="empty-muted p-lg">
                        Nenhuma aula cadastrada para ${escapeHTML(uiState.gradeDay)} neste filtro.
                        ${isAdmin ? ' Use "Nova Aula na Grade" ou "Importar Grade" para alimentar o semestre.' : ''}
                    </div>
                ` : `
                    <div class="classes-grid">
                        ${classes.map(c => `
                            <div class="class-card">
                                <div class="class-card-top">
                                    <span class="badge badge-charcoal">${escapeHTML(c.room_code)}</span>
                                    <span class="badge badge-amber">${escapeHTML(c.start_time)} – ${escapeHTML(c.end_time)}</span>
                                    <span class="text-xs text-muted">${escapeHTML(c.period || '')}</span>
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
                `}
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
                <h3><i class="fa-solid fa-calendar-check"></i> Reservas Pontuais, Espaços Especiais e Eventos</h3>
            </div>
            <div class="card-body">
                ${list.length === 0 ? '<p class="empty-muted">Nenhuma reserva cadastrada.</p>' : `
                <div class="table-wrap"><table class="data-table">
                    <thead>
                        <tr>
                            <th>Data</th><th>Horário</th><th>Sala</th><th>Finalidade</th><th>Solicitante</th><th>Calendário Google</th><th>Status</th>
                            ${isAdmin ? '<th>Ações</th>' : ''}
                        </tr>
                    </thead>
                    <tbody>
                        ${list.map(b => {
                            const cal = resolveGoogleCalendarInfo(b, s.rooms);
                            return `
                            <tr>
                                <td class="nowrap"><strong>${formatDateBR(b.booking_date)}</strong></td>
                                <td class="nowrap">${escapeHTML(b.start_time)} – ${escapeHTML(b.end_time)}</td>
                                <td><span class="badge badge-charcoal">${escapeHTML(b.room_code)}</span></td>
                                <td><strong>${escapeHTML(b.title)}</strong>${b.recurrence_group_id ? ' <span class="badge badge-beige" title="Série recorrente">Série</span>' : ''}</td>
                                <td>${escapeHTML(b.requester_name)}</td>
                                <td><span class="text-xs">${escapeHTML(cal.label.replace('IAD — ', ''))}</span></td>
                                <td><span class="badge ${b.status === 'confirmado' ? 'badge-success' : (b.status === 'pendente' ? 'badge-amber' : 'badge-danger')}">${escapeHTML(b.status)}</span></td>
                                ${isAdmin ? `
                                <td class="nowrap">
                                    ${b.status === 'pendente' ? `
                                        <button class="btn-icon text-success" data-approve-bk="${escapeHTML(b.id)}" title="Aprovar"><i class="fa-solid fa-circle-check"></i></button>
                                        <button class="btn-icon text-danger" data-reject-bk="${escapeHTML(b.id)}" title="Rejeitar"><i class="fa-solid fa-circle-xmark"></i></button>
                                    ` : ''}
                                    <button class="btn-icon text-danger" data-cancel-bk="${escapeHTML(b.id)}" title="Cancelar"><i class="fa-solid fa-ban"></i></button>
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
            showToast('Reserva confirmada!', 'success');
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
            showToast('Reserva rejeitada.', 'info');
            onRefresh();
        });
    });

    target.querySelectorAll('[data-cancel-bk]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Cancelar esta reserva na agenda?')) return;
            await store.softDeleteRecord('v2_bookings', 'bookings', btn.dataset.cancelBk, {
                status: 'cancelado',
                updated_at: new Date().toISOString()
            });
            await triggerGoogleCalendarSync({ action: 'delete', id: btn.dataset.cancelBk, type: 'booking' }, s.settings);
            showToast('Reserva cancelada.', 'info');
            onRefresh();
        });
    });
}

// ----------------------------------------------------------------------------
// MODAIS DE RESERVA, AULA, EXCEÇÃO E IMPORTAÇÃO
// ----------------------------------------------------------------------------

export function openBookingModal(prefill = {}, onSaved = () => {}) {
    const user = store.state.sessionUser;
    if (!user) {
        showToast('Faça login para solicitar uma reserva de sala.', 'warning');
        return;
    }

    const s = store.state;
    const isAdmin = s.isAdmin;
    const reservableRooms = (s.rooms || []).filter(r => r.active !== false && r.reservavel !== false);
    const defaultDate = prefill.booking_date || getLocalISODate();

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="modal-booking">
            <div class="modal-card modal-lg">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-calendar-plus"></i> ${isAdmin ? 'Novo Agendamento / Reserva' : 'Solicitar Reserva de Sala'}</h3>
                    <button class="btn-icon" id="close-booking-modal"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="form-v2-booking" class="modal-body form-stack">
                    <div class="form-row">
                        <div class="form-group">
                            <label>Sala / Espaço *</label>
                            <select id="bk-room" class="input" required>
                                <option value="">Selecione...</option>
                                ${reservableRooms.map(r => `<option value="${escapeHTML(r.code)}" ${prefill.room_code === r.code ? 'selected' : ''}>${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.category)}${r.is_special_space ? ' ★' : ''}</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Categoria do Evento *</label>
                            <select id="bk-category" class="input" required>
                                <option value="reserva_pontual">Reserva Pontual (Aula extra, banca, estudo)</option>
                                <option value="espaco_especial">Espaço Especial (Auditório, Galeria, Estúdio, Cinema)</option>
                                <option value="reuniao_orgao">Reunião de Órgão (Colegiado, NDE, Depto, Conselho)</option>
                                <option value="evento_institucional">Evento Institucional do IAD</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Data *</label>
                            <input type="date" id="bk-date" class="input" value="${defaultDate}" ${isAdmin ? '' : `min="${getLocalISODate()}"`} required>
                        </div>
                        <div class="form-group">
                            <label>Início *</label>
                            <input type="time" id="bk-start" class="input" value="${prefill.start_time || '14:00'}" required>
                        </div>
                        <div class="form-group">
                            <label>Término *</label>
                            <input type="time" id="bk-end" class="input" value="${prefill.end_time || '16:00'}" required>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Título / Finalidade *</label>
                            <input type="text" id="bk-title" class="input" value="${escapeHTML(prefill.title || '')}" placeholder="Ex: Banca de TCC, Ensaio, Reunião de Colegiado..." required>
                        </div>
                        <div class="form-group">
                            <label>Órgão Vinculado (Opcional)</label>
                            <select id="bk-organ" class="input">
                                <option value="">Nenhum / Geral</option>
                                ${(s.organs || []).map(o => `<option value="${escapeHTML(o.id)}" ${prefill.organ_id === o.id ? 'selected' : ''}>${escapeHTML(o.name)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Responsável / Solicitante *</label>
                            <input type="text" id="bk-resp" class="input" value="${escapeHTML(prefill.requester_name || user.nome || user.name || '')}" required>
                        </div>
                        <div class="form-group">
                            <label>Repetir semanalmente (Série curta)</label>
                            <select id="bk-repeat" class="input">
                                <option value="1">Apenas esta data (Pontual)</option>
                                <option value="2">2 semanas</option>
                                <option value="3">3 semanas</option>
                                <option value="4">4 semanas</option>
                                <option value="6">6 semanas</option>
                                <option value="8">8 semanas</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-group">
                        <label>Observações</label>
                        <textarea id="bk-desc" class="input" rows="2" placeholder="Equipamentos necessários, nº de participantes, observações...">${escapeHTML(prefill.description || '')}</textarea>
                    </div>

                    <div id="bk-conflict-box" class="hidden"></div>

                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="cancel-booking-modal">Cancelar</button>
                        <button type="submit" class="btn btn-primary">${isAdmin ? 'Salvar Reserva Confirmada' : 'Enviar Solicitação'}</button>
                    </div>
                </form>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#close-booking-modal').addEventListener('click', close);
    modalRoot.querySelector('#cancel-booking-modal').addEventListener('click', close);

    const checkLiveConflicts = () => {
        const roomCode = modalRoot.querySelector('#bk-room').value;
        const date = modalRoot.querySelector('#bk-date').value;
        const startTime = modalRoot.querySelector('#bk-start').value;
        const endTime = modalRoot.querySelector('#bk-end').value;
        const repeatCount = parseInt(modalRoot.querySelector('#bk-repeat').value, 10) || 1;
        const box = modalRoot.querySelector('#bk-conflict-box');
        if (!roomCode || !date || !startTime || !endTime) {
            box.className = 'hidden';
            return { hasConflict: false };
        }
        const seriesDates = Array.from({ length: repeatCount }, (_, i) => addDaysISO(date, i * 7));
        const allItems = [];
        seriesDates.forEach(d => {
            const res = checkBookingConflicts({ date: d, startTime, endTime, roomCode }, store.state);
            res.conflicts.forEach(c => allItems.push(`${formatDateBR(d)}: ${c.label} (${c.start}-${c.end})`));
        });

        if (allItems.length > 0) {
            box.className = 'banner-alert banner-warning';
            box.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><div><strong>Conflito detectado:</strong> ${allItems.map(x => escapeHTML(x)).join('; ')}</div>`;
        } else {
            box.className = 'banner-alert banner-success';
            box.innerHTML = `<i class="fa-solid fa-circle-check"></i><div>Horário livre em <strong>${escapeHTML(roomCode)}</strong>${repeatCount > 1 ? ` nas ${repeatCount} datas` : ' na data selecionada'}.</div>`;
        }
        return { hasConflict: allItems.length > 0 };
    };

    ['#bk-room', '#bk-date', '#bk-start', '#bk-end', '#bk-repeat'].forEach(sel => {
        modalRoot.querySelector(sel).addEventListener('change', checkLiveConflicts);
    });
    checkLiveConflicts();

    modalRoot.querySelector('#form-v2-booking').addEventListener('submit', async (e) => {
        e.preventDefault();
        const room_code = modalRoot.querySelector('#bk-room').value;
        const event_category = modalRoot.querySelector('#bk-category').value;
        const baseDate = modalRoot.querySelector('#bk-date').value;
        const start_time = modalRoot.querySelector('#bk-start').value;
        const end_time = modalRoot.querySelector('#bk-end').value;
        const title = modalRoot.querySelector('#bk-title').value.trim();
        const organ_id = modalRoot.querySelector('#bk-organ').value;
        const requester_name = modalRoot.querySelector('#bk-resp').value.trim();
        const description = modalRoot.querySelector('#bk-desc').value.trim();
        const repeatCount = parseInt(modalRoot.querySelector('#bk-repeat').value, 10) || 1;

        if (toMinutes(end_time) <= toMinutes(start_time)) {
            showToast('O horário de término deve ser maior que o de início.', 'error');
            return;
        }

        const datesToCreate = Array.from({ length: repeatCount }, (_, i) => addDaysISO(baseDate, i * 7));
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
            if (!confirm(`Existem conflitos nas datas:\n${allConflicts.join('\n')}\n\nDeseja registrar mesmo assim?`)) {
                return;
            }
        }

        const groupId = repeatCount > 1 ? generateId('grp') : '';
        const status = isAdmin ? 'confirmado' : 'pendente';

        let savedCount = 0;
        for (const d of datesToCreate) {
            const cal = resolveGoogleCalendarInfo({ room_code, event_category }, store.state.rooms);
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
                google_calendar_key: cal.key,
                approved_by: isAdmin ? (user.nome || 'Secretaria') : '',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            const saveRes = await store.upsertRecord('v2_bookings', 'bookings', record);
            if (!saveRes.success) {
                showToast(`Erro ao salvar reserva (${formatDateBR(d)}): ${saveRes.error?.message || 'falha no servidor'}`, 'error');
                return;
            }
            savedCount++;
            if (status === 'confirmado') {
                await triggerGoogleCalendarSync({ action: 'upsert', id: record.id, type: 'booking' }, store.state.settings);
            }
        }

        await store.logAudit('BOOKING_CREATE', `${savedCount} reserva(s) em ${room_code} (${title}) [${status}]`, 'v2_bookings');
        showToast(isAdmin ? 'Agendamento confirmado na agenda!' : 'Solicitação enviada para aprovação da Secretaria!', 'success');
        close();
        onSaved();
    });
}

function openClassModal(prefill = {}, onSaved = () => {}) {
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
                            <label>Período *</label>
                            <select id="cls-period" class="input" required>
                                ${Object.keys(PERIOD_TIMES).map(p => `<option value="${p}" ${prefill.period === p ? 'selected' : ''}>${p}</option>`).join('')}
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

function normalizeImportedRows(rows) {
    return rows.map(r => {
        const pick = (...keys) => {
            for (const k of keys) {
                const found = Object.keys(r).find(rk => rk.toLowerCase().includes(k));
                if (found && r[found]) return String(r[found]).trim();
            }
            return '';
        };
        const start_time = pick('inicio', 'início', 'start') || '08:00';
        const end_time = pick('fim', 'término', 'end') || '12:00';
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
