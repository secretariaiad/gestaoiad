/**
 * Configurações iniciais e semestre padrão (sem dados pessoais sensíveis no código)
 */

export const DEFAULT_SETTINGS_SEED = {
    institutional: {
        unit_name: 'Instituto de Artes e Design',
        unit_acronym: 'IAD',
        university: 'Universidade Federal de Juiz de Fora',
        city: 'Juiz de Fora',
        direction_name: 'Direção do IAD (Configurar em Sistema > Configurações)',
        direction_role: 'Diretor(a) do Instituto de Artes e Design',
        direction_siape: '0000000',
        secretariat_email: 'secretaria.iad@ufjf.br',
        secretariat_phone: '(32) 2102-3353'
    },
    integrations: {
        google_calendar_webhook_url: '',
        google_calendar_enabled: false,
        gemini_enabled: false
    },
    organs_meta: {}
};

export const DEFAULT_SEMESTERS_SEED = [
    {
        id: 'sem-2026-2',
        title: '2026.2',
        start_date: '2026-08-03',
        end_date: '2026-12-12',
        holidays: ['2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20'],
        is_active: true
    }
];

export const PERIOD_TIMES = {
    'Manhã': { start: '08:00', end: '12:00' },
    'Tarde': { start: '14:00', end: '18:00' },
    'Noite': { start: '18:00', end: '22:00' }
};

export const SHIFT_SHORTCUTS = [
    { label: 'Manhã (4h)', start: '08:00', end: '12:00', period: 'Manhã' },
    { label: 'Tarde (4h)', start: '14:00', end: '18:00', period: 'Tarde' },
    { label: 'Noite (4h)', start: '18:00', end: '22:00', period: 'Noite' },
    { label: '08h–10h (2h)', start: '08:00', end: '10:00', period: 'Manhã' },
    { label: '10h–12h (2h)', start: '10:00', end: '12:00', period: 'Manhã' },
    { label: '14h–16h (2h)', start: '14:00', end: '16:00', period: 'Tarde' },
    { label: '16h–18h (2h)', start: '16:00', end: '18:00', period: 'Tarde' },
    { label: '18h–20h (2h)', start: '18:00', end: '20:00', period: 'Noite' },
    { label: '20h–22h (2h)', start: '20:00', end: '22:00', period: 'Noite' }
];
