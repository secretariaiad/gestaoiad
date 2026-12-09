/**
 * Serviço de Agenda Multi-Salas, Detecção de Conflitos, Exportação .ICS e Sync Google Agenda (Pull-Verify)
 */

import { toMinutes, toTime, getDayOfWeekPT } from '../utils/dom.js';

export const GOOGLE_CALENDAR_THEMES = {
    aulas: {
        key: 'aulas',
        label: 'IAD — Grade de Aulas',
        color: '#3B3A3B'
    },
    reservas: {
        key: 'reservas',
        label: 'IAD — Reservas Pontuais de Salas',
        color: '#FAAE2F'
    },
    especiais: {
        key: 'especiais',
        label: 'IAD — Espaços Especiais',
        color: '#CB5136'
    },
    reunioes: {
        key: 'reunioes',
        label: 'IAD — Reuniões de Órgãos e Eventos Institucionais',
        color: '#8B4513'
    }
};

export function timesOverlap(startA, endA, startB, endB) {
    const a1 = toMinutes(startA);
    const a2 = toMinutes(endA);
    const b1 = toMinutes(startB);
    const b2 = toMinutes(endB);
    if ([a1, a2, b1, b2].some(Number.isNaN)) return false;
    return a1 < b2 && a2 > b1;
}

export function resolveGoogleCalendarInfo(booking, rooms = []) {
    const cat = String(booking?.event_category || '').toLowerCase();
    if (cat === 'reuniao_orgao' || cat === 'evento_institucional') {
        return GOOGLE_CALENDAR_THEMES.reunioes;
    }
    const roomObj = rooms.find(r => r.code === booking?.room_code);
    if (cat === 'espaco_especial' || roomObj?.is_special_space) {
        return GOOGLE_CALENDAR_THEMES.especiais;
    }
    return GOOGLE_CALENDAR_THEMES.reservas;
}

/**
 * Retorna as aulas efetivas para uma data (considerando semestre ativo, feriados e v2_class_exceptions)
 */
export function getEffectiveClassesForDate(dateISO, state) {
    const dow = getDayOfWeekPT(dateISO);
    if (!dow || dow === 'Domingo') return [];

    const activeSem = (state.semesters || []).find(s => s.is_active) || (state.semesters || [])[0];
    if (activeSem) {
        if (dateISO < activeSem.start_date || dateISO > activeSem.end_date) {
            return [];
        }
        const holidays = Array.isArray(activeSem.holidays) ? activeSem.holidays : [];
        if (holidays.includes(dateISO)) {
            return [];
        }
    }

    const exceptions = (state.classExceptions || []).filter(
        ex => ex.exception_date === dateISO && ex.status === 'liberada'
    );
    const freedClassIds = new Set(exceptions.map(ex => ex.class_id));

    return (state.classes || [])
        .filter(c => c.active !== false && c.day_of_week === dow)
        .filter(c => !activeSem || !c.semester_id || c.semester_id === activeSem.id)
        .filter(c => !freedClassIds.has(c.id));
}

/**
 * Verifica conflitos de uma solicitação com Grade Semanal (menos exceções) e Reservas existentes
 */
export function checkBookingConflicts({ date, startTime, endTime, roomCode, ignoreBookingId = null }, state) {
    const conflicts = [];

    // 1. Aulas semanais efetivas
    const effectiveClasses = getEffectiveClassesForDate(date, state)
        .filter(c => c.room_code === roomCode);

    effectiveClasses.forEach(cls => {
        if (timesOverlap(startTime, endTime, cls.start_time, cls.end_time)) {
            conflicts.push({
                type: 'aula',
                severity: 'high',
                label: `Aula: ${cls.subject} (${cls.professor || 'Docente N/I'})`,
                start: cls.start_time,
                end: cls.end_time,
                item: cls
            });
        }
    });

    // 2. Reservas existentes (confirmadas ou pendentes)
    const bookings = (state.bookings || []).filter(b =>
        b.id !== ignoreBookingId &&
        b.booking_date === date &&
        b.room_code === roomCode &&
        (b.status === 'confirmado' || b.status === 'pendente')
    );

    bookings.forEach(b => {
        if (timesOverlap(startTime, endTime, b.start_time, b.end_time)) {
            conflicts.push({
                type: b.status === 'pendente' ? 'reserva_pendente' : 'reserva_confirmada',
                severity: b.status === 'pendente' ? 'medium' : 'high',
                label: `${b.status === 'pendente' ? 'Solicitação Pendente' : 'Reserva Confirmada'}: ${b.title}`,
                start: b.start_time,
                end: b.end_time,
                item: b
            });
        }
    });

    return {
        hasConflict: conflicts.length > 0,
        hasHardConflict: conflicts.some(c => c.severity === 'high'),
        conflicts
    };
}

/**
 * Calcula janelas livres e blocos ocupados por sala em uma data específica
 */
export function computeFreeSlotsForDate(dateISO, state, roomFilter = '') {
    const DAY_START = toMinutes('07:00');
    const DAY_END = toMinutes('22:30');

    const reservableRooms = (state.rooms || [])
        .filter(r => r.active !== false && r.reservavel !== false)
        .filter(r => !roomFilter || r.code === roomFilter);

    const effectiveClasses = getEffectiveClassesForDate(dateISO, state);
    const dayBookings = (state.bookings || []).filter(
        b => b.booking_date === dateISO && (b.status === 'confirmado' || b.status === 'pendente')
    );

    const results = [];

    reservableRooms.forEach(room => {
        const blocks = [];

        effectiveClasses
            .filter(c => c.room_code === room.code)
            .forEach(c => {
                blocks.push({
                    start: c.start_time,
                    end: c.end_time,
                    type: 'aula',
                    label: `Aula: ${c.subject}${c.professor ? ' — ' + c.professor : ''}`
                });
            });

        dayBookings
            .filter(b => b.room_code === room.code)
            .forEach(b => {
                blocks.push({
                    start: b.start_time,
                    end: b.end_time,
                    type: b.status === 'pendente' ? 'pendente' : 'reserva',
                    label: `${b.status === 'pendente' ? 'Pendente' : 'Reserva'}: ${b.title}`
                });
            });

        const sorted = blocks
            .filter(b => !Number.isNaN(toMinutes(b.start)) && !Number.isNaN(toMinutes(b.end)))
            .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

        const free = [];
        let cursor = DAY_START;

        sorted.forEach(b => {
            const bs = toMinutes(b.start);
            const be = toMinutes(b.end);
            if (bs > cursor) {
                free.push({ start: toTime(cursor), end: toTime(bs) });
            }
            cursor = Math.max(cursor, be);
        });

        if (cursor < DAY_END) {
            free.push({ start: toTime(cursor), end: toTime(DAY_END) });
        }

        const meaningfulFree = free.filter(f => toMinutes(f.end) - toMinutes(f.start) >= 30);
        results.push({
            room,
            free: meaningfulFree,
            occupied: sorted
        });
    });

    return results;
}

/**
 * Dispara webhook Pull-Verify para Google Apps Script (POST text/plain sem preflight CORS)
 */
export async function triggerGoogleCalendarSync(payload, settings) {
    const integrations = settings?.integrations || {};
    const url = String(integrations.google_calendar_webhook_url || '').trim();
    if (!integrations.google_calendar_enabled || !url) {
        return { skipped: true, reason: 'Integração Google Agenda não habilitada nas Configurações.' };
    }

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload)
        });
        const text = await res.text();
        try {
            return JSON.parse(text);
        } catch {
            return { ok: res.ok, raw: text };
        }
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

function formatICSTimestamp(dateISO, timeHHMM) {
    const cleanDate = String(dateISO).replace(/-/g, '');
    const cleanTime = String(timeHHMM || '08:00').replace(/:/g, '').slice(0, 4).padEnd(4, '0');
    return `${cleanDate}T${cleanTime}00`;
}

function escapeICS(str) {
    return String(str || '')
        .replace(/\\/g, '\\\\')
        .replace(/\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;');
}

/**
 * Exporta arquivo .ics RFC 5545 com UNTIL dinâmico do semestre ativo + EXDATE de feriados/exceções
 */
export function buildICSContent({ bookings = [], classes = [], classExceptions = [], semester = null }) {
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//UFJF IAD//Secretaria Virtual v2.0//PT-BR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Agenda IAD UFJF',
        'X-WR-TIMEZONE:America/Sao_Paulo'
    ];

    // 1. Reservas e Eventos Pontuais Confirmados
    bookings
        .filter(b => b.status === 'confirmado')
        .forEach(b => {
            lines.push(
                'BEGIN:VEVENT',
                `UID:${b.id}@iad.ufjf.br`,
                `DTSTAMP:${formatICSTimestamp(b.booking_date, b.start_time)}Z`,
                `DTSTART;TZID=America/Sao_Paulo:${formatICSTimestamp(b.booking_date, b.start_time)}`,
                `DTEND;TZID=America/Sao_Paulo:${formatICSTimestamp(b.booking_date, b.end_time)}`,
                `SUMMARY:${escapeICS(`[${b.room_code}] ${b.title}`)}`,
                `LOCATION:${escapeICS(`IAD/UFJF - Sala ${b.room_code}`)}`,
                `DESCRIPTION:${escapeICS(`Responsável: ${b.requester_name || '-'}\n${b.description || ''}`)}`,
                'END:VEVENT'
            );
        });

    // 2. Grade Semanal com UNTIL dinâmico do semestre ativo
    if (classes.length > 0 && semester?.start_date && semester?.end_date) {
        const dowMap = { 'Segunda': 1, 'Terça': 2, 'Quarta': 3, 'Quinta': 4, 'Sexta': 5, 'Sábado': 6 };
        const icsDayMap = { 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA' };
        const untilStr = `${String(semester.end_date).replace(/-/g, '')}T235959`;
        const holidays = Array.isArray(semester.holidays) ? semester.holidays : [];

        classes
            .filter(c => c.active !== false)
            .forEach(c => {
                const targetDow = dowMap[c.day_of_week];
                if (!targetDow) return;

                const d = new Date(`${semester.start_date}T12:00:00`);
                while (d.getDay() !== targetDow) {
                    d.setDate(d.getDate() + 1);
                }
                const firstISO = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

                const exDates = new Set(holidays);
                classExceptions
                    .filter(ex => ex.class_id === c.id && ex.status === 'liberada')
                    .forEach(ex => exDates.add(ex.exception_date));

                lines.push(
                    'BEGIN:VEVENT',
                    `UID:class-${c.id}@iad.ufjf.br`,
                    `DTSTAMP:${formatICSTimestamp(firstISO, c.start_time)}Z`,
                    `DTSTART;TZID=America/Sao_Paulo:${formatICSTimestamp(firstISO, c.start_time)}`,
                    `DTEND;TZID=America/Sao_Paulo:${formatICSTimestamp(firstISO, c.end_time)}`,
                    `RRULE:FREQ=WEEKLY;BYDAY=${icsDayMap[targetDow]};UNTIL=${untilStr}`,
                    ...Array.from(exDates).map(exISO => `EXDATE;TZID=America/Sao_Paulo:${formatICSTimestamp(exISO, c.start_time)}`),
                    `SUMMARY:${escapeICS(`[${c.room_code}] ${c.subject}`)}`,
                    `LOCATION:${escapeICS(`IAD/UFJF - Sala ${c.room_code}`)}`,
                    `DESCRIPTION:${escapeICS(`Docente: ${c.professor || '-'}\nDepartamento: ${c.department || '-'}`)}`,
                    'END:VEVENT'
                );
            });
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
}

export function downloadICS(filename, content) {
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
