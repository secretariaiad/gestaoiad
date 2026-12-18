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
import { authService, createDemoUser, generateTemporaryPassword, hashSenhaSHA256, isLocalDemoEnabled, isSecretariaAdmin } from '../js/services/auth-service.js';
import { supabaseClient } from '../js/services/supabase-client.js';
import { store, mapLegacyEmployeeToV2, mapLegacyContractToV2 } from '../js/services/store.js';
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
import { buildMeetingTexts, applyPreselectedOrgan, seedAttendanceFromOrgans } from '../js/modules/meetings.js';
import { renderRoomsAndKeys, renderRoomsCatalog, renderOrganogramView, renderEmployeesView } from '../js/modules/academic-people.js';
import {
    buildConvocationEmailLinks,
    buildOrganTree,
    buildUpdatedOrganMeta,
    flattenOrganTree,
    getDescendantIds,
    getOrganMeta,
    resolveOrganRecipients
} from '../js/utils/organs-tree.js';
import { parseCSVGrade } from '../js/modules/agenda.js';
import { parseSigaRequisitionText, openLoanModal } from '../js/modules/operations.js';
import { getAllowedRoutesSet, getDefaultRoute, getMobileBottomNavItems, getVisibleNavGroups } from '../js/app.js';
import { computeLandingLiveSummary, getCurrentShiftInfo, renderLanding } from '../js/modules/landing.js';
import { classifyClassDepartmentGroup } from '../js/modules/dashboard.js';
import { canDeleteModUser, isSelfUser } from '../js/modules/moderation.js';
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
import { getUnreadNotifications, markNotificationsRead } from '../js/utils/notifications.js';
import { ACADEMIC_CALENDAR_2027, filterAcademicCalendarItems } from '../js/data/academic-calendar-2027.js';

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
    const conselho = IAD_ORGANS_SEED.find(o => o.id === 'conselho-unidade');
    assert.ok(conselho, 'conselho-unidade deve existir na seed');
    assert.equal(conselho.parent_id, null);
    assert.match(conselho.sei_url, /id_procedimento=3126436/);
    const direcao = IAD_ORGANS_SEED.find(o => o.id === 'direcao-iad');
    assert.equal(direcao.name, 'Direção do Instituto de Artes e Design');
    assert.equal(direcao.short_name, 'Direção IAD');
    assert.equal(direcao.parent_id, 'conselho-unidade');

    for (const reqId of [
        'conselho-unidade', 'direcao-iad', 'sec-graduacao', 'sec-pos',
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
    for (const directRoute of ['emprestimos', 'reunioes', 'bolsistas', 'interrupcoes', 'configuracoes', 'salas-chaves', 'orgaos-pessoas', 'servidores', 'catalogo']) {
        assert.ok(adminRoutes.has(directRoute), `Rota direta ausente para admin: ${directRoute}`);
    }

    const publicGroups = getVisibleNavGroups(false);
    const publicItems = publicGroups.flatMap(g => g.items.map(i => i.id));
    assert.deepEqual(publicItems, ['inicio', 'agenda', 'minhas-solicitacoes']);
    const publicRoutes = getAllowedRoutesSet(false);
    assert.equal(publicRoutes.has('inicio'), true);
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

await test('26. Salas e Espaços do IAD: remoção de Controle Rápido de Chaves e título sem (101)', () => {
    assert.equal(renderRoomsAndKeys, renderRoomsCatalog);

    const acadSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'academic-people.js'), 'utf8');
    assert.equal(acadSrc.includes('Controle Rápido de Chaves'), false);
    assert.equal(acadSrc.includes('btn-new-key'), false);
    assert.equal(acadSrc.includes('openNewKeyModal'), false);
    assert.equal(acadSrc.includes('openDeliverKeyModal'), false);
    assert.equal(/Salas\s*\(/.test(acadSrc), false);
    assert.equal(acadSrc.includes('<th>Espaço Especial</th>'), false);
    assert.ok(acadSrc.includes('Salas e Espaços do IAD'));

    const hubsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'hubs.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    assert.ok(hubsSrc.includes('Salas do IAD'));
    assert.ok(appSrc.includes('Salas do IAD'));
    assert.ok(appSrc.includes('salas-chaves'));
});

await test('27. Organograma hierárquico: árvore, ciclos, órfãos, descendentes, portaria e última edição', () => {
    const tree = buildOrganTree(IAD_ORGANS_SEED);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].id, 'conselho-unidade');
    assert.equal(tree[0].children.length, 1);
    const direcao = tree[0].children[0];
    assert.equal(direcao.id, 'direcao-iad');
    assert.equal(direcao.children.length, 5);

    const dav = direcao.children.find(c => c.id === 'dept-artes-visuais');
    assert.ok(dav);
    const colAvLic = dav.children.find(c => c.id === 'col-av-lic');
    assert.ok(colAvLic);
    assert.equal(colAvLic.children.length, 1);
    assert.equal(colAvLic.children[0].id, 'nde-av-lic');

    const descDav = getDescendantIds(IAD_ORGANS_SEED, 'dept-artes-visuais');
    assert.ok(descDav.has('col-av-lic'));
    assert.ok(descDav.has('nde-av-lic'));
    assert.ok(descDav.has('col-av-bach'));
    assert.ok(descDav.has('nde-av-bach'));
    assert.equal(descDav.has('dept-musica'), false);

    // Proteção contra ciclos, nó órfão e inativo
    const edgeOrgans = [
        { id: 'a', name: 'A', organ_type: 'Direção', parent_id: 'b', department: 'IAD', sort_order: 1, active: true },
        { id: 'b', name: 'B', organ_type: 'Departamento', parent_id: 'a', department: 'IAD', sort_order: 2, active: true },
        { id: 'orphan', name: 'Órfão', organ_type: 'NDE', parent_id: 'nao-existe', department: 'IAD', sort_order: 3, active: true },
        { id: 'inactive', name: 'Inativo', organ_type: 'Outro', parent_id: null, department: 'IAD', sort_order: 4, active: false }
    ];
    const edgeTree = buildOrganTree(edgeOrgans);
    const flatEdge = flattenOrganTree(edgeTree).map(x => x.organ.id);
    assert.equal(flatEdge.length, 3);
    assert.ok(flatEdge.includes('a'));
    assert.ok(flatEdge.includes('b'));
    assert.ok(flatEdge.includes('orphan'));
    assert.equal(flatEdge.includes('inactive'), false);

    // Edição com portaria + histórico + data da última edição
    const settings = { organs_meta: {} };
    const meta1 = buildUpdatedOrganMeta('nde-av-lic', settings, {
        portaria: 'Portaria IAD nº 10/2026',
        head_name: 'Prof.ª Ana Paula',
        head_gender: 'F',
        members: [{ id: 'm1', name: 'Prof.ª Ana Paula', email: 'ana@ufjf.br', category: 'DOCENTE' }],
        editedBy: 'Secretaria IAD',
        nowISO: '2026-08-10T14:00:00.000Z'
    });
    settings.organs_meta['nde-av-lic'] = meta1;

    const meta2 = buildUpdatedOrganMeta('nde-av-lic', settings, {
        portaria: 'Portaria IAD nº 25/2026',
        members: [
            { id: 'm1', name: 'Prof.ª Ana Paula', email: 'ana@ufjf.br', category: 'DOCENTE' },
            { id: 'm2', name: 'Prof. Bruno', email: 'bruno@ufjf.br', category: 'DOCENTE' }
        ],
        editedBy: 'Direção',
        nowISO: '2026-09-01T10:30:00.000Z'
    });
    settings.organs_meta['nde-av-lic'] = meta2;

    const readBack = getOrganMeta('nde-av-lic', settings);
    assert.equal(readBack.portaria, 'Portaria IAD nº 25/2026');
    assert.equal(readBack.last_edited_at, '2026-09-01T10:30:00.000Z');
    assert.equal(readBack.last_edited_by, 'Direção');
    assert.equal(readBack.portaria_history.length, 2);
    assert.equal(readBack.portaria_history[0].portaria, 'Portaria IAD nº 25/2026');
    assert.equal(readBack.portaria_history[1].portaria, 'Portaria IAD nº 10/2026');
});

await test('28. Convocação de NDE específico (nde-av-lic): resolveOrganRecipients em CC sem vazar outros órgãos e links Gmail/mailto', () => {
    const mockState = {
        organs: IAD_ORGANS_SEED,
        settings: {
            organs_meta: {
                'nde-av-lic': {
                    portaria: 'Portaria IAD nº 12/2026',
                    last_edited_at: '2026-09-10T15:00:00.000Z',
                    head_name: 'Prof.ª Mariana Costa',
                    head_gender: 'F',
                    members: [
                        { id: 'm1', name: 'Prof.ª Mariana Costa', email: 'mariana.av@ufjf.br', category: 'DOCENTE', role: 'Presidente' },
                        { id: 'm2', name: 'Discente Lucas', email: 'lucas.discente@ufjf.br', category: 'DISCENTE', role: 'Representante' },
                        { id: 'm3', name: 'Coordenação AV', email: 'coord.licartesvisuais@ufjf.br', category: 'DOCENTE', role: 'Institucional' }
                    ]
                },
                'col-av-lic': {
                    members: [
                        { id: 'm-col', name: 'Prof. Carlos Colegiado', email: 'carlos.col@ufjf.br', category: 'DOCENTE' }
                    ]
                }
            }
        },
        employees: [
            { id: 'emp-1', name: 'Prof. Bruno NDE', role: 'DOCENTE', department: 'Departamento de Artes Visuais', organ_id: 'nde-av-lic', email: 'bruno.nde@ufjf.br', active: true },
            { id: 'emp-2', name: 'Prof. Outro Bacharelado', role: 'DOCENTE', department: 'Departamento de Artes Visuais', organ_id: 'col-av-bach', email: 'outro.bach@ufjf.br', active: true },
            { id: 'emp-3', name: 'Prof. Inativo', role: 'DOCENTE', department: 'Departamento de Artes Visuais', organ_id: 'nde-av-lic', email: 'inativo@ufjf.br', active: false }
        ]
    };

    const resolved = resolveOrganRecipients(['nde-av-lic'], mockState);
    assert.deepEqual(resolved.toEmails, ['coord.licartesvisuais@ufjf.br']);
    assert.deepEqual(resolved.ccEmails, ['mariana.av@ufjf.br', 'lucas.discente@ufjf.br', 'bruno.nde@ufjf.br']);
    assert.equal(resolved.ccEmails.includes('carlos.col@ufjf.br'), false);
    assert.equal(resolved.ccEmails.includes('outro.bach@ufjf.br'), false);
    assert.equal(resolved.ccEmails.includes('inativo@ufjf.br'), false);
    assert.equal(resolved.ccEmails.includes('coord.licartesvisuais@ufjf.br'), false);

    const { gmailUrl, mailtoUrl } = buildConvocationEmailLinks({
        toEmails: resolved.toEmails,
        ccEmails: resolved.ccEmails,
        subject: 'Convocação — NDE da Licenciatura em Artes Visuais',
        body: 'Prezados membros, convocamos para reunião.'
    });

    const parsedGmail = new URL(gmailUrl);
    assert.equal(parsedGmail.searchParams.get('view'), 'cm');
    assert.equal(parsedGmail.searchParams.get('to'), 'coord.licartesvisuais@ufjf.br');
    assert.equal(parsedGmail.searchParams.get('cc'), 'mariana.av@ufjf.br,lucas.discente@ufjf.br,bruno.nde@ufjf.br');
    assert.ok(mailtoUrl.startsWith('mailto:coord.licartesvisuais@ufjf.br?cc='));
    assert.ok(mailtoUrl.includes(encodeURIComponent('mariana.av@ufjf.br,lucas.discente@ufjf.br,bruno.nde@ufjf.br')));

    // Testa pré-seleção de órgão ao clicar em Convocar no Organograma
    const origOrgans = store.state.organs;
    const origSettings = store.state.settings;
    store.state.organs = IAD_ORGANS_SEED;
    store.state.settings = mockState.settings;
    try {
        assert.equal(applyPreselectedOrgan('nde-av-lic'), true);
        seedAttendanceFromOrgans();
        const texts = buildMeetingTexts();
        assert.match(texts.convocacao, /NDE DA LICENCIATURA EM ARTES VISUAIS/);
        assert.match(texts.convocacao, /Prof\.ª Mariana Costa/);
        assert.match(texts.ataClosing, /Prof\.ª Mariana Costa/);
        assert.match(texts.ataClosing, /Discente Lucas/);
        assert.equal(texts.ataClosing.includes('Prof. Carlos Colegiado'), false);
    } finally {
        store.state.organs = origOrgans;
        store.state.settings = origSettings;
    }
});

await test('29. Hidratação de órgãos preserva desativados e preenche e-mails nulos do SQL a partir da seed oficial', () => {
    const origOrgans = store.state.organs;
    try {
        const sqlRows = IAD_ORGANS_SEED.map(o => ({
            ...o,
            email: o.id === 'nde-av-bach' ? '' : null,
            active: o.id === 'nde-moda' ? false : true
        }));
        store._hydrateCollection('organs', { data: sqlRows, error: null }, IAD_ORGANS_SEED, 'id');

        const ndeAvLic = store.state.organs.find(o => o.id === 'nde-av-lic');
        const ndeAvBach = store.state.organs.find(o => o.id === 'nde-av-bach');
        const ndeModa = store.state.organs.find(o => o.id === 'nde-moda');

        assert.equal(ndeAvLic.email, 'coord.licartesvisuais@ufjf.br');
        assert.equal(ndeAvBach.email, '');
        assert.equal(ndeModa.active, false);

        const treeIds = flattenOrganTree(buildOrganTree(store.state.organs)).map(n => n.organ.id);
        assert.equal(treeIds.includes('nde-moda'), false);
        assert.equal(treeIds.includes('nde-av-lic'), true);
    } finally {
        store.state.organs = origOrgans;
    }
});

await test('30. Página Inicial (landing.js): rota padrão inicio para visitante, landing-mode sem acesso admin e card Agora no IAD', () => {
    assert.equal(getDefaultRoute(false, null), 'inicio');
    assert.equal(getDefaultRoute(false, { id: 'u1', email: 'docente@ufjf.br' }), 'agenda');
    assert.equal(getDefaultRoute(true, { id: 'adm1', is_admin: true }), 'dashboard');
    assert.equal(typeof renderLanding, 'function');

    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const landingSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'landing.js'), 'utf8');

    assert.match(appSrc, /isLandingMode\s*=\s*currentRoute\s*===\s*'inicio'\s*&&\s*!user/);
    assert.match(appSrc, /classList\.toggle\('landing-mode',\s*isLandingMode\)/);
    assert.match(cssSrc, /\.app-shell\.landing-mode\s+\.app-sidebar/);
    assert.match(cssSrc, /prefers-reduced-motion/);
    assert.match(cssSrc, /landingSpiralFloat/);
    assert.match(landingSrc, /Secretaria Virtual do IAD/);
    assert.match(landingSrc, /Campus Universitário, Bairro Martelos/);
    assert.match(landingSrc, /secretaria\.iad@ufjf\.br/);

    // Turnos oficiais e cálculo ao vivo via computeFreeSlotsForDate
    assert.equal(getCurrentShiftInfo(new Date('2026-08-10T09:30:00')).label, 'Manhã 08h–12h');
    assert.equal(getCurrentShiftInfo(new Date('2026-08-10T15:00:00')).label, 'Tarde 14h–18h');
    assert.equal(getCurrentShiftInfo(new Date('2026-08-10T19:45:00')).label, 'Noite 18h–22h');
    assert.equal(getCurrentShiftInfo(new Date('2026-08-10T23:00:00')).label, 'Fora do expediente');

    const mockState = {
        rooms: ROOMS_SEED.slice(0, 4), // 4 salas: A01, A02, A03, A04 (todas reserváveis)
        semesters: [{ id: 'sem-1', title: '2026.2', start_date: '2026-08-03', end_date: '2026-12-12', holidays: [], is_active: true }],
        classes: [{ id: 'c1', semester_id: 'sem-1', day_of_week: 'Segunda', start_time: '08:00', end_time: '12:00', subject: 'Desenho', room_code: 'A01', active: true }],
        classExceptions: [],
        bookings: [{ id: 'b1', room_code: 'A02', booking_date: '2026-08-10', start_time: '09:00', end_time: '11:00', title: 'Reunião', status: 'confirmado' }]
    };
    const live = computeLandingLiveSummary(mockState, new Date('2026-08-10T10:00:00'));
    assert.equal(live.shift.label, 'Manhã 08h–12h');
    assert.equal(live.totalReservable, 4);
    assert.equal(live.freeNowCount, 2); // A03 e A04 livres às 10:00
    assert.deepEqual(live.sampleRooms, ['A03', 'A04']);
});

await test('31. Moderação: RPC POST-only v2_excluir_usuario_secretaria, authService.excluirUsuario e bloqueio de auto-exclusão', async () => {
    const sqlSrc = fs.readFileSync(path.join(ROOT, 'sql', '02_v2_auth_and_rls.sql'), 'utf8');
    assert.match(sqlSrc, /CREATE OR REPLACE FUNCTION public\.v2_excluir_usuario_secretaria\s*\(user_id UUID\)/);
    assert.match(sqlSrc, /DELETE FROM public\.secretaria_usuarios[\s\S]*WHERE id = user_id/);
    assert.match(sqlSrc, /GRANT EXECUTE ON FUNCTION public\.v2_excluir_usuario_secretaria\(UUID\) TO anon, authenticated;/);

    const modSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'moderation.js'), 'utf8');
    assert.match(modSrc, /data-delete-usr/);
    assert.match(modSrc, /MOD_DELETE_USER/);
    assert.match(modSrc, /Confirmar Exclusão de Usuário/);

    // Bloqueio de auto-exclusão por ID ou por e-mail
    const curUser = { id: 'uuid-admin', email: 'secretaria@ufjf.br' };
    assert.equal(isSelfUser({ id: 'uuid-admin', email: 'outro@ufjf.br' }, curUser), true);
    assert.equal(isSelfUser({ id: 'uuid-2', email: 'SECRETARIA@ufjf.br' }, curUser), true);
    assert.equal(canDeleteModUser({ id: 'uuid-admin', email: 'secretaria@ufjf.br' }, curUser), false);
    assert.equal(canDeleteModUser({ id: 'uuid-2', email: 'docente@ufjf.br' }, curUser), true);

    // authService.excluirUsuario usa POST /rpc/v2_excluir_usuario_secretaria (zero DELETE)
    const origFetch = globalThis.fetch;
    const origPreview = supabaseClient.previewMode;
    supabaseClient.setPreviewMode(false);
    const calls = [];
    globalThis.fetch = async (url, opts) => {
        calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
        if (calls.length === 1) {
            return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.v2_excluir_usuario_secretaria' }), { status: 404 });
    };
    try {
        const okRes = await authService.excluirUsuario('uuid-2');
        assert.equal(okRes.success, true);
        assert.equal(calls[0].method, 'POST');
        assert.match(calls[0].url, /\/rest\/v1\/rpc\/v2_excluir_usuario_secretaria$/);
        assert.deepEqual(calls[0].body, { user_id: 'uuid-2' });

        const missingRes = await authService.excluirUsuario('uuid-3');
        assert.equal(missingRes.success, false);
        assert.equal(missingRes.missingRpc, true);
        assert.match(missingRes.error.message, /02_v2_auth_and_rls\.sql/);
        assert.equal(supabaseClient.previewMode, false);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(origPreview);
    }
});

await test('32. Experiência Mobile: #mobile-bottom-nav, #mobile-drawer-backdrop, meta tags e font-size 16px no CSS mobile', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');

    assert.match(html, /viewport-fit=cover/);
    assert.match(html, /<meta name="theme-color" content="#1E1E1E">/);
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
    assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
    assert.match(html, /id="mobile-drawer-backdrop"/);
    assert.match(html, /id="mobile-bottom-nav"/);

    assert.match(css, /@media\s*\(max-width:\s*768px\)[\s\S]*overflow-x:\s*clip/);
    assert.match(css, /\.app-shell:not\(\.landing-mode\)\s+\.landing-topbar/);
    assert.match(css, /@media\s*\(max-width:\s*768px\)[\s\S]*input,\s*select,\s*textarea[^{]*\{[^}]*font-size:\s*16px/);
    assert.match(css, /@media\s*\(max-width:\s*480px\)/);
    assert.match(css, /\.mobile-bottom-nav/);
    assert.match(css, /safe-area-inset-bottom/);

    const adminBottom = getMobileBottomNavItems(true, { id: 'adm' }, 5);
    assert.deepEqual(adminBottom.map(i => i.id), ['dashboard', 'agenda', 'requisicoes', 'moderacao', 'menu']);
    assert.equal(adminBottom.find(i => i.id === 'moderacao').badge, 5);

    const visitorBottom = getMobileBottomNavItems(false, null, 0);
    assert.deepEqual(visitorBottom.map(i => i.id), ['inicio', 'agenda', 'minhas-solicitacoes', 'auth']);

    const userBottom = getMobileBottomNavItems(false, { id: 'u1' }, 0);
    assert.deepEqual(userBottom.map(i => i.id), ['inicio', 'agenda', 'minhas-solicitacoes', 'logout']);
});

await test('33. mapLegacyEmployeeToV2, fetchLegacyEmployees read-only e importLegacyEmployeesToV2 sem duplicação', async () => {
    const doc = mapLegacyEmployeeToV2({
        id: 42,
        name: 'Prof. Carlos Silva',
        role: 'TEACHER',
        dept: 'Departamento de Música',
        email: '  Carlos.Silva@UFJF.BR ',
        phone: '2102-3355',
        siape: '1234567',
        cpf: '111.222.333-44',
        rg: 'MG-999999'
    });
    assert.equal(doc.id, 'leg-42');
    assert.equal(doc.role, 'DOCENTE');
    assert.equal(doc.department, 'Departamento de Música');
    assert.equal(doc.email, 'carlos.silva@ufjf.br');
    assert.equal(doc.registration, '1234567');
    assert.equal(doc.active, true);
    assert.equal('cpf' in doc, false);
    assert.equal('rg' in doc, false);

    assert.equal(mapLegacyEmployeeToV2({ id: 1, name: 'Ana', role: 'PROFESSOR' }).role, 'DOCENTE');
    assert.equal(mapLegacyEmployeeToV2({ id: 2, name: 'Bia', role: 'TÉCNICO' }).role, 'TAE');
    assert.equal(mapLegacyEmployeeToV2({ id: 3, name: 'Gui', role: 'tae' }).role, 'TAE');
    assert.equal(mapLegacyEmployeeToV2({ id: 4, name: 'Léo', role: 'Terceirizado', active: false }).role, 'TERCEIRIZADO');
    assert.equal(mapLegacyEmployeeToV2({ id: 4, name: 'Léo', role: 'Terceirizado', active: false }).active, false);
    assert.equal(mapLegacyEmployeeToV2({ id: 5, name: 'Caio', dept: 'DEPARTAMENTO DE MUSICA' }).department, 'Departamento de Música');

    const origFetch = globalThis.fetch;
    const origPreview = supabaseClient.previewMode;
    const origEmployees = store.state.employees;
    const origFromLegacy = store.state.employeesFromLegacy;
    const origDemo = store.state.sessionUser;
    supabaseClient.setPreviewMode(false);
    store.state.sessionUser = { id: 'adm', email: 'secretaria@ufjf.br', is_admin: true };

    let v2FailOnce = false;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
        calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
        if (url.includes('/employees?')) {
            if (calls.filter(c => c.url.includes('/employees?')).length === 1) {
                return new Response(JSON.stringify({ message: 'permission denied' }), { status: 403 });
            }
            return new Response(JSON.stringify([
                { id: 10, name: 'Maria Docente', role: 'TEACHER', email: 'maria@ufjf.br', cpf: '999.888.777-66' },
                { id: 11, name: 'João TAE', role: 'Técnico', email: 'joao@ufjf.br', dept: 'Secretaria da Graduação' },
                { id: 12, name: 'Pedro Editado', role: 'DOCENTE', email: 'pedro@ufjf.br' },
                { id: 13, name: 'Inativo V2', role: 'TAE', email: 'inativo.v2@ufjf.br' }
            ]), { status: 200 });
        }
        if (url.includes('/v2_employees?') && opts.method === 'GET') {
            if (v2FailOnce) {
                v2FailOnce = false;
                return new Response(JSON.stringify({ message: 'internal error' }), { status: 500 });
            }
            return new Response(JSON.stringify([
                { id: 'emp-1', name: 'Maria Docente', role: 'DOCENTE', email: 'MARIA@ufjf.br', active: true },
                { id: 'leg-12', name: 'Pedro Novo Nome', role: 'DOCENTE', email: 'pedro.novo@ufjf.br', active: true },
                { id: 'leg-13', name: 'Inativo V2', role: 'TAE', email: 'inativo.v2@ufjf.br', active: false }
            ]), { status: 200 });
        }
        return new Response(JSON.stringify(opts.body ? JSON.parse(opts.body) : []), { status: 200 });
    };

    try {
        // Erro em employees não ativa Preview Mode
        const errList = await store.fetchLegacyEmployees();
        assert.deepEqual(errList, []);
        assert.equal(supabaseClient.previewMode, false);

        // Leitura bem-sucedida sem CPF
        const legList = await store.fetchLegacyEmployees();
        assert.equal(legList.length, 4);
        assert.equal(legList.every(e => !('cpf' in e)), true);

        // Erro 500 ao ler v2_employees aborta importação sem sobrescrever
        v2FailOnce = true;
        const errImp = await store.importLegacyEmployeesToV2();
        assert.equal(errImp.success, false);
        assert.equal(calls.filter(c => c.method === 'POST').length, 0);

        // Importação mescla sem duplicar Maria (mesmo e-mail), Pedro (mesmo id leg-12) ou Inativo (leg-13), e insere apenas João
        const imp = await store.importLegacyEmployeesToV2();
        assert.equal(imp.success, true);
        assert.equal(imp.imported, 1);
        const postCalls = calls.filter(c => c.method === 'POST');
        assert.equal(postCalls.length, 1);
        assert.match(postCalls[0].url, /\/v2_employees\?on_conflict=id$/);
        assert.equal(postCalls[0].body.length, 1);
        assert.equal(postCalls[0].body[0].name, 'João TAE');
        assert.equal(store.state.employees.some(e => e.id === 'leg-13'), false);
        assert.equal(store.state.employeesFromLegacy, false);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(origPreview);
        store.state.employees = origEmployees;
        store.state.employeesFromLegacy = origFromLegacy;
        store.state.sessionUser = origDemo;
    }
});

await test('34. Organograma compacto sem scroll horizontal e Conselho superior à Direção', () => {
    const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
    const sql = fs.readFileSync(path.join(ROOT, 'sql', '01_v2_schema.sql'), 'utf8');
    const seedSrc = fs.readFileSync(path.join(ROOT, 'js', 'data', 'iad-organs-seed.js'), 'utf8');

    const canvasMatch = css.match(/\.organogram-canvas\s*\{[^}]*\}/);
    assert.ok(canvasMatch, '.organogram-canvas ausente');
    assert.equal(/overflow-x\s*:\s*auto/.test(canvasMatch[0]), false, '.organogram-canvas não deve usar overflow-x: auto');
    assert.equal(css.includes('min-width: 278px'), false, 'min-width: 278px antigo ainda presente no CSS');
    assert.equal(/\.org-root-section\s*\{[^}]*min-width:\s*max-content/.test(css), false, 'min-width: max-content ainda presente em .org-root-section');

    assert.match(css, /\.org-root-node-wrap\s*\{[^}]*max-width:\s*520px/);
    assert.match(css, /\.org-support-grid\s*\{[^}]*repeat\(auto-fit,\s*minmax\(260px,\s*1fr\)\)/);
    assert.match(css, /\.org-dept-grid\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(css, /@media\s*\(max-width:\s*1120px\)[\s\S]*\.org-dept-grid[\s\S]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(css, /@media\s*\(max-width:\s*768px\)[\s\S]*\.org-dept-grid[\s\S]*grid-template-columns:\s*1fr/);
    assert.match(css, /\.org-node-card\s*\{[^}]*padding:\s*10px 12px/);
    assert.match(css, /\.org-node-card\s*\{[^}]*min-width:\s*0/);
    assert.match(css, /overflow-wrap:\s*anywhere/);

    assert.ok(seedSrc.includes("'conselho-unidade'"));
    assert.ok(sql.includes("'conselho-unidade'"));
    const councilSeed = IAD_ORGANS_SEED.find(o => o.id === 'conselho-unidade');
    const direcaoSeed = IAD_ORGANS_SEED.find(o => o.id === 'direcao-iad');
    assert.equal(councilSeed.parent_id, null);
    assert.equal(direcaoSeed.parent_id, 'conselho-unidade');

    // Hidratação preserva conselho-unidade desativado caso o admin o desative manualmente
    const origOrgans = store.state.organs;
    try {
        const remoteWithDeactivatedCouncil = [
            ...IAD_ORGANS_SEED.filter(o => o.id !== 'conselho-unidade'),
            { id: 'conselho-unidade', name: 'Conselho de Unidade do IAD', organ_type: 'Conselho', parent_id: null, department: 'Direção do IAD', active: false }
        ];
        store._hydrateCollection('organs', { data: remoteWithDeactivatedCouncil, error: null }, IAD_ORGANS_SEED, 'id');
        const activeIds = flattenOrganTree(buildOrganTree(store.state.organs)).map(n => n.organ.id);
        assert.equal(activeIds.includes('conselho-unidade'), false);
    } finally {
        store.state.organs = origOrgans;
    }
});

await test('35. Painel de Gestão: substituição do atalho de Termo por + Novo Empréstimo', () => {
    assert.equal(typeof openLoanModal, 'function');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'dashboard.js'), 'utf8');
    const opsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'operations.js'), 'utf8');

    assert.equal(dashSrc.includes('dash-loan-term'), false);
    assert.equal(dashSrc.includes('data-dash-term'), false);
    assert.equal(dashSrc.includes('openLoanTermModal'), false);
    assert.match(dashSrc, /id="dash-new-loan"/);
    assert.match(dashSrc, /openLoanModal\s*\(/);
    assert.match(opsSrc, /export function openLoanModal/);
    assert.match(opsSrc, /export function openLoanTermModal/);
});

await test('36. Consultas enxuta (3 abas) + Organograma IAD e Servidores movidos para Secretaria', () => {
    assert.equal(typeof renderOrganogramView, 'function');
    assert.equal(typeof renderEmployeesView, 'function');

    const hubsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'hubs.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    const acadSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'academic-people.js'), 'utf8');

    const consultasBody = hubsSrc.slice(hubsSrc.indexOf('export function renderConsultasHub'), hubsSrc.indexOf('function renderBatchEmailsView'));
    assert.match(consultasBody, /id:\s*'salas-chaves',\s*label:\s*'Salas do IAD'/);
    assert.match(consultasBody, /id:\s*'catalogo',\s*label:\s*'Catálogo Telefônico UFJF'/);
    assert.match(consultasBody, /id:\s*'emails',\s*label:\s*'E-mails em Lote'/);
    assert.equal(consultasBody.includes('orgaos-pessoas'), false);
    assert.equal(consultasBody.includes('servidores'), false);
    assert.match(consultasBody, /consultasTab\s*=\s*'salas-chaves'/);

    const secretariaBody = hubsSrc.slice(hubsSrc.indexOf('export function renderSecretariaHub'));
    assert.match(secretariaBody, /id:\s*'orgaos-pessoas',\s*label:\s*'Organograma IAD'/);
    assert.match(secretariaBody, /id:\s*'servidores',\s*label:\s*'Servidores'/);
    assert.match(secretariaBody, /renderOrganogramView\s*\(\s*body,\s*\{\s*onNavigate:\s*options\.onNavigate\s*\}\s*\)/);
    assert.match(secretariaBody, /renderEmployeesView/);

    assert.match(appSrc, /'orgaos-pessoas':\s*'secretaria'/);
    assert.match(appSrc, /servidores:\s*'secretaria'/);
    assert.match(appSrc, /case\s*'orgaos-pessoas':\s*renderSecretariaHub/);
    assert.match(appSrc, /case\s*'servidores':\s*renderSecretariaHub/);
    assert.match(appSrc, /label:\s*'Organograma IAD',\s*group:\s*'Secretaria'/);
    assert.match(appSrc, /label:\s*'Servidores',\s*group:\s*'Secretaria'/);

    assert.match(acadSrc, /btn-sync-legacy-emp/);
    assert.match(acadSrc, /employeesFromLegacy/);
    assert.match(acadSrc, /id="em-reg"/);
});

await test('37. Moderação: RPC POST-only v2_resetar_senha_usuario, generateTemporaryPassword e UI de reset sem vazar senha no log', async () => {
    const rlsSql = fs.readFileSync(path.join(ROOT, 'sql', '02_v2_auth_and_rls.sql'), 'utf8');
    assert.match(rlsSql, /CREATE OR REPLACE FUNCTION public\.v2_resetar_senha_usuario\s*\(user_id UUID,\s*nova_senha_hash TEXT\)/);
    assert.match(rlsSql, /SET search_path = public/);
    assert.match(rlsSql, /GRANT EXECUTE ON FUNCTION public\.v2_resetar_senha_usuario\(UUID,\s*TEXT\) TO anon, authenticated;/);

    const modSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'moderation.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
    assert.match(modSrc, /data-reset-pwd="/);
    assert.match(modSrc, /openResetPasswordModal/);
    assert.match(modSrc, /MOD_RESET_PASSWORD/);
    assert.match(appSrc, /id="btn-change-own-pwd"/);
    assert.match(appSrc, /alterarPropriaSenha/);

    const tmp1 = generateTemporaryPassword();
    const tmp2 = generateTemporaryPassword();
    assert.ok(tmp1.length >= 8 && /^IAD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(tmp1), `Formato inesperado: ${tmp1}`);
    assert.notEqual(tmp1, tmp2);

    const badRes = await authService.resetarSenhaUsuario('u-1', '123');
    assert.equal(badRes.success, false);

    const origFetch = globalThis.fetch;
    const origPreview = supabaseClient.previewMode;
    supabaseClient.setPreviewMode(false);

    const calls = [];
    let simulateMissing = false;
    globalThis.fetch = async (url, opts) => {
        calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
        if (simulateMissing) {
            return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.v2_resetar_senha_usuario' }), { status: 404 });
        }
        return new Response(null, { status: 204 });
    };

    try {
        const expectedHash = await hashSenhaSHA256('IAD-TEST-99');
        const okRes = await authService.resetarSenhaUsuario('uuid-user-9', 'IAD-TEST-99');
        assert.equal(okRes.success, true);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].method, 'POST');
        assert.match(calls[0].url, /\/rest\/v1\/rpc\/v2_resetar_senha_usuario$/);
        assert.deepEqual(calls[0].body, {
            user_id: 'uuid-user-9',
            nova_senha_hash: expectedHash
        });
        assert.equal(supabaseClient.previewMode, false);

        simulateMissing = true;
        const missRes = await authService.resetarSenhaUsuario('uuid-user-9', 'IAD-TEST-99');
        assert.equal(missRes.success, false);
        assert.equal(missRes.missingRpc, true);
        assert.equal(supabaseClient.previewMode, false);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(origPreview);
    }
});

await test('38. Remoção de "Responsável da Secretaria" dos modais e autopreenchimento via store.getLoggedUserName()', () => {
    const origUser = store.state.sessionUser;
    try {
        store.state.sessionUser = null;
        assert.equal(store.getLoggedUserName(), 'Secretaria');

        store.state.sessionUser = { nome: '   ', email: 'felipe@ufjf.br' };
        assert.equal(store.getLoggedUserName(), 'felipe@ufjf.br');

        store.state.sessionUser = { name: 'Ana Maria', email: 'ana@ufjf.br' };
        assert.equal(store.getLoggedUserName(), 'Ana Maria');

        store.state.sessionUser = { nome: 'Felipe Silva', name: 'Outro', email: 'felipe@ufjf.br' };
        assert.equal(store.getLoggedUserName(), 'Felipe Silva');

        const opsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'operations.js'), 'utf8');
        const meetSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'meetings.js'), 'utf8');
        const modSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'moderation.js'), 'utf8');
        const agendaSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'agenda.js'), 'utf8');

        assert.equal(opsSrc.includes('id="ln-sec"'), false, '#ln-sec não deve existir em openLoanModal');
        assert.equal(opsSrc.includes('id="lt-sec"'), false, '#lt-sec não deve existir em openLoanTermModal');
        assert.equal(meetSrc.includes('id="ata-secretary"'), false, '#ata-secretary não deve existir em renderAtaStage');

        assert.match(opsSrc, /resp_sec_out:\s*existing\?\.resp_sec_out\s*\|\|\s*store\.getLoggedUserName\(\)/);
        assert.match(opsSrc, /prefillLoan\?\.resp_sec_out\s*\|\|\s*store\.getLoggedUserName\(\)/);
        assert.match(opsSrc, /responsible_sec:\s*existing\?\.responsible_sec\s*\|\|\s*store\.getLoggedUserName\(\)/);
        assert.equal(modSrc.includes("sessionUser?.nome || 'Secretaria'"), false);
        assert.equal(agendaSrc.includes("sessionUser?.nome || 'Secretaria'"), false);
        assert.match(meetSrc, /lastAutoSecretaryName/);

        const textsEmpty = buildMeetingTexts({
            organ_ids: ['dept-musica'],
            meeting_date: '2026-09-23',
            start_time: '14:00',
            end_time: '16:00',
            secretary_name: ''
        }, IAD_ORGANS_SEED, { city: 'Juiz de Fora' });
        assert.match(textsEmpty.ataClosing, /eu, Felipe Silva, lavrei a presente ata/);

        const textsPlaceholder = buildMeetingTexts({
            organ_ids: ['dept-musica'],
            meeting_date: '2026-09-23',
            start_time: '14:00',
            end_time: '16:00',
            secretary_name: 'Secretário(a)'
        }, IAD_ORGANS_SEED, { city: 'Juiz de Fora' });
        assert.match(textsPlaceholder.ataClosing, /eu, Felipe Silva, lavrei a presente ata/);
    } finally {
        store.state.sessionUser = origUser;
    }
});

await test('39. Painel de Gestão: classifyClassDepartmentGroup e distinção visual entre Música e Artes', () => {
    assert.equal(classifyClassDepartmentGroup({ department: 'Departamento de Música' }), 'Música');
    assert.equal(classifyClassDepartmentGroup({ department: 'DMU' }), 'Música');
    assert.equal(classifyClassDepartmentGroup({ course: 'Licenciatura em Música' }), 'Música');
    assert.equal(classifyClassDepartmentGroup({ department: '', room_code: 'E05' }), 'Música');
    assert.equal(classifyClassDepartmentGroup({ department: '  ', room_code: 'e12' }), 'Música');

    assert.equal(classifyClassDepartmentGroup({ department: 'Departamento de Artes e Design', room_code: 'E05' }), 'Artes');
    assert.equal(classifyClassDepartmentGroup({ department: 'Departamento de Artes Visuais' }), 'Artes');
    assert.equal(classifyClassDepartmentGroup({ department: 'Artes' }), 'Artes');
    assert.equal(classifyClassDepartmentGroup({ department: '', room_code: 'A01' }), 'Artes');
    assert.equal(classifyClassDepartmentGroup(null), 'Artes');

    const dashSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'dashboard.js'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');

    assert.match(dashSrc, /id="chk-show-past-classes"/);
    assert.match(dashSrc, /id="btn-toggle-classes"/);
    assert.match(dashSrc, /badge-area-musica/);
    assert.match(dashSrc, /badge-area-artes/);
    assert.match(dashSrc, /data-cls-dept="ALL"/);
    assert.match(dashSrc, /data-cls-dept="Música"/);
    assert.match(dashSrc, /data-cls-dept="Artes"/);
    assert.match(dashSrc, /classes-dept-musica/);
    assert.match(dashSrc, /classes-dept-artes/);

    assert.match(cssSrc, /\.classes-dept-musica\s*\{[^}]*#FDB913/i);
    assert.match(cssSrc, /\.classes-dept-artes\s*\{[^}]*#F15A22/i);
});

await test('40. Contratos: mapLegacyContractToV2, fetchLegacyContracts read-only, loadAllAdminData e importLegacyContractsToV2', async () => {
    const ctIso = mapLegacyContractToV2({
        id: 15,
        company: '  Empresa Limpeza Alfa ',
        email: '  Contato@Alfa.com.br ',
        number: ' 012/2025 ',
        validity: '2026-11-30T12:00:00Z',
        type: 'G',
        responsible: 'João',
        alternate: 'Maria',
        process: '23071.011690/2023-99',
        notes: 'Contrato mensal'
    });
    assert.equal(ctIso.id, 'leg-ct-15');
    assert.equal(ctIso.company, 'Empresa Limpeza Alfa');
    assert.equal(ctIso.email, 'contato@alfa.com.br');
    assert.equal(ctIso.number, '012/2025');
    assert.equal(ctIso.validity_date, '2026-11-30');
    assert.equal(ctIso.type, 'G');
    assert.equal(ctIso.process_sei, '23071.011690/2023-99');
    assert.equal(ctIso.active, true);

    assert.equal(mapLegacyContractToV2({ id: 'leg-ct-99', company: 'B', validity: '25/12/2026', type: 'S' }).validity_date, '2026-12-25');
    assert.equal(mapLegacyContractToV2({ id: 'leg-ct-99', company: 'B', validity: '5/1/2027', type: 'S' }).validity_date, '2027-01-05');
    assert.equal(mapLegacyContractToV2({ id: 'leg-ct-99', company: 'B', validity: '25/12/2026', type: 'S' }).id, 'leg-ct-99');
    assert.equal(mapLegacyContractToV2({ id: 2, company: 'C', validity: 'invalida', type: 'X' }).validity_date, null);
    assert.equal(mapLegacyContractToV2({ id: 2, company: 'C', validity: 'invalida', type: 'X' }).type, 'F');
    assert.equal(mapLegacyContractToV2({ id: 3, company: 'D', active: false }).active, false);

    const origFetch = globalThis.fetch;
    const origPreview = supabaseClient.previewMode;
    const origContracts = store.state.contracts;
    const origFromLegacy = store.state.contractsFromLegacy;
    const origSession = store.state.sessionUser;
    supabaseClient.setPreviewMode(false);
    store.state.sessionUser = { id: 'adm', email: 'secretaria@ufjf.br', is_admin: true };

    let contractsFailOnce = true;
    let v2ContractsFailOnce = false;
    let v2EmptyOnAdminLoad = false;
    const calls = [];

    globalThis.fetch = async (url, opts) => {
        const method = opts?.method || 'GET';
        calls.push({ url, method, body: opts?.body ? JSON.parse(opts.body) : null });

        if (url.includes('/contracts?')) {
            if (contractsFailOnce) {
                contractsFailOnce = false;
                return new Response(JSON.stringify({ message: 'permission denied' }), { status: 403 });
            }
            return new Response(JSON.stringify([
                { id: 10, company: 'Alfa Serviços', number: '01/2025', validity: '2026-12-10', type: 'F' },
                { id: 11, company: 'Beta Segurança', number: '02/2025', validity: '15/01/2027', type: 'S' },
                { id: 12, company: 'Gama Manutenção', number: '03/2025', validity: '2027-02-01', type: 'G' },
                { id: 13, company: 'Delta Inativo V2', number: '04/2025', validity: '2027-03-01', type: 'F' },
                { id: 14, company: 'STARK TECNOLOGIA E FACILITIES LTDA', number: '44/2025', validity: null, type: 'F' },
                { id: 15, company: 'STARK TECNOLOGIA E FACILITIES LTDA', number: '29/2023', validity: '2027-07-01', type: 'F' }
            ]), { status: 200 });
        }

        if (url.includes('/v2_contracts?') && method === 'GET') {
            if (v2EmptyOnAdminLoad) {
                return new Response(JSON.stringify([]), { status: 200 });
            }
            if (v2ContractsFailOnce) {
                v2ContractsFailOnce = false;
                return new Response(JSON.stringify({ message: 'internal error' }), { status: 500 });
            }
            return new Response(JSON.stringify([
                { id: 'ct-1', company: 'ALFA SERVICOS', number: '', validity_date: '2026-12-10', type: 'F', active: true },
                { id: 'ct-2', company: 'Outra Empresa', number: ' 02 / 2025 ', validity_date: '2027-01-15', type: 'S', active: true },
                { id: 'leg-ct-13', company: 'Delta Inativo V2', number: '04/2025', validity_date: '2027-03-01', type: 'F', active: false }
            ]), { status: 200 });
        }

        if (url.includes('/v2_contracts') && method === 'POST') {
            return new Response(JSON.stringify(opts.body ? JSON.parse(opts.body) : []), { status: 200 });
        }

        return new Response(JSON.stringify([]), { status: 200 });
    };

    try {
        // Erro em contracts (v1) não ativa Preview Mode
        const errList = await store.fetchLegacyContracts();
        assert.deepEqual(errList, []);
        assert.equal(supabaseClient.previewMode, false);

        // Leitura bem-sucedida de contracts (v1)
        const legList = await store.fetchLegacyContracts();
        assert.equal(legList.length, 6);

        // Erro 500 ao ler v2_contracts aborta importação sem enviar POST
        v2ContractsFailOnce = true;
        const errImp = await store.importLegacyContractsToV2();
        assert.equal(errImp.success, false);
        assert.equal(calls.filter(c => c.method === 'POST').length, 0);

        // Importação mescla sem duplicar Alfa (sem número), Beta (02/2025) ou Delta (leg-ct-13 inativo),
        // e preserva AMBOS os contratos distintos da Stark (44/2025 e 29/2023) + Gama (03/2025)
        const imp = await store.importLegacyContractsToV2();
        assert.equal(imp.success, true);
        assert.equal(imp.imported, 3);
        const postCalls = calls.filter(c => c.method === 'POST');
        assert.equal(postCalls.length, 1);
        assert.match(postCalls[0].url, /\/v2_contracts\?on_conflict=id$/);
        assert.equal(postCalls[0].body.length, 3);
        assert.equal(postCalls[0].body.some(c => c.company === 'Gama Manutenção'), true);
        assert.equal(postCalls[0].body.filter(c => c.company === 'STARK TECNOLOGIA E FACILITIES LTDA').length, 2);
        assert.equal(store.state.contracts.some(c => c.id === 'leg-ct-13'), false);
        assert.equal(store.state.contractsFromLegacy, false);

        // loadAllAdminData faz fallback automático para public.contracts quando v2_contracts está vazia
        v2EmptyOnAdminLoad = true;
        await store.loadAllAdminData();
        assert.equal(store.state.contractsFromLegacy, true);
        assert.equal(store.state.contracts.length, 6);
    } finally {
        globalThis.fetch = origFetch;
        supabaseClient.setPreviewMode(origPreview);
        store.state.contracts = origContracts;
        store.state.contractsFromLegacy = origFromLegacy;
        store.state.sessionUser = origSession;
    }

    const opsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'operations.js'), 'utf8');
    assert.match(opsSrc, /id="btn-sync-legacy-contracts"/);
    assert.match(opsSrc, /contractsFromLegacy/);
    assert.match(opsSrc, /Salvar na Base v2/);
    assert.match(opsSrc, /if\s*\(!syncRes\.success\)/);
});

await test('41. Calendário Acadêmico 2027 (CONGRAD 396/2026) e grade de ferramentas com ícones na aba Secretaria', () => {
    assert.equal(ACADEMIC_CALENDAR_2027.year, 2027);
    assert.match(ACADEMIC_CALENDAR_2027.resolution, /396\/2026/);
    assert.equal(
        ACADEMIC_CALENDAR_2027.pdfUrl,
        'https://www2.ufjf.br/cdara/wp-content/uploads/sites/82/2026/11/resolu%C3%A7%C3%A3o-congrad-1.pdf'
    );
    assert.equal(ACADEMIC_CALENDAR_2027.semesters.length, 2);
    assert.equal(ACADEMIC_CALENDAR_2027.semesters[0].period, '15/03 a 17/07/2027');
    assert.equal(ACADEMIC_CALENDAR_2027.semesters[0].letivos, 100);
    assert.equal(ACADEMIC_CALENDAR_2027.semesters[1].period, '16/08 a 18/12/2027');
    assert.equal(ACADEMIC_CALENDAR_2027.semesters[1].letivos, 100);
    assert.equal(ACADEMIC_CALENDAR_2027.items.length, 60);

    const marcos = ACADEMIC_CALENDAR_2027.items.filter(i => i.category === 'marco').map(i => i.date);
    assert.deepEqual(marcos, ['15/03/2027', '17/07/2027', '16/08/2027', '18/12/2027']);

    const feriados = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, { filter: 'feriados' });
    assert.ok(feriados.length === 13 && feriados.every(i => i.category === 'feriado'));
    const sem1 = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, { filter: 'sem1' });
    const sem2 = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, { filter: 'sem2' });
    assert.equal(sem1.length + sem2.length, 60);
    const adminItems = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, { filter: 'admin' });
    assert.ok(adminItems.length === 22 && adminItems.every(i => i.category === 'admin'));
    const trancamentos = filterAcademicCalendarItems(ACADEMIC_CALENDAR_2027.items, { search: 'trancamento' });
    assert.equal(trancamentos.length, 2);

    assert.equal(getAllowedRoutesSet(true).has('calendario-2027'), true);

    const hubsSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'hubs.js'), 'utf8');
    assert.match(hubsSrc, /secretaria-tools-grid/);
    assert.match(hubsSrc, /secretaria-tool-btn/);
    assert.match(hubsSrc, /id:\s*'calendario-2027',\s*label:\s*'Calendário Acadêmico 2027'/);
    assert.match(hubsSrc, /renderAcademicCalendar2027\(body\)/);
});

await test('42. Visual mais clean e notificações lidas ocultam o ícone do sino até nova alteração', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'js', 'modules', 'dashboard.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');

    assert.equal(html.includes('Versão 2.0'), false);
    assert.equal(html.includes('Secretaria Virtual IAD 2.0'), false);
    assert.match(html, /id="bell-wrap"[^>]*\bhidden\b/);
    assert.equal(dashSrc.includes('Visão operacional de hoje'), false);

    // Assinaturas determinísticas em computeNotifications()
    const origIsAdmin = store.state.isAdmin;
    const origUser = store.state.sessionUser;
    const origContracts = store.state.contracts;
    const origBookings = store.state.bookings;
    const origReqs = store.state.requisitions;
    const origLoans = store.state.loans;
    const origInv = store.state.inventory;
    const origNotes = store.state.notes;
    const origPending = store.state.pendingUsers;

    try {
        store.state.isAdmin = true;
        store.state.sessionUser = { email: 'admin@ufjf.br' };
        store.state.pendingUsers = [];
        store.state.requisitions = [];
        store.state.loans = [];
        store.state.inventory = [];
        store.state.notes = [];
        store.state.bookings = [{ id: 'bk-1', status: 'pendente' }];
        const soon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        store.state.contracts = [{ id: 'ct-1', company: 'Empresa A', validity_date: soon, active: true }];

        const notifs = store.computeNotifications();
        assert.ok(notifs.length >= 2);
        assert.ok(notifs.every(n => typeof n.signature === 'string' && n.signature.length > 0));

        const fakeMap = new Map();
        const fakeStorage = {
            getItem: k => fakeMap.get(k) ?? null,
            setItem: (k, v) => fakeMap.set(k, String(v))
        };
        const userA = { email: 'felipe@ufjf.br' };
        const userB = { email: 'colega@ufjf.br' };

        assert.equal(getUnreadNotifications(notifs, userA, fakeStorage).length, notifs.length);
        markNotificationsRead(notifs, userA, fakeStorage);
        assert.deepEqual(getUnreadNotifications(notifs, userA, fakeStorage), []);
        assert.equal(getUnreadNotifications(notifs, userB, fakeStorage).length, notifs.length);

        // Nova reserva pendente muda a signature e reexibe a notificação para userA
        store.state.bookings = [
            { id: 'bk-1', status: 'pendente' },
            { id: 'bk-2', status: 'pendente' }
        ];
        const updatedNotifs = store.computeNotifications();
        const unreadAfterNew = getUnreadNotifications(updatedNotifs, userA, fakeStorage);
        assert.equal(unreadAfterNew.length, 1);
        assert.equal(unreadAfterNew[0].id, 'notif-bookings');
    } finally {
        store.state.isAdmin = origIsAdmin;
        store.state.sessionUser = origUser;
        store.state.contracts = origContracts;
        store.state.bookings = origBookings;
        store.state.requisitions = origReqs;
        store.state.loans = origLoans;
        store.state.inventory = origInv;
        store.state.notes = origNotes;
        store.state.pendingUsers = origPending;
    }

    assert.match(appSrc, /getUnreadNotifications/);
    assert.match(appSrc, /markNotificationsRead/);
    assert.match(appSrc, /function closeBellPopover/);
    assert.match(appSrc, /bellWrap\.classList\.toggle\('hidden',\s*unread\.length === 0 && !popoverOpen\)/);
});

console.log(`\nConcluído: ${passed} suíte(s) executada(s) com 100% de sucesso!`);
