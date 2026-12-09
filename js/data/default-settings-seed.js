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
    }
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
    'Manhã': { start: '07:00', end: '12:00' },
    'Tarde': { start: '13:00', end: '18:00' },
    'Noite': { start: '18:00', end: '22:30' }
};
