/**
 * Calendário Acadêmico 2027 — UFJF (Resolução CONGRAD/UFJF nº 396/2026)
 * Visão sucinta e filtrável para consulta rápida na aba Secretaria.
 */

import { ACADEMIC_CALENDAR_2027, filterAcademicCalendarItems } from '../data/academic-calendar-2027.js';
import { escapeHTML } from '../utils/dom.js';

const CATEGORY_META = {
    marco: { label: 'Marco Letivo', badgeClass: 'badge-amber' },
    feriado: { label: 'Feriado / Recesso', badgeClass: 'badge-danger' },
    matricula: { label: 'Matrícula', badgeClass: 'badge-info' },
    admin: { label: 'Depto / Coord.', badgeClass: 'badge-orange' },
    discente: { label: 'Discente', badgeClass: 'badge-success' }
};

const FILTER_OPTIONS = [
    { id: 'all', label: 'Todos' },
    { id: 'sem1', label: '1º Semestre' },
    { id: 'sem2', label: '2º Semestre' },
    { id: 'feriados', label: 'Feriados e Recessos' },
    { id: 'admin', label: 'Prazos Depto/Coord.' },
    { id: 'matricula', label: 'Matrículas' }
];

export function renderAcademicCalendar2027(container) {
    let activeFilter = 'all';
    let searchQuery = '';

    const monthLetivosMap = {};
    ACADEMIC_CALENDAR_2027.items.forEach(item => {
        if (item.letivos && !monthLetivosMap[item.month]) {
            monthLetivosMap[item.month] = item.letivos;
        }
    });

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-calendar-days"></i> ${escapeHTML(ACADEMIC_CALENDAR_2027.resolution)} · ${escapeHTML(ACADEMIC_CALENDAR_2027.campus)}</span>
                <h1>Calendário Acadêmico 2027</h1>
                <p class="subtitle">Principais datas letivas, matrículas, feriados, recessos e prazos administrativos de 2027 em formato sucinto.</p>
            </div>
            <div class="header-actions">
                <a href="${escapeHTML(ACADEMIC_CALENDAR_2027.pdfUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">
                    <i class="fa-solid fa-file-pdf"></i> Resolução Oficial (PDF)
                </a>
            </div>
        </div>

        <div class="cal2027-summary-grid mb-md">
            ${ACADEMIC_CALENDAR_2027.semesters.map(sem => `
                <div class="cal2027-summary-card">
                    <span class="cal2027-sem-label">${escapeHTML(sem.label)}</span>
                    <strong class="cal2027-sem-period">${escapeHTML(sem.period)}</strong>
                    <span class="cal2027-sem-meta">${escapeHTML(sem.meta)}</span>
                </div>
            `).join('')}
        </div>

        <div class="card mb-md">
            <div class="card-body cal2027-toolbar">
                <div class="tabs-bar" role="group" aria-label="Filtrar eventos do calendário 2027">
                    ${FILTER_OPTIONS.map(f => `
                        <button type="button" class="tab-pill ${f.id === activeFilter ? 'active' : ''}" data-cal-filter="${f.id}">
                            ${escapeHTML(f.label)}
                        </button>
                    `).join('')}
                </div>
                <div class="cal2027-search-wrap">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="search" id="cal2027-search" class="input" placeholder="Buscar mês, data ou evento...">
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-body table-wrap">
                <table class="data-table cal2027-table">
                    <thead>
                        <tr>
                            <th>Mês</th>
                            <th>Evento / Atividade</th>
                            <th>Data(s)</th>
                        </tr>
                    </thead>
                    <tbody id="cal2027-tbody"></tbody>
                </table>
            </div>
        </div>
    `;

    const tbody = container.querySelector('#cal2027-tbody');
    const filterButtons = container.querySelectorAll('[data-cal-filter]');
    const searchInput = container.querySelector('#cal2027-search');

    const renderRows = () => {
        filterButtons.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.calFilter === activeFilter);
        });

        const filtered = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, {
            filter: activeFilter,
            search: searchQuery
        });

        if (filtered.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="3" class="cal2027-empty">Nenhum evento encontrado para o filtro ou termo buscado.</td>
                </tr>
            `;
            return;
        }

        let lastMonth = '';
        tbody.innerHTML = filtered.map(item => {
            const isNewMonth = item.month !== lastMonth;
            lastMonth = item.month;

            const letivosMarkup = isNewMonth && monthLetivosMap[item.month]
                ? `<span class="cal2027-month-days">${escapeHTML(monthLetivosMap[item.month])}</span>`
                : '';

            const monthMarkup = isNewMonth
                ? `<div class="cal2027-month-cell"><strong>${escapeHTML(item.month)}</strong>${letivosMarkup}</div>`
                : '';

            const meta = CATEGORY_META[item.category] || { label: '', badgeClass: 'badge-neutral' };
            const badgeMarkup = meta.label
                ? `<span class="badge ${meta.badgeClass}">${escapeHTML(meta.label)}</span>`
                : '';

            let rowClass = '';
            if (item.category === 'marco') rowClass = 'cal2027-row-marco';
            else if (item.category === 'feriado') rowClass = 'cal2027-row-feriado';

            const dateMarkup = item.category === 'marco'
                ? `<strong>${escapeHTML(item.date)}</strong>`
                : escapeHTML(item.date);

            return `
                <tr class="${rowClass}">
                    <td>${monthMarkup}</td>
                    <td>
                        <div class="cal2027-event-cell">
                            ${badgeMarkup}
                            <span>${escapeHTML(item.event)}</span>
                        </div>
                    </td>
                    <td class="cal2027-date-cell">${dateMarkup}</td>
                </tr>
            `;
        }).join('');
    };

    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            activeFilter = btn.dataset.calFilter;
            renderRows();
        });
    });

    searchInput?.addEventListener('input', (e) => {
        searchQuery = e.target.value || '';
        renderRows();
    });

    renderRows();
}
