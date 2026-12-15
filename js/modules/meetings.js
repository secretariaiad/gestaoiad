/**
 * Módulo Unificado de Reuniões: Etapa 1 (Convocação) → Etapa 2 (Ata)
 * - Suporte a Reuniões Unificadas (1 ou múltiplos órgãos do IAD)
 * - Pautas com número de Processo SEI (23071.xxxxxx/xxxx-xx)
 * - Rascunho de e-mail com destinatários filtrados de v2_employees
 * - Integração direta com Agenda Multi-Salas (Calendário Órgãos/Eventos)
 * - Lista de presença sem bugs (Docentes / TAEs / Representação Discente / Ausências Justificadas)
 * - Datas e horários por extenso (qualquer ano) + Atalhos de deliberação
 * - Exportação .docx + Copiar HTML limpo para o SEI
 */

import { store } from '../services/store.js';
import { checkBookingConflicts, triggerGoogleCalendarSync } from '../services/calendar-sync.js';
import { copyCleanSEIHtml, exportMeetingDocx } from '../services/docx-export.js';
import { dateToExtendedPT, timeToExtendedPT } from '../utils/date-extended.js';
import { buildConvocationEmailLinks, getOrganMeta, resolveOrganRecipients } from '../utils/organs-tree.js';
import { escapeHTML, formatDateBR, generateId, getLocalISODate, normalizeStr, showToast } from '../utils/dom.js';

let lastAutoHeadName = '';
let lastAutoSecretaryName = '';
let seededOrganKey = '';
let attendanceDirty = false;
let lastAutoStudents = [];
let draft = createEmptyMeeting();
let activeStage = 'convocacao'; // 'convocacao' | 'ata'

function getOrganSelectionKey(organIds = draft.organ_ids) {
    return (Array.isArray(organIds) ? organIds : []).slice().sort().join(',');
}

function createEmptyMeeting() {
    lastAutoHeadName = '';
    lastAutoSecretaryName = '';
    seededOrganKey = '';
    attendanceDirty = false;
    lastAutoStudents = [];
    const secName = store.state.sessionUser ? store.getLoggedUserName() : '';
    lastAutoSecretaryName = secName;
    return {
        id: '',
        stage: 'convocacao',
        organ_ids: [],
        is_unified: false,
        title: '',
        meeting_date: getLocalISODate(),
        start_time: '14:00',
        end_time: '16:00',
        room_code: 'J03',
        convoker_name: '',
        convoker_role: 'Coordenador(a) de Curso',
        convoker_gender: 'N',
        pautas: [{ numero: 1, titulo: '', sei: '' }],
        deliberations: '',
        attendance: [],
        students: [],
        secretary_name: secName,
        booking_id: '',
        status: 'rascunho'
    };
}

function ensureDraftSecretaryName() {
    const cur = String(draft.secretary_name || '').trim();
    if (!cur || cur === 'Secretário(a)' || (!draft.id && cur === lastAutoSecretaryName)) {
        const nextSec = store.getLoggedUserName();
        draft.secretary_name = nextSec;
        lastAutoSecretaryName = nextSec;
    }
}

export function applyPreselectedOrgan(organId) {
    if (!organId) return false;
    const organ = (store.state.organs || []).find(o => o.id === organId && o.active !== false);
    if (!organ) return false;
    const meta = getOrganMeta(organId, store.state.settings);
    draft = createEmptyMeeting();
    activeStage = 'convocacao';
    draft.organ_ids = [organId];
    draft.is_unified = false;
    draft.title = getOrgansLabel([organId]);
    draft.convoker_name = meta.head_name || '';
    draft.convoker_role = organ.head_role || 'Coordenador(a) de Curso';
    draft.convoker_gender = meta.head_gender || 'N';
    lastAutoHeadName = draft.convoker_name;
    return true;
}

export function renderMeetings(container, options = {}) {
    if (options?.preselectOrganId) {
        applyPreselectedOrgan(options.preselectOrganId);
        options.preselectOrganId = null;
    }
    ensureDraftSecretaryName();
    const s = store.state;
    const savedList = (s.meetings || [])
        .filter(m => m.status !== 'arquivada')
        .slice()
        .sort((a, b) => (b.meeting_date || '').localeCompare(a.meeting_date || ''));

    container.innerHTML = `
        <div class="view-header">
            <div>
                <span class="eyebrow-tag"><i class="fa-solid fa-file-signature"></i> Fluxo Oficial IAD / SEI</span>
                <h1>Reuniões: Convocações & Atas</h1>
                <p class="subtitle">Padronize convocações de órgãos individuais ou reuniões unificadas e converta em Ata com 1 clique.</p>
            </div>
            <div class="header-actions">
                <button class="btn btn-secondary" id="meet-new-btn"><i class="fa-solid fa-plus"></i> Nova Reunião</button>
            </div>
        </div>

        <div class="tabs-bar mb-lg">
            <button class="tab-pill ${activeStage === 'convocacao' ? 'active' : ''}" data-meet-stage="convocacao">
                <i class="fa-solid fa-envelope-open-text"></i> Etapa 1: Convocação & Pautas
            </button>
            <button class="tab-pill ${activeStage === 'ata' ? 'active' : ''}" data-meet-stage="ata">
                <i class="fa-solid fa-scroll"></i> Etapa 2: Lavratura de Ata (${draft.is_unified ? 'Unificada' : 'Ordinária'})
            </button>
        </div>

        <div id="meeting-stage-body" class="mb-lg"></div>

        <div class="card">
            <div class="card-header">
                <h3><i class="fa-solid fa-folder-open"></i> Reuniões, Convocações e Atas Salvas (${savedList.length})</h3>
            </div>
            <div class="card-body">
                ${savedList.length === 0 ? '<p class="empty-muted">Nenhuma convocação ou ata salva ainda.</p>' : `
                <div class="table-wrap"><table class="data-table">
                    <thead><tr><th>Data</th><th>Órgãos / Título</th><th>Etapa</th><th>Sala</th><th>Ações</th></tr></thead>
                    <tbody>
                        ${savedList.map(m => `
                            <tr>
                                <td class="nowrap"><strong>${formatDateBR(m.meeting_date)}</strong><div class="text-xs text-muted">${escapeHTML(m.start_time)}</div></td>
                                <td><strong>${escapeHTML(m.title || getOrgansLabel(m.organ_ids))}</strong>${m.is_unified ? ' <span class="badge badge-amber">Unificada</span>' : ''}</td>
                                <td><span class="badge ${m.stage === 'ata' ? 'badge-success' : 'badge-orange'}">${m.stage === 'ata' ? 'Ata' : 'Convocação'}</span></td>
                                <td>${escapeHTML(m.room_code || '—')}</td>
                                <td class="nowrap">
                                    <button class="btn btn-xs btn-secondary" data-load-meet="${escapeHTML(m.id)}">Abrir</button>
                                    <button class="btn-icon text-danger" data-del-meet="${escapeHTML(m.id)}" title="Excluir"><i class="fa-solid fa-trash"></i></button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>`}
            </div>
        </div>
    `;

    container.querySelector('#meet-new-btn')?.addEventListener('click', () => {
        draft = createEmptyMeeting();
        activeStage = 'convocacao';
        renderMeetings(container);
    });

    container.querySelectorAll('[data-meet-stage]').forEach(btn => {
        btn.addEventListener('click', () => {
            syncCurrentStageInputs(container);
            activeStage = btn.dataset.meetStage;
            if (activeStage === 'ata' && shouldReseedAttendance()) {
                seedAttendanceFromOrgans();
            }
            renderMeetings(container);
        });
    });

    container.querySelectorAll('[data-load-meet]').forEach(btn => {
        btn.addEventListener('click', () => {
            const found = (s.meetings || []).find(x => x.id === btn.dataset.loadMeet);
            if (found) {
                draft = structuredClone(found);
                activeStage = found.stage || 'convocacao';
                lastAutoHeadName = '';
                lastAutoSecretaryName = '';
                seededOrganKey = getOrganSelectionKey(draft.organ_ids);
                attendanceDirty = Boolean(draft.attendance && draft.attendance.length > 0);
                lastAutoStudents = [];
                renderMeetings(container);
            }
        });
    });

    container.querySelectorAll('[data-del-meet]').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('Remover esta reunião salva?')) return;
            await store.softDeleteRecord('v2_meetings', 'meetings', btn.dataset.delMeet, {
                status: 'arquivada',
                updated_at: new Date().toISOString()
            }, 'id', true);
            showToast('Reunião removida.', 'info');
            renderMeetings(container);
        });
    });

    const stageBody = container.querySelector('#meeting-stage-body');
    if (activeStage === 'convocacao') {
        renderConvocacaoStage(stageBody, () => renderMeetings(container));
    } else {
        renderAtaStage(stageBody, () => renderMeetings(container));
    }
}

export function getOrgansNamesText(organIds = [], organs = store.state.organs || []) {
    const names = organIds
        .map(id => organs.find(o => o.id === id)?.name)
        .filter(Boolean);
    if (names.length === 0) return 'Órgão não selecionado';
    return names.join(' + ');
}

function getOrgansLabel(organIds = []) {
    const text = getOrgansNamesText(organIds);
    if (organIds.length > 1) return `Reunião Unificada (${text})`;
    return text;
}

function shouldReseedAttendance() {
    if (!draft.attendance || draft.attendance.length === 0) return true;
    return !draft.id && !attendanceDirty && seededOrganKey !== getOrganSelectionKey(draft.organ_ids);
}

export function seedAttendanceFromOrgans() {
    const currentKey = getOrganSelectionKey(draft.organ_ids);
    if (lastAutoStudents.length > 0) {
        const autoNorms = new Set(lastAutoStudents.map(s => normalizeStr(s)));
        draft.students = (draft.students || []).filter(s => !autoNorms.has(normalizeStr(s)));
        lastAutoStudents = [];
    }

    const { members } = resolveOrganRecipients(draft.organ_ids, store.state);
    if (members.length > 0) {
        const docAndTae = members.filter(m => m.category === 'DOCENTE' || m.category === 'TAE');
        const discentes = members.filter(m => m.category === 'DISCENTE');

        draft.attendance = docAndTae.map(m => ({
            name: m.name,
            category: m.category,
            present: true,
            justified: false
        }));

        const existingStudents = new Set((draft.students || []).map(s => normalizeStr(s)));
        const toAdd = discentes
            .map(d => d.name)
            .filter(name => name && !existingStudents.has(normalizeStr(name)));
        if (toAdd.length > 0) {
            draft.students = [...(draft.students || []), ...toAdd];
            lastAutoStudents = [...toAdd];
        }
        seededOrganKey = currentKey;
        return;
    }

    const selectedOrgans = (store.state.organs || []).filter(o => (draft.organ_ids || []).includes(o.id));
    const depts = new Set(selectedOrgans.map(o => normalizeStr(o.department)));
    const employees = (store.state.employees || []).filter(e => e.active !== false);

    const docList = employees.filter(e => {
        const isDoc = normalizeStr(e.role) === 'docente';
        if (!isDoc) return false;
        if (depts.size === 0) return true;
        return depts.has(normalizeStr(e.department)) || selectedOrgans.some(o => o.id === e.organ_id);
    });

    const taeList = employees.filter(e => {
        const r = normalizeStr(e.role);
        return r === 'tae' || r.includes('tecnico');
    });

    draft.attendance = [
        ...docList.map(d => ({ name: d.name, category: 'DOCENTE', present: true, justified: false })),
        ...taeList.map(t => ({ name: t.name, category: 'TAE', present: false, justified: false }))
    ];
    seededOrganKey = currentKey;
}

function renderConvocacaoStage(target, onRefresh) {
    const s = store.state;
    const organs = (s.organs || []).filter(o => o && o.active !== false);
    const reservableRooms = (s.rooms || []).filter(r => r.active !== false && r.reservavel !== false);

    const recipients = resolveOrganRecipients(draft.organ_ids, store.state);
    const ccMembersPreview = recipients.members.filter(m =>
        m.email && recipients.ccEmails.some(cc => cc.toLowerCase() === m.email.toLowerCase())
    );

    const convocacaoText = buildConvocacaoText();

    target.innerHTML = `
        <div class="meetings-grid">
            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-sitemap"></i> 1. Dados da Convocação</h3>
                    ${draft.is_unified ? '<span class="badge badge-amber">Reunião Unificada Ativa</span>' : ''}
                </div>
                <div class="card-body form-stack">
                    <div class="form-group">
                        <label>Órgão(s) Convocado(s) * <small class="text-muted">(marque 2 ou mais para Reunião Unificada)</small></label>
                        <div class="organ-chips-box">
                            ${organs.map(o => {
                                const checked = draft.organ_ids.includes(o.id);
                                return `
                                    <label class="organ-chip ${checked ? 'selected' : ''}">
                                        <input type="checkbox" value="${escapeHTML(o.id)}" class="conv-organ-cb" ${checked ? 'checked' : ''}>
                                        <span>${escapeHTML(o.short_name || o.name)}</span>
                                    </label>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Data *</label>
                            <input type="date" id="conv-date" class="input" value="${escapeHTML(draft.meeting_date)}">
                        </div>
                        <div class="form-group">
                            <label>Início *</label>
                            <input type="time" id="conv-start" class="input" value="${escapeHTML(draft.start_time)}">
                        </div>
                        <div class="form-group">
                            <label>Previsão Término</label>
                            <input type="time" id="conv-end" class="input" value="${escapeHTML(draft.end_time)}">
                        </div>
                        <div class="form-group">
                            <label>Local / Sala</label>
                            <select id="conv-room" class="input">
                                <option value="Remota (Google Meet)" ${draft.room_code === 'Remota (Google Meet)' ? 'selected' : ''}>Remota (Google Meet)</option>
                                ${reservableRooms.map(r => `<option value="${escapeHTML(r.code)}" ${draft.room_code === r.code ? 'selected' : ''}>${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.category)}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="form-row">
                        <div class="form-group">
                            <label>Convocador(a) (Chefia / Coordenação / Direção)</label>
                            <input type="text" id="conv-head-name" class="input" value="${escapeHTML(draft.convoker_name)}" placeholder="Ex: Prof.ª Maria Silva">
                        </div>
                        <div class="form-group">
                            <label>Cargo do Convocador</label>
                            <input type="text" id="conv-head-role" class="input" value="${escapeHTML(draft.convoker_role)}">
                        </div>
                        <div class="form-group" style="max-width:130px;">
                            <label>Gênero</label>
                            <select id="conv-head-gender" class="input">
                                <option value="N" ${draft.convoker_gender === 'N' ? 'selected' : ''}>Neutro o(a)</option>
                                <option value="M" ${draft.convoker_gender === 'M' ? 'selected' : ''}>Masculino</option>
                                <option value="F" ${draft.convoker_gender === 'F' ? 'selected' : ''}>Feminino</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-group">
                        <div class="flex-between mb-xs">
                            <label>Pautas da Reunião (com Processo SEI opcional)</label>
                            <button type="button" class="btn btn-xs btn-secondary" id="conv-add-pauta"><i class="fa-solid fa-plus"></i> Adicionar Pauta</button>
                        </div>
                        <div id="conv-pautas-list" class="form-stack">
                            ${draft.pautas.map((p, idx) => `
                                <div class="pauta-row">
                                    <span class="pauta-num">${idx + 1}.</span>
                                    <input type="text" class="input pauta-title-in" data-idx="${idx}" value="${escapeHTML(p.titulo)}" placeholder="Descrição do ponto de pauta...">
                                    <input type="text" class="input pauta-sei-in" data-idx="${idx}" value="${escapeHTML(p.sei || '')}" placeholder="SEI 23071.xxxxxx/xxxx-xx" style="max-width: 215px;">
                                    <button type="button" class="btn-icon text-danger pauta-del-btn" data-idx="${idx}" title="Remover"><i class="fa-solid fa-trash"></i></button>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <div class="flex-row flex-wrap gap-sm pt-sm">
                        <button type="button" class="btn btn-secondary" id="conv-save-btn"><i class="fa-solid fa-floppy-disk"></i> Salvar Convocação</button>
                        <button type="button" class="btn btn-secondary" id="conv-schedule-btn"><i class="fa-solid fa-calendar-plus"></i> Agendar na Agenda de Salas</button>
                        <button type="button" class="btn btn-primary" id="conv-to-ata-btn"><i class="fa-solid fa-arrow-right"></i> Avançar para Etapa 2: Lavrar Ata</button>
                    </div>
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3><i class="fa-solid fa-envelope"></i> Prévia da Convocação & E-mail</h3>
                </div>
                <div class="card-body form-stack">
                    <div class="info-note">
                        <div><strong>Para (To — Órgão):</strong> ${recipients.toEmails.length ? `<span class="mono-text">${escapeHTML(recipients.toEmails.join('; '))}</span>` : '<span class="text-muted">Nenhum e-mail institucional cadastrado no órgão</span>'}</div>
                        <div class="mt-xs"><strong>Em Cópia (CC — ${recipients.ccEmails.length} membro(s)):</strong></div>
                        <div class="text-xs mt-xs">${ccMembersPreview.length ? escapeHTML(ccMembersPreview.map(m => `${m.name} <${m.email}>`).join('; ')) : 'Vincule membros ao órgão no Organograma para preencher os e-mails em cópia automaticamente.'}</div>
                    </div>
                    <textarea id="conv-preview-text" class="input mono-area" rows="12" readonly>${escapeHTML(convocacaoText)}</textarea>
                    <div class="flex-row flex-wrap gap-sm">
                        <button type="button" class="btn btn-secondary btn-sm" id="conv-copy-emails"><i class="fa-solid fa-at"></i> Copiar E-mails em Cópia (CC)</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="conv-copy-text"><i class="fa-regular fa-copy"></i> Copiar Texto</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="conv-open-mailto"><i class="fa-solid fa-envelope"></i> Abrir no App de E-mail (mailto:)</button>
                        <button type="button" class="btn btn-primary btn-sm" id="conv-open-gmail"><i class="fa-solid fa-paper-plane"></i> Abrir E-mail no Gmail (Membros em Cópia)</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    target.querySelectorAll('.conv-organ-cb').forEach(cb => {
        cb.addEventListener('change', () => {
            syncCurrentStageInputs(target);
            draft.organ_ids = Array.from(target.querySelectorAll('.conv-organ-cb:checked')).map(x => x.value);
            draft.is_unified = draft.organ_ids.length >= 2;
            draft.title = getOrgansLabel(draft.organ_ids);
            if (draft.organ_ids.length === 1) {
                const organ = organs.find(o => o.id === draft.organ_ids[0]);
                const meta = getOrganMeta(draft.organ_ids[0], store.state.settings);
                const wasAutoOrEmpty = !draft.convoker_name || draft.convoker_name === lastAutoHeadName;
                if (wasAutoOrEmpty) {
                    draft.convoker_name = meta.head_name || '';
                    lastAutoHeadName = draft.convoker_name;
                }
                if (organ?.head_role) draft.convoker_role = organ.head_role;
                if (meta.head_gender) draft.convoker_gender = meta.head_gender;
            } else if (draft.organ_ids.length === 0 && draft.convoker_name === lastAutoHeadName) {
                draft.convoker_name = '';
                lastAutoHeadName = '';
            }
            renderConvocacaoStage(target, onRefresh);
        });
    });

    ['#conv-date', '#conv-start', '#conv-end', '#conv-room', '#conv-head-name', '#conv-head-role', '#conv-head-gender'].forEach(sel => {
        const el = target.querySelector(sel);
        if (!el) return;
        const onEdit = () => {
            syncCurrentStageInputs(target);
            target.querySelector('#conv-preview-text').value = buildConvocacaoText();
        };
        el.addEventListener('change', onEdit);
        if (sel === '#conv-head-name' || sel === '#conv-head-role') {
            el.addEventListener('input', onEdit);
        }
    });

    target.querySelector('#conv-add-pauta')?.addEventListener('click', () => {
        syncCurrentStageInputs(target);
        draft.pautas.push({ numero: draft.pautas.length + 1, titulo: '', sei: '' });
        renderConvocacaoStage(target, onRefresh);
    });

    target.querySelectorAll('.pauta-del-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            syncCurrentStageInputs(target);
            const idx = Number(btn.dataset.idx);
            draft.pautas.splice(idx, 1);
            if (draft.pautas.length === 0) draft.pautas.push({ numero: 1, titulo: '', sei: '' });
            draft.pautas.forEach((p, i) => { p.numero = i + 1; });
            renderConvocacaoStage(target, onRefresh);
        });
    });

    target.querySelectorAll('.pauta-title-in, .pauta-sei-in').forEach(inp => {
        inp.addEventListener('input', () => {
            syncCurrentStageInputs(target);
            target.querySelector('#conv-preview-text').value = buildConvocacaoText();
        });
    });

    target.querySelector('#conv-copy-emails')?.addEventListener('click', async () => {
        if (!recipients.ccEmails.length) return showToast('Nenhum e-mail de membro em cópia (CC) encontrado para este órgão.', 'warning');
        await navigator.clipboard.writeText(recipients.ccEmails.join('; '));
        showToast(`${recipients.ccEmails.length} e-mail(s) em cópia (CC) copiado(s)!`, 'success');
    });

    target.querySelector('#conv-copy-text')?.addEventListener('click', async () => {
        syncCurrentStageInputs(target);
        await navigator.clipboard.writeText(buildConvocacaoText());
        showToast('Texto da convocação copiado!', 'success');
    });

    const getMailLinks = () => {
        syncCurrentStageInputs(target);
        const subject = `Convocação — ${draft.title || getOrgansLabel(draft.organ_ids)} (${formatDateBR(draft.meeting_date)})`;
        const body = buildConvocacaoText();
        return buildConvocationEmailLinks({
            toEmails: recipients.toEmails,
            ccEmails: recipients.ccEmails,
            subject,
            body
        });
    };

    target.querySelector('#conv-open-gmail')?.addEventListener('click', () => {
        const { gmailUrl } = getMailLinks();
        window.open(gmailUrl, '_blank');
    });

    target.querySelector('#conv-open-mailto')?.addEventListener('click', () => {
        const { mailtoUrl } = getMailLinks();
        window.location.href = mailtoUrl;
    });

    target.querySelector('#conv-save-btn')?.addEventListener('click', async () => {
        syncCurrentStageInputs(target);
        draft.stage = 'convocacao';
        draft.status = 'convocada';
        draft.title = draft.title || getOrgansLabel(draft.organ_ids);
        draft.updated_at = new Date().toISOString();
        if (!draft.created_at) draft.created_at = draft.updated_at;
        const res = await store.upsertRecord('v2_meetings', 'meetings', draft);
        draft = res.data;
        await store.logAudit('MEETING_CONVOCACAO', `Convocação salva: ${draft.title}`, 'v2_meetings', draft.id);
        showToast('Convocação salva!', 'success');
        onRefresh();
    });

    target.querySelector('#conv-schedule-btn')?.addEventListener('click', async () => {
        syncCurrentStageInputs(target);
        if (!draft.room_code || draft.room_code.startsWith('Remota')) {
            return showToast('Selecione uma sala física do IAD para agendar na Agenda de Salas.', 'warning');
        }
        const conflict = checkBookingConflicts({
            date: draft.meeting_date,
            startTime: draft.start_time,
            endTime: draft.end_time || '16:00',
            roomCode: draft.room_code
        }, store.state);

        if (conflict.hasConflict && !confirm(`Conflito detectado: ${conflict.conflicts.map(c => c.label).join(', ')}. Agendar mesmo assim?`)) {
            return;
        }

        const booking = {
            id: draft.booking_id || generateId('bk'),
            room_code: draft.room_code,
            booking_date: draft.meeting_date,
            start_time: draft.start_time,
            end_time: draft.end_time || '16:00',
            title: draft.title || getOrgansLabel(draft.organ_ids),
            description: `Reunião convocada por ${draft.convoker_name || 'Coordenação/Chefia'}`,
            requester_name: draft.convoker_name || store.getLoggedUserName(),
            requester_email: store.state.sessionUser?.email || '',
            organ_id: draft.organ_ids[0] || '',
            event_category: 'reuniao_orgao',
            status: 'confirmado',
            google_calendar_key: 'secretaria_iad',
            approved_by: store.getLoggedUserName(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
        await store.upsertRecord('v2_bookings', 'bookings', booking);
        draft.booking_id = booking.id;
        if (draft.id) {
            draft.updated_at = new Date().toISOString();
            await store.upsertRecord('v2_meetings', 'meetings', draft);
        }
        await triggerGoogleCalendarSync({ action: 'upsert', id: booking.id, type: 'booking' }, store.state.settings);
        showToast(`Reunião agendada na sala ${draft.room_code} (Agenda Secretaria IAD)!`, 'success');
    });

    target.querySelector('#conv-to-ata-btn')?.addEventListener('click', () => {
        syncCurrentStageInputs(target);
        draft.stage = 'ata';
        if (shouldReseedAttendance()) {
            seedAttendanceFromOrgans();
        }
        activeStage = 'ata';
        onRefresh();
    });
}

function renderAtaStage(target, onRefresh) {
    ensureDraftSecretaryName();
    const titleStr = buildAtaTitle();
    const openingText = buildAtaOpening();
    const pautasText = buildAtaPautasText();
    const closingText = buildAtaClosing();

    const presentDoc = (draft.attendance || []).filter(a => a.category === 'DOCENTE' && a.present).length;
    const presentTae = (draft.attendance || []).filter(a => a.category === 'TAE' && a.present).length;
    const justifiedCount = (draft.attendance || []).filter(a => !a.present && a.justified).length;

    target.innerHTML = `
        <div class="card mb-md">
            <div class="card-header">
                <h3><i class="fa-solid fa-scroll"></i> 2. Editor Padronizado de Ata — ${escapeHTML(titleStr)}</h3>
                <div class="flex-row gap-xs">
                    <button type="button" class="btn btn-sm btn-secondary" id="ata-att-btn"><i class="fa-solid fa-users"></i> Presenças (${presentDoc} Doc / ${presentTae} TAE / ${justifiedCount} Justif.)</button>
                    <button type="button" class="btn btn-sm btn-secondary" id="ata-save-btn"><i class="fa-solid fa-floppy-disk"></i> Salvar Ata</button>
                    <button type="button" class="btn btn-sm btn-secondary" id="ata-copy-sei-btn"><i class="fa-solid fa-paste"></i> Copiar HTML limpo p/ SEI</button>
                    <button type="button" class="btn btn-sm btn-primary" id="ata-docx-btn"><i class="fa-solid fa-file-word"></i> Exportar .DOCX</button>
                </div>
            </div>
            <div class="card-body form-stack">
                <div class="form-row">
                    <div class="form-group">
                        <label>Horário de Encerramento (para o texto da ata)</label>
                        <input type="time" id="ata-end-time" class="input" value="${escapeHTML(draft.end_time || '16:00')}">
                    </div>
                </div>

                <div class="form-group">
                    <label>Representação Discente (sem prompt — adicione abaixo)</label>
                    <div class="flex-row gap-xs mb-xs">
                        <input type="text" id="ata-student-input" class="input" placeholder="Nome completo do(a) discente...">
                        <button type="button" class="btn btn-secondary btn-sm" id="ata-student-add"><i class="fa-solid fa-plus"></i> Adicionar</button>
                    </div>
                    <div class="flex-row flex-wrap gap-xs" id="ata-students-chips">
                        ${(draft.students || []).map((st, idx) => `
                            <span class="chip">${escapeHTML(st)} <button type="button" class="chip-x" data-rm-student="${idx}">×</button></span>
                        `).join('')}
                    </div>
                </div>

                <div class="form-group">
                    <label>Bloco 1 — Abertura (Gerado automaticamente)</label>
                    <textarea id="ata-block-opening" class="input" rows="3" readonly>${escapeHTML(openingText)}</textarea>
                </div>

                <div class="form-group">
                    <label>Bloco 2 — Pautas</label>
                    <textarea id="ata-block-pautas" class="input" rows="4" readonly>${escapeHTML(pautasText)}</textarea>
                </div>

                <div class="form-group">
                    <div class="flex-between flex-wrap gap-xs mb-xs">
                        <label>Bloco 3 — Desenvolvimento e Deliberações</label>
                        <div class="flex-row flex-wrap gap-xs">
                            <button type="button" class="btn btn-xs btn-secondary" data-delib="O colegiado deliberou, por unanimidade, pela aprovação da pauta.">+ Unanimidade</button>
                            <button type="button" class="btn btn-xs btn-secondary" data-delib="Aprovado por maioria de votos.">+ Maioria</button>
                            <button type="button" class="btn btn-xs btn-secondary" data-delib="Aprovado com registro de abstenções.">+ Abstenções</button>
                            <button type="button" class="btn btn-xs btn-secondary" data-delib="Pauta retirada para diligência e retorno na próxima reunião.">+ Retirada de Pauta</button>
                            <button type="button" class="btn btn-xs btn-secondary" id="ata-insert-time">+ Horário por extenso</button>
                        </div>
                    </div>
                    <textarea id="ata-block-delib" class="input" rows="8" placeholder="Registre aqui os encaminhamentos, falas relevantes e deliberações...">${escapeHTML(draft.deliberations || '')}</textarea>
                </div>

                <div class="form-group">
                    <label>Bloco 4 — Encerramento, Presenças e Lavratura (Gerado automaticamente)</label>
                    <textarea id="ata-block-closing" class="input" rows="5" readonly>${escapeHTML(closingText)}</textarea>
                </div>
            </div>
        </div>
    `;

    target.querySelector('#ata-end-time')?.addEventListener('change', (e) => {
        draft.end_time = e.target.value;
        target.querySelector('#ata-block-closing').value = buildAtaClosing();
    });

    target.querySelector('#ata-block-delib')?.addEventListener('input', (e) => {
        draft.deliberations = e.target.value;
    });

    target.querySelectorAll('[data-delib]').forEach(btn => {
        btn.addEventListener('click', () => {
            const ta = target.querySelector('#ata-block-delib');
            const prefix = ta.value.trim() ? '\n' : '';
            ta.value += prefix + btn.dataset.delib;
            draft.deliberations = ta.value;
            ta.focus();
        });
    });

    target.querySelector('#ata-insert-time')?.addEventListener('click', () => {
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const ta = target.querySelector('#ata-block-delib');
        const prefix = ta.value.trim() ? ' ' : '';
        ta.value += `${prefix}Às ${timeToExtendedPT(hhmm)}, `;
        draft.deliberations = ta.value;
        ta.focus();
    });

    target.querySelector('#ata-student-add')?.addEventListener('click', () => {
        const inp = target.querySelector('#ata-student-input');
        const val = inp.value.trim();
        if (!val) return;
        draft.students = [...(draft.students || []), val];
        inp.value = '';
        renderAtaStage(target, onRefresh);
    });

    target.querySelectorAll('[data-rm-student]').forEach(btn => {
        btn.addEventListener('click', () => {
            draft.students.splice(Number(btn.dataset.rmStudent), 1);
            renderAtaStage(target, onRefresh);
        });
    });

    target.querySelector('#ata-att-btn')?.addEventListener('click', () => {
        openAttendanceModal(() => renderAtaStage(target, onRefresh));
    });

    target.querySelector('#ata-save-btn')?.addEventListener('click', async () => {
        ensureDraftSecretaryName();
        draft.stage = 'ata';
        draft.status = 'lavrada';
        draft.title = draft.title || getOrgansLabel(draft.organ_ids);
        draft.updated_at = new Date().toISOString();
        if (!draft.created_at) draft.created_at = draft.updated_at;
        const res = await store.upsertRecord('v2_meetings', 'meetings', draft);
        draft = res.data;
        await store.logAudit('MEETING_ATA_SAVE', `Ata lavrada: ${draft.title}`, 'v2_meetings', draft.id);
        showToast('Ata salva com sucesso!', 'success');
        onRefresh();
    });

    target.querySelector('#ata-copy-sei-btn')?.addEventListener('click', async () => {
        const res = await copyCleanSEIHtml({
            title: buildAtaTitle(),
            paragraphs: [buildAtaOpening(), buildAtaPautasText(), draft.deliberations, buildAtaClosing()]
        });
        showToast(`Ata copiada (${res.mode === 'rich-html' ? 'HTML limpo para o SEI' : 'Texto'})!`, 'success');
    });

    target.querySelector('#ata-docx-btn')?.addEventListener('click', async () => {
        const res = await exportMeetingDocx({
            filename: `Ata_${draft.meeting_date || 'IAD'}.docx`,
            title: buildAtaTitle(),
            paragraphs: [buildAtaOpening(), buildAtaPautasText(), draft.deliberations, buildAtaClosing()]
        });
        showToast(`Documento ${res.format === 'docx' ? '.docx' : '.doc'} gerado!`, 'success');
    });
}

function openAttendanceModal(onDone) {
    if (!draft.attendance || draft.attendance.length === 0) {
        seedAttendanceFromOrgans();
    }
    const modalRoot = document.getElementById('modal-root');

    const renderList = () => {
        const docs = draft.attendance.map((a, idx) => ({ ...a, idx })).filter(a => a.category === 'DOCENTE');
        const taes = draft.attendance.map((a, idx) => ({ ...a, idx })).filter(a => a.category === 'TAE');

        modalRoot.innerHTML = `
            <div class="modal-backdrop active">
                <div class="modal-card modal-lg">
                    <div class="modal-header">
                        <h3><i class="fa-solid fa-clipboard-user"></i> Lista de Presença & Ausências Justificadas</h3>
                        <button class="btn-icon" id="att-close"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="modal-body">
                        <div class="flex-row gap-xs mb-md">
                            <input type="text" id="att-custom-name" class="input" placeholder="Adicionar participante avulso (nome completo)...">
                            <select id="att-custom-cat" class="input" style="max-width:150px;">
                                <option value="DOCENTE">Docente</option>
                                <option value="TAE">TAE / Técnico</option>
                            </select>
                            <button type="button" class="btn btn-secondary btn-sm" id="att-add-custom">Adicionar</button>
                        </div>

                        <div class="att-columns">
                            <div class="att-col">
                                <div class="flex-between mb-xs">
                                    <strong>Docentes (${docs.length})</strong>
                                    <div class="flex-row gap-xs">
                                        <button type="button" class="btn btn-xs btn-ghost" id="att-doc-all">Todos</button>
                                        <button type="button" class="btn btn-xs btn-ghost" id="att-doc-none">Nenhum</button>
                                    </div>
                                </div>
                                ${docs.length === 0 ? '<p class="text-xs text-muted">Nenhum docente listado.</p>' : docs.map(d => `
                                    <div class="att-row">
                                        <label class="checkbox-inline">
                                            <input type="checkbox" class="att-present-cb" data-idx="${d.idx}" ${d.present ? 'checked' : ''}>
                                            <span>${escapeHTML(d.name)}</span>
                                        </label>
                                        ${!d.present ? `
                                        <label class="checkbox-inline text-xs text-muted">
                                            <input type="checkbox" class="att-just-cb" data-idx="${d.idx}" ${d.justified ? 'checked' : ''}>
                                            <span>Justif.</span>
                                        </label>` : ''}
                                    </div>
                                `).join('')}
                            </div>
                            <div class="att-col">
                                <div class="flex-between mb-xs">
                                    <strong>Técnicos-Administrativos (${taes.length})</strong>
                                    <div class="flex-row gap-xs">
                                        <button type="button" class="btn btn-xs btn-ghost" id="att-tae-all">Todos</button>
                                        <button type="button" class="btn btn-xs btn-ghost" id="att-tae-none">Nenhum</button>
                                    </div>
                                </div>
                                ${taes.length === 0 ? '<p class="text-xs text-muted">Nenhum TAE listado.</p>' : taes.map(t => `
                                    <div class="att-row">
                                        <label class="checkbox-inline">
                                            <input type="checkbox" class="att-present-cb" data-idx="${t.idx}" ${t.present ? 'checked' : ''}>
                                            <span>${escapeHTML(t.name)}</span>
                                        </label>
                                        ${!t.present ? `
                                        <label class="checkbox-inline text-xs text-muted">
                                            <input type="checkbox" class="att-just-cb" data-idx="${t.idx}" ${t.justified ? 'checked' : ''}>
                                            <span>Justif.</span>
                                        </label>` : ''}
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-primary" id="att-done">Confirmar Lista de Presença</button>
                    </div>
                </div>
            </div>
        `;

        modalRoot.querySelector('#att-close').addEventListener('click', () => { modalRoot.innerHTML = ''; onDone(); });
        modalRoot.querySelector('#att-done').addEventListener('click', () => { modalRoot.innerHTML = ''; onDone(); });

        modalRoot.querySelector('#att-add-custom').addEventListener('click', () => {
            const name = modalRoot.querySelector('#att-custom-name').value.trim();
            const category = modalRoot.querySelector('#att-custom-cat').value;
            if (!name) return;
            attendanceDirty = true;
            draft.attendance.push({ name, category, present: true, justified: false });
            renderList();
        });

        modalRoot.querySelector('#att-doc-all').addEventListener('click', () => {
            attendanceDirty = true;
            draft.attendance.forEach(a => { if (a.category === 'DOCENTE') a.present = true; });
            renderList();
        });
        modalRoot.querySelector('#att-doc-none').addEventListener('click', () => {
            attendanceDirty = true;
            draft.attendance.forEach(a => { if (a.category === 'DOCENTE') a.present = false; });
            renderList();
        });
        modalRoot.querySelector('#att-tae-all').addEventListener('click', () => {
            attendanceDirty = true;
            draft.attendance.forEach(a => { if (a.category === 'TAE') a.present = true; });
            renderList();
        });
        modalRoot.querySelector('#att-tae-none').addEventListener('click', () => {
            attendanceDirty = true;
            draft.attendance.forEach(a => { if (a.category === 'TAE') a.present = false; });
            renderList();
        });

        modalRoot.querySelectorAll('.att-present-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                attendanceDirty = true;
                draft.attendance[Number(cb.dataset.idx)].present = cb.checked;
                renderList();
            });
        });
        modalRoot.querySelectorAll('.att-just-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                attendanceDirty = true;
                draft.attendance[Number(cb.dataset.idx)].justified = cb.checked;
            });
        });
    };

    renderList();
}

function syncCurrentStageInputs(root) {
    if (activeStage === 'convocacao') {
        const d = root.querySelector('#conv-date');
        if (d) draft.meeting_date = d.value;
        const s = root.querySelector('#conv-start');
        if (s) draft.start_time = s.value;
        const e = root.querySelector('#conv-end');
        if (e) draft.end_time = e.value;
        const r = root.querySelector('#conv-room');
        if (r) draft.room_code = r.value;
        const hn = root.querySelector('#conv-head-name');
        if (hn) draft.convoker_name = hn.value;
        const hr = root.querySelector('#conv-head-role');
        if (hr) draft.convoker_role = hr.value;
        const hg = root.querySelector('#conv-head-gender');
        if (hg) draft.convoker_gender = hg.value;

        const titleInputs = root.querySelectorAll('.pauta-title-in');
        const seiInputs = root.querySelectorAll('.pauta-sei-in');
        if (titleInputs.length) {
            draft.pautas = Array.from(titleInputs).map((inp, i) => ({
                numero: i + 1,
                titulo: inp.value,
                sei: seiInputs[i]?.value || ''
            }));
        }
    } else {
        const endEl = root.querySelector('#ata-end-time');
        if (endEl) draft.end_time = endEl.value;
        const delibEl = root.querySelector('#ata-block-delib');
        if (delibEl) draft.deliberations = delibEl.value;
    }
}

export function buildMeetingTexts(meetingDraft = draft, organsList = store.state.organs || [], institutional = store.state.settings?.institutional || {}) {
    const organNames = getOrgansNamesText(meetingDraft.organ_ids, organsList);
    const isUnified = Boolean(meetingDraft.is_unified || (meetingDraft.organ_ids || []).length >= 2);
    const pautasConvLines = (meetingDraft.pautas || [])
        .filter(p => (p.titulo || '').trim() || (p.sei || '').trim())
        .map((p, idx) => `${idx + 1}. ${(p.titulo || '').trim()}${p.sei ? ` (Proc. SEI nº ${p.sei.trim()})` : ''}`)
        .join('\n');

    const convocacao = `CONVOCAÇÃO — ${organNames.toUpperCase()}

Prezados membros,

Convocamos V. Sas. para reunião ${isUnified ? 'unificada ' : ''}do(a) ${organNames}, a realizar-se no dia ${formatDateBR(meetingDraft.meeting_date)}, às ${meetingDraft.start_time || '14:00'}, em ${meetingDraft.room_code || 'local a confirmar'}, com a seguinte pauta:

${pautasConvLines || '1. Informes gerais.'}

Atenciosamente,
${meetingDraft.convoker_name || 'Coordenação / Chefia'}
${meetingDraft.convoker_role || ''}`;

    const ataTitle = `ATA DA REUNIÃO ${isUnified ? 'UNIFICADA — ' : 'DO(A) '}${organNames.toUpperCase()} – ${formatDateBR(meetingDraft.meeting_date)}`;

    const dateExt = dateToExtendedPT(meetingDraft.meeting_date, { ordinal: true });
    const timeExt = timeToExtendedPT(meetingDraft.start_time || '14:00');
    const art = meetingDraft.convoker_gender === 'M' ? 'pelo' : (meetingDraft.convoker_gender === 'F' ? 'pela' : 'pel(o/a)');
    const convStr = meetingDraft.convoker_name
        ? `, convocada via e-mail ${art} ${meetingDraft.convoker_role || 'responsável'}, ${meetingDraft.convoker_name}`
        : '';
    const ataOpening = `${dateExt.charAt(0).toUpperCase() + dateExt.slice(1)}, às ${timeExt}, teve início a reunião ${isUnified ? 'unificada ' : ''}do(a) ${organNames}${convStr}, com a seguinte pauta:`;

    const ataPautas = (meetingDraft.pautas || [])
        .filter(p => (p.titulo || '').trim() || (p.sei || '').trim())
        .map((p, idx) => `${idx + 1}. ${(p.titulo || '').trim()}${p.sei ? ` (proc. SEI n. ${p.sei.trim()})` : ''}.`)
        .join('\n') || '1. Informes.';

    const endExt = timeToExtendedPT(meetingDraft.end_time || '16:00');
    const docPres = (meetingDraft.attendance || []).filter(a => a.category === 'DOCENTE' && a.present).map(a => a.name);
    const taePres = (meetingDraft.attendance || []).filter(a => a.category === 'TAE' && a.present).map(a => a.name);
    const justAbs = (meetingDraft.attendance || []).filter(a => !a.present && a.justified).map(a => a.name);
    const students = meetingDraft.students || [];

    const parts = [`A reunião encerrou-se às ${endExt}.`];
    const presParts = [];
    if (docPres.length) presParts.push(`os docentes ${docPres.join(', ')}`);
    if (taePres.length) presParts.push(`${taePres.join(', ')}, representando os técnico-administrativos`);
    if (presParts.length) parts.push(`Estiveram presentes ${presParts.join(', bem como ')}.`);
    if (students.length) parts.push(`Os discentes foram representados por ${students.join(', ')}.`);
    if (justAbs.length) parts.push(`Ausências justificadas: ${justAbs.join(', ')}.`);

    const dateCardExt = dateToExtendedPT(meetingDraft.meeting_date, { ordinal: false });
    const city = institutional?.city || 'Juiz de Fora';
    const rawSec = String(meetingDraft.secretary_name || '').trim();
    const sec = (rawSec && rawSec !== 'Secretário(a)') ? rawSec : store.getLoggedUserName();
    parts.push(`Não havendo mais nada a tratar, eu, ${sec}, lavrei a presente ata em ${city}, ${dateCardExt}.`);

    return { convocacao, ataTitle, ataOpening, ataPautas, ataClosing: parts.join('\n\n') };
}

function buildConvocacaoText() {
    return buildMeetingTexts().convocacao;
}

function buildAtaTitle() {
    return buildMeetingTexts().ataTitle;
}

function buildAtaOpening() {
    return buildMeetingTexts().ataOpening;
}

function buildAtaPautasText() {
    return buildMeetingTexts().ataPautas;
}

function buildAtaClosing() {
    return buildMeetingTexts().ataClosing;
}
