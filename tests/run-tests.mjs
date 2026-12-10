import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ROOMS_SEED } from '../js/data/rooms-seed.js';
import { IAD_ORGANS_SEED } from '../js/data/iad-organs-seed.js';
import { PROINFRA_SECTORS } from '../js/data/proinfra-sectors-seed.js';
import { PHONE_CATALOG_SEED } from '../js/data/phone-catalog-seed.js';
import { PERIOD_TIMES, SHIFT_SHORTCUTS } from '../js/data/default-settings-seed.js';
import { authService, createDemoUser, hashSenhaSHA256, isLocalDemoEnabled, isSecretariaAdmin } from '../js/services/auth-service.js';
import { supabaseClient } from '../js/services/supabase-client.js';
import { store } from '../js/services/store.js';
import {
    UNIFIED_GOOGLE_CALENDAR,
    buildICSContent,
    checkBookingConflicts,
    computeAvailableRoomsForWindow,
    computeFreeSlotsForDate,
    generateRecurrenceDates,
    resolveGoogleCalendarInfo,
    timesOverlap
} from '../js/services/calendar-sync.js';
import { answerLocally, askAssistant } from '../js/services/ai-engine.js';
import { buildMeetingTexts } from '../js/modules/meetings.js';
import { parseCSVGrade } from '../js/modules/agenda.js';
import { parseSigaRequisitionText } from '../js/modules/operations.js';
import { getAllowedRoutesSet, getVisibleNavGroups } from '../js/app.js';
import { buildCleanSEIHtml } from '../js/services/docx-export.js';
import { dateToExtendedPT, numberToTextPT, timeToExtendedPT } from '../js/utils/date-extended.js';
import {
    getLatestMuralTimestamp,
    getUnreadMuralNotes,
    markMuralSeen,
    parseMuralNote,
    serializeMuralNote
} from '../js/utils/mural-notes.js';
import { escapeHTML, normalizeStr } from '../js/utils/dom.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
}

function walkJsFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== '.git' && entry.name !== 'node_modules') {
            out.push(...walkJsFiles(full));
        } else if (entry.isFile() && /\.(js|mjs)$/.test(entry.name)) {
            out.push(full);
        }
    }
    return out;
}

console.log('=== Secretaria Virtual IAD v2.0 — Suite de Testes ===');

await test('1. Todos os arquivos JS passam em node --check', () => {
    const files = walkJsFiles(path.join(ROOT, 'js')).concat(walkJsFiles(path.join(ROOT, 'tests')));
    assert.ok(files.length >= 15, 'Esperado pelo menos 15 arquivos JS');
    for (const f of files) {
        execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    }
});

await test('2. index.html possui zero IDs duplicados', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const ids = [...html.matchAll(/\bid\s*=\s*"([^"]+)"/g)].map(m => m[1]);
    const seen = new Set();
    const dupes = [];
    for (const id of ids) {
        if (seen.has(id)) dupes.push(id);
        seen.add(id);
    }
    assert.deepEqual(dupes, [], `IDs duplicados encontrados: ${dupes.join(', ')}`);
});

await test('3. Integridade das seeds (101 salas, órgãos IAD, 30 setores PROINFRA, contatos)', () => {
    assert.equal(ROOMS_SEED.length, 101);
    const c03 = ROOMS_SEED.find(r => r.code === 'C03');
    assert.equal(c03.reservavel, false);
    const wc1 = ROOMS_SEED.find(r => r.code === 'WC1');
    assert.equal(wc1.reservavel, false);
    const f05 = ROOMS_SEED.find(r => r.code === 'F05');
    assert.equal(f05.is_special_space, true);
    assert.equal(f05.reservavel, true);

    assert.equal(PROINFRA_SECTORS.length, 30);
    assert.ok(PHONE_CATALOG_SEED.length > 80);

    const organIds = new Set(IAD_ORGANS_SEED.map(o => o.id));
    for (const reqId of [
        'direcao-iad', 'conselho-unidade', 'sec-graduacao', 'sec-pos',
        'dept-musica', 'col-musica-lic', 'nde-musica-lic', 'col-musica-bach', 'nde-musica-bach',
        'dept-artes-design', 'col-moda', 'nde-moda', 'col-cinema', 'nde-cinema', 'col-design', 'nde-design',
        'dept-artes-visuais', 'col-av-lic', 'nde-av-lic', 'col-av-bach', 'nde-av-bach'
    ]) {
        assert.ok(organIds.has(reqId), `Órgão ausente: ${reqId}`);
    }
});

await test('4. Allowlist explícita isSecretariaAdmin(user)', () => {
    assert.equal(isSecretariaAdmin(null), false);
    assert.equal(isSecretariaAdmin({}), false);
    assert.equal(isSecretariaAdmin({ is_admin: true, cargo: 'Docente' }), true);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Secretaria', setor: 'IAD' }), true);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Técnico', setor: 'secretaría' }), true);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Docente', setor: 'Departamento de Música' }), false);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Coordenação', setor: 'DAD' }), false);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Técnico de Laboratório', setor: 'DAV' }), false);
    assert.equal(isSecretariaAdmin({ is_admin: false, cargo: 'Discente', setor: 'IAD' }), false);
});

await test('5. Hash SHA-256 consistente para compatibilidade com secretaria_usuarios', async () => {
    const h1 = await hashSenhaSHA256('admin123');
    assert.equal(h1, '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9');
    assert.equal(await hashSenhaSHA256(''), '');
});

await test('6. Datas e horários por extenso (qualquer ano e casos de borda)', () => {
    assert.equal(numberToTextPT(2026), 'dois mil e vinte e seis');
    assert.equal(numberToTextPT(2000), 'dois mil');
    assert.equal(dateToExtendedPT('2026-09-23', { ordinal: true }), 'ao vigésimo terceiro dia do mês de setembro de dois mil e vinte e seis');
    assert.equal(dateToExtendedPT('2030-01-01', { ordinal: false }), 'ao primeiro dia do mês de janeiro de dois mil e trinta');
    assert.equal(timeToExtendedPT('17:11'), 'dezessete horas e onze minutos');
    assert.equal(timeToExtendedPT('01:00'), 'uma hora');
    assert.equal(timeToExtendedPT('02:01'), 'duas horas e um minuto');
    assert.equal(dateToExtendedPT(''), '...');
    assert.equal(timeToExtendedPT('invalid'), '...');
});

await test('7. Cliente Supabase POST-only bloqueia PATCH/DELETE e ativa Preview Mode em 404 v2_*', async () => {
    await assert.rejects(
        () => supabaseClient._request('v2_bookings', { method: 'PATCH' }),
        /POST-only/
    );
    await assert.rejects(
        () => supabaseClient._request('v2_bookings', { method: 'DELETE' }),
        /POST-only/
    );

    const origFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
        calls.push({ url, method: opts.method, headers: opts.headers, body: opts.body });
        if (url.includes('v2_missing')) {
            return new Response(JSON.stringify({ code: 'PGRST205', message: 'relation does not exist' }), { status: 404 });
        }
        return new Response(JSON.stringify([{ id: '1' }]), { status: 200 });
    };

    try {
        await supabaseClient.upsert('v2_bookings', [{ id: '1', title: 'Teste' }], 'id');
        assert.equal(calls[0].method, 'POST');
        assert.match(calls[0].headers.Prefer, /resolution=merge-duplicates/);

        await supabaseClient.softDelete('v2_bookings', '1', { status: 'cancelado' });
        assert.equal(calls[1].method, 'POST');

        const miss = await supabaseClient.select('v2_missing', 'select=*');
        assert.equal(miss.error.missingTable, true);
        assert.equal(supabaseClient.previewMode, true);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(false);
    }
});

await test('8. Detecção de conflitos, exceções de aula, feriados, vagas (08h–22h), agenda única e .ICS', () => {
    const state = {
        rooms: ROOMS_SEED,
        semesters: [{
            id: 'sem-1',
            title: '2026.2',
            start_date: '2026-08-03',
            end_date: '2026-12-12',
            holidays: ['2026-09-07'],
            is_active: true
        }],
        classes: [{
            id: 'cls-1',
            semester_id: 'sem-1',
            day_of_week: 'Segunda',
            start_time: '08:00',
            end_time: '12:00',
            subject: 'Gravura I',
            professor: 'Prof. Teste',
            room_code: 'C05',
            active: true
        }],
        classExceptions: [{
            id: 'exc-1',
            class_id: 'cls-1',
            room_code: 'C05',
            exception_date: '2026-08-17',
            status: 'liberada'
        }],
        bookings: [{
            id: 'bk-1',
            room_code: 'F05',
            booking_date: '2026-08-10',
            start_time: '14:00',
            end_time: '16:00',
            title: 'Colóquio IAD',
            event_category: 'evento_institucional',
            status: 'confirmado'
        }]
    };

    assert.equal(timesOverlap('10:00', '12:00', '12:00', '14:00'), false);
    assert.equal(timesOverlap('10:00', '12:01', '12:00', '14:00'), true);

    // Conflito em segunda normal
    const cNormal = checkBookingConflicts({ date: '2026-08-10', startTime: '09:00', endTime: '11:00', roomCode: 'C05' }, state);
    assert.equal(cNormal.hasConflict, true);

    // Sala liberada via v2_class_exceptions
    const cExc = checkBookingConflicts({ date: '2026-08-17', startTime: '09:00', endTime: '11:00', roomCode: 'C05' }, state);
    assert.equal(cExc.hasConflict, false);

    // Feriado (2026-09-07 é Segunda)
    const cHoliday = checkBookingConflicts({ date: '2026-09-07', startTime: '09:00', endTime: '11:00', roomCode: 'C05' }, state);
    assert.equal(cHoliday.hasConflict, false);

    // Busca de vagas nos turnos oficiais 08:00–22:00
    const slots = computeFreeSlotsForDate('2026-08-10', state, 'C05');
    assert.equal(slots.length, 1);
    assert.deepEqual(slots[0].free, [
        { start: '12:00', end: '22:00' }
    ]);

    // Agenda Google Única (secretaria.iad@ufjf.br)
    assert.equal(UNIFIED_GOOGLE_CALENDAR.email, 'secretaria.iad@ufjf.br');
    assert.equal(resolveGoogleCalendarInfo({ room_code: 'F05', event_category: 'reserva_pontual' }, ROOMS_SEED).key, 'secretaria_iad');
    assert.equal(resolveGoogleCalendarInfo({ room_code: 'A01', event_category: 'reuniao_orgao' }, ROOMS_SEED).key, 'secretaria_iad');

    // .ICS com UNTIL dinâmico do semestre e EXDATE
    const ics = buildICSContent({
        bookings: state.bookings,
        classes: state.classes,
        classExceptions: state.classExceptions,
        semester: state.semesters[0]
    });
    assert.match(ics, /UNTIL=20261212T235959/);
    assert.match(ics, /EXDATE;TZID=America\/Sao_Paulo:20260907T080000/);
    assert.match(ics, /EXDATE;TZID=America\/Sao_Paulo:20260817T080000/);
});

await test('9. Sanitização XSS no HTML limpo para SEI e utilitários', () => {
    const html = buildCleanSEIHtml({
        title: 'ATA <script>alert(1)</script>',
        paragraphs: ['Deliberação <img src=x onerror=alert(1)> aprovada.']
    });
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.equal(escapeHTML('a"b\'c'), 'a&quot;b&#39;c');
    assert.equal(normalizeStr('Secretaría '), 'secretaria');
});

await test('10. Zero CPFs ou senhas/hashes reais em código-fonte', () => {
    const files = walkJsFiles(path.join(ROOT, 'js'));
    for (const f of files) {
        const content = fs.readFileSync(f, 'utf8').replaceAll('000.000.000-00', '');
        assert.equal(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(content), false, `Possível CPF encontrado em ${f}`);
        assert.equal(/[a-f0-9]{64}/i.test(content), false, `Possível hash SHA-256 encontrado em ${f}`);
    }
});

await test('11. Todos os imports ES Module apontam para arquivos existentes', () => {
    const files = walkJsFiles(path.join(ROOT, 'js'));
    let checked = 0;
    for (const f of files) {
        const content = fs.readFileSync(f, 'utf8');
        for (const m of content.matchAll(/from\s+['"](\.\.?\/[^'"]+)['"]/g)) {
            const resolved = path.resolve(path.dirname(f), m[1]);
            assert.ok(fs.existsSync(resolved), `Import ausente: ${resolved} (referenciado em ${f})`);
            checked++;
        }
    }
    assert.ok(checked >= 35, `Esperado >= 35 imports verificados, obtido ${checked}`);
});

await test('12. sql/01_v2_schema.sql contém seed das 101 salas oficiais do IAD após CREATE TABLE', () => {
    const schema = fs.readFileSync(path.join(ROOT, 'sql', '01_v2_schema.sql'), 'utf8');
    assert.match(schema, /INSERT INTO public\.v2_rooms/);
    for (const room of ROOMS_SEED) {
        assert.ok(schema.includes(`'${room.code}'`), `Sala ${room.code} ausente do seed SQL`);
    }
    for (const m of schema.matchAll(/INSERT INTO public\.(v2_\w+)/g)) {
        const table = m[1];
        const createRegex = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`);
        const createMatch = createRegex.exec(schema);
        assert.ok(createMatch, `CREATE TABLE ausente para ${table}`);
        assert.ok(createMatch.index < m.index, `INSERT INTO ${table} aparece antes do CREATE TABLE`);
    }
});

await test('13. store.softDeleteRecord envia registro completo (preserva colunas NOT NULL no POST upsert)', async () => {
    const origFetch = globalThis.fetch;
    const sentBodies = [];
    supabaseClient.setPreviewMode(false);
    globalThis.fetch = async (_url, opts) => {
        sentBodies.push(JSON.parse(opts.body));
        return new Response(JSON.stringify([{ id: 'bk-test-1', status: 'cancelado' }]), { status: 200 });
    };

    try {
        store.state.bookings = [{
            id: 'bk-test-1',
            room_code: 'F05',
            booking_date: '2026-09-10',
            start_time: '14:00',
            end_time: '16:00',
            title: 'Banca TCC',
            requester_name: 'Prof. Teste',
            status: 'pendente'
        }];
        const res = await store.softDeleteRecord('v2_bookings', 'bookings', 'bk-test-1', { status: 'cancelado' }, 'id', false);
        assert.equal(res.success, true);
        assert.equal(sentBodies.length, 1);
        assert.equal(sentBodies[0][0].room_code, 'F05');
        assert.equal(sentBodies[0][0].booking_date, '2026-09-10');
        assert.equal(sentBodies[0][0].title, 'Banca TCC');
        assert.equal(sentBodies[0][0].status, 'cancelado');
    } finally {
        globalThis.fetch = origFetch;
        store.state.bookings = [];
    }
});

await test('14. Cliente Supabase captura erro de rede sem lançar exceção e ativa Preview Mode em v2_*', async () => {
    const origFetch = globalThis.fetch;
    supabaseClient.setPreviewMode(false);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    try {
        const res = await supabaseClient.select('v2_rooms', 'select=*');
        assert.equal(res.data, null);
        assert.equal(res.error.networkError, true);
        assert.equal(supabaseClient.previewMode, true);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(false);
    }
});

await test('15. Reunião Unificada gera título e abertura sem duplicar "Reunião Unificada"', () => {
    const texts = buildMeetingTexts({
        organ_ids: ['col-musica-lic', 'nde-musica-lic'],
        is_unified: true,
        meeting_date: '2026-09-23',
        start_time: '17:11',
        end_time: '19:10',
        room_code: 'J03',
        convoker_name: 'Coordenação',
        convoker_role: 'Coordenador(a)',
        convoker_gender: 'N',
        pautas: [{ numero: 1, titulo: 'Aprovação PPC', sei: '23071.918250/2023-64' }],
        attendance: [{ name: 'Docente A', category: 'DOCENTE', present: true, justified: false }],
        students: ['Discente A'],
        secretary_name: 'Secretaria'
    }, IAD_ORGANS_SEED, { city: 'Juiz de Fora' });

    const unifiedCountTitle = (texts.ataTitle.match(/UNIFICADA/g) || []).length;
    assert.equal(unifiedCountTitle, 1, `Título duplicado: ${texts.ataTitle}`);
    assert.equal((texts.ataOpening.match(/unificada/gi) || []).length, 1);
    assert.equal((texts.convocacao.match(/unificada/gi) || []).length, 1);
});

await test('16. parseCSVGrade suporta campos entre aspas contendo vírgula ou ponto-e-vírgula', () => {
    const csv = 'dia,inicio,fim,sala,disciplina,professor\n"Segunda","08:00","12:00","A01","Arte, Design e Cultura","Prof. Silva"';
    const rows = parseCSVGrade(csv);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].subject, 'Arte, Design e Cultura');
    assert.equal(rows[0].room_code, 'A01');
});

await test('17. Nenhum window.prompt() utilizado nos módulos JS', () => {
    const files = walkJsFiles(path.join(ROOT, 'js'));
    for (const f of files) {
        const content = fs.readFileSync(f, 'utf8');
        assert.equal(/\bprompt\s*\(/.test(content), false, `prompt() encontrado em ${f}`);
    }
});

await test('18. Acesso de Demonstração Local ativo apenas em preview/localhost, isolamento remoto e contraste do logo UFJF no tema escuro', async () => {
    assert.equal(isLocalDemoEnabled(true, 'iad.ufjf.github.io'), true);
    assert.equal(isLocalDemoEnabled(false, 'localhost'), true);
    assert.equal(isLocalDemoEnabled(false, '127.0.0.1'), true);
    assert.equal(isLocalDemoEnabled(false, 'secretaria.github.io'), false);
    assert.equal(isLocalDemoEnabled(false, ''), false);

    const demoDocente = createDemoUser('docente');
    const demoAdmin = createDemoUser('admin');
    assert.equal(isSecretariaAdmin(demoDocente), false);
    assert.equal(isSecretariaAdmin(demoAdmin), true);
    assert.equal(demoDocente.is_demo, true);
    assert.equal(demoAdmin.is_demo, true);
    assert.equal('senha_hash' in demoDocente, false);
    assert.equal('senha_hash' in demoAdmin, false);

    // Mock sessionStorage & localStorage to verify salvarSessao(demoUser, false) uses sessionStorage only
    const sessMap = new Map();
    const localMap = new Map([['secretaria_usuario_logado_v1', 'stale']]);
    const origSess = globalThis.sessionStorage;
    const origLocal = globalThis.localStorage;
    globalThis.sessionStorage = {
        getItem: k => sessMap.get(k) ?? null,
        setItem: (k, v) => sessMap.set(k, String(v)),
        removeItem: k => sessMap.delete(k)
    };
    globalThis.localStorage = {
        getItem: k => localMap.get(k) ?? null,
        setItem: (k, v) => localMap.set(k, String(v)),
        removeItem: k => localMap.delete(k)
    };
    try {
        authService.salvarSessao(demoDocente, false);
        assert.equal(JSON.parse(sessMap.get('secretaria_usuario_logado_v1')).id, 'demo-docente');
        assert.equal(localMap.has('secretaria_usuario_logado_v1'), false);
    } finally {
        globalThis.sessionStorage = origSess;
        globalThis.localStorage = origLocal;
    }

    // Sessão demo nunca deve enviar escritas remotas ao Supabase mesmo se previewMode === false
    const origPreview = supabaseClient.previewMode;
    const origUpsert = supabaseClient.upsert;
    const origSessionUser = store.state.sessionUser;
    const origNotes = store.state.notes;
    let remoteWrites = 0;
    supabaseClient.previewMode = false;
    supabaseClient.upsert = async () => { remoteWrites++; return { data: [], error: null }; };
    store.state.sessionUser = demoAdmin;
    store.state.notes = [];
    try {
        assert.equal(store.isDemoSession(), true);
        const res = await store.upsertRecord('v2_notes', 'notes', { id: 'demo-note-1', text: 'Teste Demo' });
        assert.equal(res.remote, false);
        assert.equal(remoteWrites, 0);
    } finally {
        supabaseClient.previewMode = origPreview;
        supabaseClient.upsert = origUpsert;
        store.state.sessionUser = origSessionUser;
        store.state.notes = origNotes;
    }

    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    assert.match(css, /\[data-theme="dark"\]\s+\.ufjf-mini-logo\s*\{[^}]*background\s*:/);
});

await test('19. Identidade Visual Oficial IAD (cores do Manual, zero bege, fonte Open Sans)', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');

    assert.match(html, /family=Open\+Sans:wght@300;400;600;700;800/);
    assert.ok(!/Fraunces|Plus\+Jakarta/i.test(html), 'Fontes antigas ainda presentes no index.html');
    assert.match(css, /#FDB913/i);
    assert.match(css, /#F7941E/i);
    assert.match(css, /#F15A22/i);
    assert.match(css, /#B11116/i);
    assert.match(css, /#1E1E1E/i);
    assert.match(css, /--bg-canvas:\s*#F5F6F8/i);
    assert.match(css, /--bg-canvas:\s*#121214/i);
    assert.match(css, /font-family:\s*'Open Sans'/);

    for (const stale of ['#FAF7F2', '#EDCA93', '#F3ECE1', 'Fraunces', 'Plus Jakarta']) {
        assert.equal(css.includes(stale), false, `Tom/fonte antiga encontrada no CSS: ${stale}`);
    }
});

await test('20. Turnos oficiais (08–12 / 14–18 / 18–22) e recorrência de 15 semanas / personalizada', () => {
    assert.deepEqual(PERIOD_TIMES['Manhã'], { start: '08:00', end: '12:00' });
    assert.deepEqual(PERIOD_TIMES['Tarde'], { start: '14:00', end: '18:00' });
    assert.deepEqual(PERIOD_TIMES['Noite'], { start: '18:00', end: '22:00' });
    assert.ok(SHIFT_SHORTCUTS.some(s => s.start === '08:00' && s.end === '10:00'));
    assert.ok(SHIFT_SHORTCUTS.some(s => s.start === '14:00' && s.end === '18:00'));

    const w15 = generateRecurrenceDates({ startDate: '2026-08-03', mode: 'weekly_15' });
    assert.equal(w15.length, 15);
    assert.equal(w15[0], '2026-08-03');
    assert.equal(w15[1], '2026-08-10');
    assert.equal(w15[14], '2026-11-09');

    const biw = generateRecurrenceDates({ startDate: '2026-08-03', mode: 'biweekly', weeksCount: 3 });
    assert.deepEqual(biw, ['2026-08-03', '2026-08-17', '2026-08-31']);

    const daily = generateRecurrenceDates({ startDate: '2026-08-03', mode: 'daily', weeksCount: 3 });
    assert.deepEqual(daily, ['2026-08-03', '2026-08-04', '2026-08-05']);

    const custom = generateRecurrenceDates({
        startDate: '2026-08-03',
        mode: 'custom_days',
        weeksCount: 2,
        weekdays: ['Segunda', 'Quarta']
    });
    assert.deepEqual(custom, ['2026-08-03', '2026-08-05', '2026-08-10', '2026-08-12']);
});

await test('21. Parser SIGA parseSigaRequisitionText extrai corretamente os campos do print real 4247112', () => {
    const rawSiga = `
Requisição: 4247112        Status: LIBERADO PARA EXECUCAO
Data: 03/12/2026
Tipo de serviço: OBRAS CIVIS
Local: IAD - AUDITÓRIO GERALDO PEREIRA (F 05)
Requisitante: ANDRE DE LIMA XANDO BAPTISTA   Pessoa contato: ANDRÉ XANDÓ
Descrição: VERIFICAÇÃO E REPARO DE VAZAMENTO NA COBERTURA DO AUDITÓRIO GERALDO PEREIRA (F 05), COM INFILTRAÇÃO PRÓXIMA AO PALCO.
    `;
    const parsed = parseSigaRequisitionText(rawSiga, ROOMS_SEED, PROINFRA_SECTORS);
    assert.equal(parsed.number, '4247112');
    assert.equal(parsed.status, 'em_andamento');
    assert.equal(parsed.date_iso, '2026-12-03');
    assert.equal(parsed.sector, 'Obras Civis');
    assert.equal(parsed.room_code, 'F05');
    assert.equal(parsed.requester_name, 'ANDRE DE LIMA XANDO BAPTISTA');
    assert.equal(parsed.contact_name, 'ANDRÉ XANDÓ');
    assert.match(parsed.description, /VAZAMENTO NA COBERTURA/);
});

await test('22. Motor Analítico Local da IA responde com precisão sem chave Gemini', () => {
    const fakeNow = new Date('2026-08-10T10:30:00');
    const mockState = {
        rooms: ROOMS_SEED.slice(0, 6),
        semesters: [{ id: 'sem-1', title: '2026.2', start_date: '2026-08-03', end_date: '2026-12-12', holidays: [], is_active: true }],
        classes: [{ id: 'c1', semester_id: 'sem-1', day_of_week: 'Segunda', start_time: '08:00', end_time: '12:00', subject: 'Pintura I', professor: 'Prof. Carla', room_code: 'A01', active: true }],
        classExceptions: [],
        bookings: [{ id: 'b1', room_code: 'A02', booking_date: '2026-08-10', start_time: '14:00', end_time: '16:00', title: 'Reunião DAD', status: 'confirmado', requester_name: 'Chefia' }],
        loans: [{ id: 'l1', material: 'Projetor Epson', qty: 1, requester_name: 'Prof. Marcos', destination: 'A03', status: 'ativo' }],
        contracts: [{ id: 'ct1', company: 'Limpeza Alfa', number: '12/2025', validity_date: '2026-09-20', active: true }],
        inventory: [{ id: 'i1', name: 'Papel A4', qty: 2, min_qty: 5, unit: 'Resma', active: true }],
        inventoryLogs: [{ id: 'lg1', item_name: 'Papel A4', movement_type: 'saida', qty_delta: -3, qty_after: 2, user_name: 'Felipe', created_at: '2026-08-09T10:00:00Z' }],
        requisitions: [{ id: 'r1', number: '4247112', sector: 'Obras Civis', room_code: 'F05', description: 'Reparo telhado', status: 'em_andamento' }],
        notes: [{ id: 'n1', text: 'Chave da F05 na gaveta', author: 'Aline', active: true }],
        phoneCatalog: PHONE_CATALOG_SEED,
        organs: IAD_ORGANS_SEED,
        employees: []
    };

    const rRooms = answerLocally('Quais salas estão vagas agora?', mockState, fakeNow);
    assert.equal(rRooms.source, 'local');
    assert.match(rRooms.text, /A02/);
    assert.equal(/\*\*A01\*\*/.test(rRooms.text), false, 'A01 está ocupada às 10:30 com Pintura I');

    const rClasses = answerLocally('Quais aulas de hoje?', mockState, fakeNow);
    assert.match(rClasses.text, /Pintura I/);

    const rLoans = answerLocally('Quais empréstimos em aberto?', mockState, fakeNow);
    assert.match(rLoans.text, /Projetor Epson/);

    const rContracts = answerLocally('Contratos vencendo em 120 dias', mockState, fakeNow);
    assert.match(rContracts.text, /Limpeza Alfa/);

    const rInv = answerLocally('Estoque baixo no almoxarifado', mockState, fakeNow);
    assert.match(rInv.text, /Papel A4/);

    const rReq = answerLocally('Requisições PROINFRA abertas', mockState, fakeNow);
    assert.match(rReq.text, /4247112/);

    const rPhone = answerLocally('Qual o contato da PROINFRA?', mockState, fakeNow);
    assert.equal(rPhone.intent, 'contacts');
    assert.match(rPhone.text, /2102-3713/);

    const win = computeAvailableRoomsForWindow({ date: '2026-08-10', startTime: '09:00', endTime: '11:00' }, mockState);
    assert.equal(win.freeRooms.some(f => f.room.code === 'A01'), false);
    assert.equal(win.freeRooms.some(f => f.room.code === 'A02'), true);
});

await test('23. Quadro Branco Escolar: serialização (post-it, manuscrito, voz, legado) e controle de não lidos', () => {
    const rawPostit = serializeMuralNote({ kind: 'postit', color: '#FED7AA', text: 'Reunião às 15h' });
    const parsedPostit = parseMuralNote(rawPostit);
    assert.equal(parsedPostit.kind, 'postit');
    assert.equal(parsedPostit.color, '#FED7AA');
    assert.equal(parsedPostit.text, 'Reunião às 15h');

    const rawDraw = serializeMuralNote({ kind: 'handwriting', imageDataUrl: 'data:image/webp;base64,AAA', caption: 'Mapa' });
    assert.equal(parseMuralNote(rawDraw).kind, 'handwriting');
    assert.equal(parseMuralNote(rawDraw).caption, 'Mapa');

    const rawVoice = serializeMuralNote({ kind: 'voice', audioDataUrl: 'data:audio/webm;base64,BBB', durationSec: 12 });
    assert.equal(parseMuralNote(rawVoice).kind, 'voice');
    assert.equal(parseMuralNote(rawVoice).durationSec, 12);

    const parsedLegacy = parseMuralNote('Recado antigo simples');
    assert.equal(parsedLegacy.kind, 'postit');
    assert.equal(parsedLegacy.legacy, true);
    assert.equal(parsedLegacy.text, 'Recado antigo simples');

    const fakeMap = new Map();
    const fakeStorage = {
        getItem: k => fakeMap.get(k) ?? null,
        setItem: (k, v) => fakeMap.set(k, String(v))
    };
    const felipe = { email: 'felipe@ufjf.br' };
    const josue = { email: 'josue@ufjf.br' };
    const notes = [
        { id: 'n1', text: rawPostit, created_at: '2026-12-10T10:00:00Z', active: true },
        { id: 'n2', text: rawVoice, created_at: '2026-12-10T12:00:00Z', active: true }
    ];

    assert.equal(getUnreadMuralNotes(notes, felipe, fakeStorage).length, 2);
    markMuralSeen(felipe, '2026-12-10T11:00:00Z', fakeStorage);
    assert.equal(getUnreadMuralNotes(notes, felipe, fakeStorage).length, 1);
    assert.equal(getUnreadMuralNotes(notes, josue, fakeStorage).length, 2);
    markMuralSeen(felipe, '2026-12-10T13:00:00Z', fakeStorage);
    assert.equal(getUnreadMuralNotes(notes, felipe, fakeStorage).length, 0);
});

await test('24. Menu Lateral Admin vs. Usuário Simples/Visitante (sem Dados e Controles)', () => {
    const adminGroups = getVisibleNavGroups(true);
    const adminItems = adminGroups.flatMap(g => g.items.map(i => i.label));
    assert.deepEqual(adminItems, [
        'Painel de Gestão',
        'Agendamentos',
        'Almoxarifado',
        'Consultas',
        'Contratos',
        'Estágios',
        'Horários',
        'Requisições',
        'Secretaria',
        'Assistente IA',
        'Moderação'
    ]);
    assert.equal(adminItems.some(l => /dados/i.test(l)), false);

    const adminRoutes = getAllowedRoutesSet(true);
    for (const directRoute of ['emprestimos', 'reunioes', 'bolsistas', 'interrupcoes', 'configuracoes', 'salas-chaves', 'orgaos-pessoas', 'catalogo']) {
        assert.ok(adminRoutes.has(directRoute), `Rota direta ausente para admin: ${directRoute}`);
    }

    const publicGroups = getVisibleNavGroups(false);
    const publicItems = publicGroups.flatMap(g => g.items.map(i => i.id));
    assert.deepEqual(publicItems, ['agenda', 'minhas-solicitacoes']);
    const publicRoutes = getAllowedRoutesSet(false);
    assert.equal(publicRoutes.has('dashboard'), false);
    assert.equal(publicRoutes.has('almoxarifado'), false);
    assert.equal(publicRoutes.has('moderacao'), false);
});

await test('25. Casos de borda: timezone no Mural, XSS em mídia, multi-dia 15 semanas, IA às 21:30 e WC/Sala 102 SIGA', async () => {
    // 1. Timezone comparison in Mural unread tracking (-03:00 vs Z)
    const tzMap = new Map();
    const tzStorage = {
        getItem: k => tzMap.get(k) ?? null,
        setItem: (k, v) => tzMap.set(k, String(v))
    };
    const userA = { email: 'andre@ufjf.br' };
    markMuralSeen(userA, '2026-12-10T17:00:00.000Z', tzStorage);
    const tzNotes = [
        { id: 'tz-1', text: 'Novo recado BRT', created_at: '2026-12-10T15:00:00-03:00', active: true }, // 18:00Z > 17:00Z
        { id: 'tz-2', text: 'Antigo UTC', created_at: '2026-12-10T16:30:00+00:00', active: true }
    ];
    const unreadTz = getUnreadMuralNotes(tzNotes, userA, tzStorage);
    assert.deepEqual(unreadTz.map(n => n.id), ['tz-1']);
    assert.equal(getLatestMuralTimestamp(tzNotes, '2026-12-10T17:00:00.000Z'), '2026-12-10T18:00:00.000Z');

    // 2. XSS rejection in Mural media URLs
    const badDraw = serializeMuralNote({ kind: 'handwriting', imageDataUrl: 'javascript:alert(1)' });
    assert.equal(parseMuralNote(badDraw).imageDataUrl, '');
    const badVoice = serializeMuralNote({ kind: 'voice', audioDataUrl: 'https://evil.example/a.mp3' });
    assert.equal(parseMuralNote(badVoice).audioDataUrl, '');

    // 3. Multi-day weekly_15 recurrence (Segunda + Quarta for 15 weeks = 30 dates)
    const multi15 = generateRecurrenceDates({
        startDate: '2026-08-03',
        mode: 'weekly_15',
        weekdays: ['Segunda', 'Quarta']
    });
    assert.equal(multi15.length, 30);
    assert.equal(multi15[0], '2026-08-03');
    assert.equal(multi15[1], '2026-08-05');

    // 4. SIGA parser for WC and short old_name ("Sala 102")
    const parsedWc = parseSigaRequisitionText('Requisição: 999999\nTipo de serviço: Hidráulica\nLocal: IAD - Banheiro WC 12\nDescrição: Torneira', ROOMS_SEED, PROINFRA_SECTORS);
    assert.equal(parsedWc.room_code, 'WC12');
    assert.equal(parsedWc.sector, 'Hidráulica');
    const parsed102 = parseSigaRequisitionText('Requisição: 888888\nTipo de serviço: Elétrica\nLocal: Sala 102 Bloco A\nDescrição: Lâmpada', ROOMS_SEED, PROINFRA_SECTORS);
    assert.equal(parsed102.room_code, 'A01');

    // 5. AI at 21:30 caps window to 22:00, supports "aulas da semana", and gemini without key reports fallbackReason
    const lateNow = new Date('2026-08-10T21:30:00');
    const lateState = {
        rooms: ROOMS_SEED.slice(0, 3),
        semesters: [{ id: 'sem-1', title: '2026.2', start_date: '2026-08-03', end_date: '2026-12-12', holidays: [], is_active: true }],
        classes: [
            { id: 'c1', semester_id: 'sem-1', day_of_week: 'Segunda', start_time: '08:00', end_time: '12:00', subject: 'Pintura I', professor: 'Carla', room_code: 'A01', active: true },
            { id: 'c2', semester_id: 'sem-1', day_of_week: 'Quarta', start_time: '14:00', end_time: '18:00', subject: 'Escultura', professor: 'João', room_code: 'A02', active: true }
        ],
        classExceptions: [],
        bookings: [],
        loans: [],
        contracts: [],
        inventory: [],
        inventoryLogs: [],
        requisitions: [],
        notes: []
    };
    const rLate = answerLocally('Quais salas estão vagas agora?', lateState, lateNow);
    assert.match(rLate.text, /21:30–22:00/);
    assert.equal(/22:30/.test(rLate.text), false);

    const rWeek = answerLocally('Quais aulas da semana?', lateState, lateNow);
    assert.match(rWeek.text, /Pintura I/);
    assert.match(rWeek.text, /Escultura/);

    const rGemNoKey = await askAssistant({ question: 'Resumo', mode: 'gemini', apiKey: '' }, lateState);
    assert.equal(rGemNoKey.source, 'local');
    assert.ok(rGemNoKey.fallbackReason);
});

console.log(`\nConcluído: ${passed} suíte(s) executada(s) com 100% de sucesso!`);
