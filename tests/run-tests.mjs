import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ROOMS_SEED } from '../js/data/rooms-seed.js';
import { IAD_ORGANS_SEED } from '../js/data/iad-organs-seed.js';
import { PROINFRA_SECTORS } from '../js/data/proinfra-sectors-seed.js';
import { PHONE_CATALOG_SEED } from '../js/data/phone-catalog-seed.js';
import { authService, createDemoUser, hashSenhaSHA256, isLocalDemoEnabled, isSecretariaAdmin } from '../js/services/auth-service.js';
import { supabaseClient } from '../js/services/supabase-client.js';
import { store } from '../js/services/store.js';
import {
    buildICSContent,
    checkBookingConflicts,
    computeFreeSlotsForDate,
    resolveGoogleCalendarInfo,
    timesOverlap
} from '../js/services/calendar-sync.js';
import { buildMeetingTexts } from '../js/modules/meetings.js';
import { parseCSVGrade } from '../js/modules/agenda.js';
import { buildCleanSEIHtml } from '../js/services/docx-export.js';
import { dateToExtendedPT, numberToTextPT, timeToExtendedPT } from '../js/utils/date-extended.js';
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

await test('8. Detecção de conflitos, exceções de aula, feriados, vagas, 4 calendários e .ICS', () => {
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

    // Busca de vagas
    const slots = computeFreeSlotsForDate('2026-08-10', state, 'C05');
    assert.equal(slots.length, 1);
    assert.deepEqual(slots[0].free, [
        { start: '07:00', end: '08:00' },
        { start: '12:00', end: '22:30' }
    ]);

    // Roteamento dos 4 calendários Google Agenda
    assert.equal(resolveGoogleCalendarInfo({ room_code: 'F05', event_category: 'espaco_especial' }, ROOMS_SEED).key, 'especiais');
    assert.equal(resolveGoogleCalendarInfo({ room_code: 'A01', event_category: 'reuniao_orgao' }, ROOMS_SEED).key, 'reunioes');
    assert.equal(resolveGoogleCalendarInfo({ room_code: 'A01', event_category: 'reserva_pontual' }, ROOMS_SEED).key, 'reservas');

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

console.log(`\nConcluído: ${passed} suíte(s) executada(s) com 100% de sucesso!`);
