/**
 * Store Central Granular — Secretaria Virtual IAD v2.0
 * - Carrega dados das tabelas v2_* no Supabase (GET).
 * - Se as tabelas v2_* ainda não existirem (404 / PGRST205), ativa o Modo Pré-visualização Local
 *   com seeds oficiais do IAD e persistência em localStorage.
 * - Todas as gravações são granulares por registro (POST upsert / soft-delete).
 * - Zero bulk overwrites.
 */

import { supabaseClient } from './supabase-client.js';
import { IAD_ORGANS_SEED, IAD_DEPARTMENTS } from '../data/iad-organs-seed.js';
import { ROOMS_SEED } from '../data/rooms-seed.js';
import { PHONE_CATALOG_SEED } from '../data/phone-catalog-seed.js';
import { DEFAULT_SETTINGS_SEED, DEFAULT_SEMESTERS_SEED } from '../data/default-settings-seed.js';
import { getUnreadMuralNotes } from '../utils/mural-notes.js';
import { generateId, normalizeStr } from '../utils/dom.js';

const LOCAL_PREFIX = 'iad_v2_';

function normalizeLegacyRole(rawRole, rawCargo = '') {
    const check = (val) => {
        const norm = normalizeStr(val);
        if (!norm) return '';
        if (norm === 'teacher' || norm === 'professor' || norm === 'docente' || norm.includes('docent') || norm.includes('prof')) {
            return 'DOCENTE';
        }
        if (norm === 'tae' || norm.includes('tecnic')) {
            return 'TAE';
        }
        if (norm.includes('terceir')) {
            return 'TERCEIRIZADO';
        }
        return '';
    };
    return check(rawRole) || check(rawCargo) || 'DOCENTE';
}

function normalizeLegacyDepartment(rawDept) {
    const clean = String(rawDept || '').trim();
    if (!clean) return '';
    const norm = normalizeStr(clean);
    const matched = IAD_DEPARTMENTS.find(d => normalizeStr(d) === norm);
    return matched || clean;
}

/**
 * Converte um registro da tabela v1 `public.employees` para o formato seguro de `v2_employees`
 * (sem copiar CPF ou outros campos sensíveis).
 */
export function mapLegacyEmployeeToV2(emp = {}) {
    const rawId = emp?.id != null ? String(emp.id).trim() : '';
    const id = rawId ? (rawId.startsWith('leg-') ? rawId : `leg-${rawId}`) : generateId('leg');
    const rawGender = String(emp?.gender || '').trim().toUpperCase();
    const gender = ['M', 'F', 'N'].includes(rawGender) ? rawGender : 'N';

    return {
        id,
        name: String(emp?.name || emp?.nome || '').trim(),
        role: normalizeLegacyRole(emp?.role, emp?.cargo),
        cargo: String(emp?.cargo || '').trim(),
        department: normalizeLegacyDepartment(emp?.department || emp?.dept || ''),
        organ_id: String(emp?.organ_id || '').trim(),
        email: String(emp?.email || '').trim().toLowerCase(),
        phone: String(emp?.phone || emp?.telefone || emp?.ramal || '').trim(),
        registration: String(emp?.registration || emp?.siape || emp?.matricula || '').trim(),
        gender,
        active: emp?.active !== false,
        updated_at: emp?.updated_at || new Date().toISOString()
    };
}

function normalizeLegacyContractDate(rawDate) {
    const clean = String(rawDate || '').trim();
    if (!clean) return null;
    const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    const brMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (brMatch) return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
    return null;
}

function normalizeLegacyContractType(rawType) {
    const up = String(rawType || '').trim().toUpperCase();
    if (up === 'F' || up.startsWith('FISC')) return 'F';
    if (up === 'G' || up.startsWith('GEST')) return 'G';
    if (up === 'S' || up.startsWith('SERV')) return 'S';
    return 'F';
}

function normalizeContractNumber(rawNumber) {
    return normalizeStr(rawNumber).replace(/\s+/g, '');
}

/**
 * Converte um registro da tabela v1 `public.contracts` para o formato de `v2_contracts`.
 */
export function mapLegacyContractToV2(c = {}) {
    const rawId = c?.id != null ? String(c.id).trim() : '';
    const id = rawId ? (rawId.startsWith('leg-ct-') ? rawId : `leg-ct-${rawId}`) : generateId('leg-ct');
    const nowISO = new Date().toISOString();

    return {
        id,
        company: String(c?.company || c?.empresa || '').trim(),
        email: String(c?.email || '').trim().toLowerCase(),
        number: String(c?.number || c?.numero || '').trim(),
        validity_date: normalizeLegacyContractDate(c?.validity_date || c?.validity),
        type: normalizeLegacyContractType(c?.type),
        responsible: String(c?.responsible || '').trim(),
        alternate: String(c?.alternate || '').trim(),
        process_sei: String(c?.process_sei || c?.process || '').trim(),
        notes: String(c?.notes || '').trim(),
        active: c?.active !== false,
        created_at: c?.created_at || nowISO,
        updated_at: c?.updated_at || nowISO
    };
}

function readLocal(key, fallback) {
    try {
        const raw = localStorage.getItem(LOCAL_PREFIX + key);
        if (!raw) return fallback;
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

function writeLocal(key, value) {
    try {
        localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
    } catch (_) {}
}

export const store = {
    state: {
        sessionUser: null,
        isAdmin: false,
        previewMode: false,
        loaded: false,
        settings: structuredClone(DEFAULT_SETTINGS_SEED),
        organs: structuredClone(IAD_ORGANS_SEED),
        rooms: structuredClone(ROOMS_SEED),
        semesters: structuredClone(DEFAULT_SEMESTERS_SEED),
        classes: [],
        classExceptions: [],
        bookings: [],
        loans: [],
        requisitions: [],
        inventory: [],
        inventoryLogs: [],
        contracts: [],
        contractsFromLegacy: false,
        internships: [],
        scholars: [],
        interruptions: [],
        employees: [],
        employeesFromLegacy: false,
        labs: [],
        keys: [],
        meetings: [],
        notes: [],
        auditLogs: [],
        phoneCatalog: structuredClone(PHONE_CATALOG_SEED),
        pendingUsers: []
    },

    _listeners: new Set(),

    isDemoSession() {
        return Boolean(this.state.sessionUser?.is_demo);
    },

    getLoggedUserName() {
        const u = this.state.sessionUser;
        const candidate = [u?.nome, u?.name, u?.email].find(v => typeof v === 'string' && v.trim());
        return String(candidate || 'Secretaria').trim();
    },

    subscribe(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    },

    notify() {
        this._listeners.forEach(fn => {
            try { fn(this.state); } catch (_) {}
        });
    },

    async loadPublicData() {
        if (supabaseClient.previewMode) {
            this._hydrateCollection('rooms', null, ROOMS_SEED, 'code');
            this._hydrateCollection('organs', null, IAD_ORGANS_SEED, 'id');
            this._hydrateCollection('semesters', null, DEFAULT_SEMESTERS_SEED);
            this._hydrateCollection('classes', null, []);
            this._hydrateCollection('classExceptions', null, []);
            this._hydrateCollection('bookings', null, []);
            this._hydrateSettings(null);

            this.state.previewMode = true;
            this.state.loaded = true;
            this.notify();
            return;
        }

        const [roomsRes, organsRes, semRes, classesRes, excRes, bookRes, settingsRes] = await Promise.all([
            supabaseClient.select('v2_rooms', 'select=*&order=code.asc'),
            supabaseClient.select('v2_organs', 'select=*&order=sort_order.asc'),
            supabaseClient.select('v2_semesters', 'select=*&order=start_date.desc'),
            supabaseClient.select('v2_classes', 'select=*&active=eq.true&order=day_of_week.asc,start_time.asc'),
            supabaseClient.select('v2_class_exceptions', 'select=*&order=exception_date.desc'),
            supabaseClient.select('v2_bookings', 'select=*&order=booking_date.asc,start_time.asc'),
            supabaseClient.select('v2_settings', 'select=*')
        ]);

        this._hydrateCollection('rooms', roomsRes, ROOMS_SEED, 'code');
        this._hydrateCollection('organs', organsRes, IAD_ORGANS_SEED, 'id');
        this._hydrateCollection('semesters', semRes, DEFAULT_SEMESTERS_SEED);
        this._hydrateCollection('classes', classesRes, []);
        this._hydrateCollection('classExceptions', excRes, []);
        this._hydrateCollection('bookings', bookRes, []);
        this._hydrateSettings(settingsRes);

        this.state.previewMode = supabaseClient.previewMode;
        this.state.loaded = true;
        this.notify();
    },

    async loadUserScopedData(userEmail) {
        await this.loadPublicData();
        if (!userEmail) return;

        if (supabaseClient.previewMode || this.isDemoSession()) {
            this._hydrateCollection('loans', null, []);
            this._hydrateCollection('requisitions', null, []);
            this.state.previewMode = supabaseClient.previewMode;
            this.notify();
            return;
        }

        const [loansRes, reqRes] = await Promise.all([
            supabaseClient.select('v2_loans', `select=*&requester_email=ilike.${encodeURIComponent(userEmail)}&order=created_at.desc`),
            supabaseClient.select('v2_requisitions', `select=*&requester_email=ilike.${encodeURIComponent(userEmail)}&order=created_at.desc`)
        ]);

        this._hydrateCollection('loans', loansRes, []);
        this._hydrateCollection('requisitions', reqRes, []);
        this.state.previewMode = supabaseClient.previewMode;
        this.notify();
    },

    async loadAllAdminData() {
        await this.loadPublicData();

        if (supabaseClient.previewMode || this.isDemoSession()) {
            this._hydrateCollection('loans', null, []);
            this._hydrateCollection('requisitions', null, []);
            this._hydrateCollection('inventory', null, []);
            this._hydrateCollection('inventoryLogs', null, []);
            this._hydrateCollection('contracts', null, []);
            this.state.contractsFromLegacy = false;
            this._hydrateCollection('internships', null, []);
            this._hydrateCollection('scholars', null, []);
            this._hydrateCollection('interruptions', null, []);
            this._hydrateCollection('employees', null, []);
            this.state.employeesFromLegacy = false;
            this._hydrateCollection('labs', null, []);
            this._hydrateCollection('keys', null, []);
            this._hydrateCollection('meetings', null, []);
            this._hydrateCollection('notes', null, []);
            this._hydrateCollection('auditLogs', null, []);
            if (this.isDemoSession()) {
                this.state.pendingUsers = [];
            }
            this.state.previewMode = supabaseClient.previewMode;
            this.notify();
            return;
        }

        const [
            loansRes, reqRes, invRes, invLogsRes, contractsRes,
            internRes, scholarsRes, interrRes, empRes, labsRes,
            keysRes, meetRes, notesRes, auditRes, usersRes
        ] = await Promise.all([
            supabaseClient.select('v2_loans', 'select=*&order=created_at.desc'),
            supabaseClient.select('v2_requisitions', 'select=*&order=created_at.desc'),
            supabaseClient.select('v2_inventory', 'select=*&active=eq.true&order=name.asc'),
            supabaseClient.select('v2_inventory_logs', 'select=*&order=created_at.desc&limit=500'),
            supabaseClient.select('v2_contracts', 'select=*&active=eq.true&order=validity_date.asc'),
            supabaseClient.select('v2_internships', 'select=*&order=created_at.desc'),
            supabaseClient.select('v2_scholars', 'select=*&order=name.asc'),
            supabaseClient.select('v2_interruptions', 'select=*&active=eq.true&order=interruption_date.desc'),
            supabaseClient.select('v2_employees', 'select=*&active=eq.true&order=name.asc'),
            supabaseClient.select('v2_labs', 'select=*&active=eq.true&order=name.asc'),
            supabaseClient.select('v2_keys', 'select=*&active=eq.true&order=room_code.asc'),
            supabaseClient.select('v2_meetings', 'select=*&status=neq.arquivada&order=meeting_date.desc'),
            supabaseClient.select('v2_notes', 'select=*&active=eq.true&order=created_at.desc'),
            supabaseClient.select('v2_audit_logs', 'select=*&order=created_at.desc&limit=300'),
            this.isDemoSession()
                ? Promise.resolve({ data: [], error: null })
                : supabaseClient.select('secretaria_usuarios', 'select=id,nome,email,siape,cargo,setor,status,is_admin,created_at&order=created_at.desc')
        ]);

        this._hydrateCollection('loans', loansRes, []);
        this._hydrateCollection('requisitions', reqRes, []);
        this._hydrateCollection('inventory', invRes, []);
        this._hydrateCollection('inventoryLogs', invLogsRes, []);
        this._hydrateCollection('contracts', contractsRes, []);
        this.state.contractsFromLegacy = false;
        if (!contractsRes?.error && Array.isArray(contractsRes?.data) && contractsRes.data.length === 0) {
            const legacyContracts = (await this.fetchLegacyContracts()).filter(c => c.active !== false);
            if (legacyContracts.length > 0) {
                this.state.contracts = legacyContracts;
                this.state.contractsFromLegacy = true;
            }
        }
        this._hydrateCollection('internships', internRes, []);
        this._hydrateCollection('scholars', scholarsRes, []);
        this._hydrateCollection('interruptions', interrRes, []);
        this._hydrateCollection('employees', empRes, []);
        this.state.employeesFromLegacy = false;
        if (!empRes?.error && Array.isArray(empRes?.data) && empRes.data.length === 0) {
            const legacyEmps = await this.fetchLegacyEmployees();
            if (legacyEmps.length > 0) {
                this.state.employees = legacyEmps;
                this.state.employeesFromLegacy = true;
            }
        }
        this._hydrateCollection('labs', labsRes, []);
        this._hydrateCollection('keys', keysRes, []);
        this._hydrateCollection('meetings', meetRes, []);
        this._hydrateCollection('notes', notesRes, []);
        this._hydrateCollection('auditLogs', auditRes, []);

        if (!usersRes.error && Array.isArray(usersRes.data)) {
            this.state.pendingUsers = usersRes.data;
        }

        this.state.previewMode = supabaseClient.previewMode;
        this.notify();
    },

    _hydrateCollection(stateKey, res, seedDefault = [], mergePk = null) {
        if (res && !res.error && Array.isArray(res.data)) {
            if (res.data.length === 0 && seedDefault.length > 0) {
                const local = readLocal(stateKey, null);
                this.state[stateKey] = Array.isArray(local) && local.length > 0 ? local : structuredClone(seedDefault);
            } else if (mergePk && seedDefault.length > 0 && res.data.length < seedDefault.length) {
                const byPk = new Map(res.data.map(item => [item[mergePk], item]));
                const merged = seedDefault.map(seedItem => {
                    const row = byPk.get(seedItem[mergePk]);
                    if (!row) return structuredClone(seedItem);
                    if (stateKey === 'organs') {
                        const patched = { ...row };
                        if (patched.email == null && seedItem.email) patched.email = seedItem.email;
                        if (patched.sei_url == null && seedItem.sei_url) patched.sei_url = seedItem.sei_url;
                        return patched;
                    }
                    return row;
                });
                res.data.forEach(item => {
                    if (!seedDefault.some(s => s[mergePk] === item[mergePk])) merged.push(item);
                });
                this.state[stateKey] = merged;
                writeLocal(stateKey, merged);
            } else {
                let hydrated = res.data;
                if (stateKey === 'organs' && mergePk && seedDefault.length > 0) {
                    const seedByPk = new Map(seedDefault.map(s => [s[mergePk], s]));
                    hydrated = res.data.map(item => {
                        const seedItem = seedByPk.get(item[mergePk]);
                        if (!seedItem) return item;
                        const patched = { ...item };
                        if (patched.email == null && seedItem.email) patched.email = seedItem.email;
                        if (patched.sei_url == null && seedItem.sei_url) patched.sei_url = seedItem.sei_url;
                        return patched;
                    });
                }
                this.state[stateKey] = hydrated;
                writeLocal(stateKey, hydrated);
            }
            return;
        }

        const local = readLocal(stateKey, null);
        this.state[stateKey] = Array.isArray(local) ? local : structuredClone(seedDefault);
    },

    _hydrateSettings(res) {
        const localSettings = readLocal('settings', structuredClone(DEFAULT_SETTINGS_SEED));
        if (res && !res.error && Array.isArray(res.data) && res.data.length > 0) {
            const merged = structuredClone(DEFAULT_SETTINGS_SEED);
            res.data.forEach(row => {
                if (row?.key && row?.value) {
                    merged[row.key] = { ...(merged[row.key] || {}), ...row.value };
                }
            });
            this.state.settings = merged;
            writeLocal('settings', merged);
        } else {
            this.state.settings = localSettings;
        }
    },

    /**
     * Consulta read-only em `public.employees` (v1) sem ativar Preview Mode em erro.
     */
    async fetchLegacyEmployees() {
        try {
            const res = await supabaseClient.select('employees', 'select=*');
            if (res?.error || !Array.isArray(res?.data)) return [];
            return res.data
                .map(mapLegacyEmployeeToV2)
                .filter(e => e.name)
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        } catch {
            return [];
        }
    },

    /**
     * Sincroniza servidores da tabela v1 `employees` (read-only) para `v2_employees`
     * sem duplicar por e-mail ou nome normalizado.
     */
    async importLegacyEmployeesToV2() {
        const legacyEmps = await this.fetchLegacyEmployees();
        if (legacyEmps.length === 0) {
            return { success: false, imported: 0, message: 'Nenhum servidor encontrado no sistema atual (employees).' };
        }

        let existingV2 = [];
        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            const v2Res = await supabaseClient.select('v2_employees', 'select=*');
            if (v2Res?.error) {
                if (!v2Res.error.missingTable) {
                    return {
                        success: false,
                        imported: 0,
                        error: v2Res.error,
                        message: v2Res.error.message || 'Falha ao consultar servidores existentes em v2_employees.'
                    };
                }
                existingV2 = this.state.employeesFromLegacy
                    ? []
                    : (Array.isArray(this.state.employees) ? [...this.state.employees] : []);
            } else if (Array.isArray(v2Res?.data)) {
                existingV2 = v2Res.data;
            }
        } else {
            existingV2 = this.state.employeesFromLegacy
                ? []
                : (Array.isArray(this.state.employees) ? [...this.state.employees] : []);
        }

        const seenIds = new Set();
        const seenEmails = new Set();
        const seenNames = new Set();
        for (const emp of existingV2) {
            const id = String(emp?.id || '').trim();
            const email = String(emp?.email || '').trim().toLowerCase();
            const name = normalizeStr(emp?.name || '');
            if (id) seenIds.add(id);
            if (email) seenEmails.add(email);
            if (name) seenNames.add(name);
        }

        const nowISO = new Date().toISOString();
        const toInsert = [];
        for (const leg of legacyEmps) {
            if (!leg.name) continue;
            const id = String(leg.id || '').trim();
            const email = String(leg.email || '').trim().toLowerCase();
            const normName = normalizeStr(leg.name);
            if ((id && seenIds.has(id)) || (email && seenEmails.has(email)) || (normName && seenNames.has(normName))) {
                continue;
            }
            if (id) seenIds.add(id);
            if (email) seenEmails.add(email);
            if (normName) seenNames.add(normName);
            toInsert.push({ ...leg, updated_at: nowISO });
        }

        if (toInsert.length > 0 && !supabaseClient.previewMode && !this.isDemoSession()) {
            const { error } = await supabaseClient.upsert('v2_employees', toInsert, 'id');
            if (error && !error.missingTable) {
                return { success: false, imported: 0, error, message: error.message || 'Falha ao salvar servidores em v2_employees.' };
            }
        }

        const merged = [...existingV2, ...toInsert]
            .filter(e => e && e.name && e.active !== false)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));

        this.state.employees = merged;
        this.state.employeesFromLegacy = false;
        writeLocal('employees', merged);
        this.notify();

        return { success: true, imported: toInsert.length, total: merged.length };
    },

    /**
     * Consulta read-only em `public.contracts` (v1) sem ativar Preview Mode em erro.
     */
    async fetchLegacyContracts() {
        try {
            const res = await supabaseClient.select('contracts', 'select=*');
            if (res?.error || !Array.isArray(res?.data)) return [];
            return res.data
                .map(mapLegacyContractToV2)
                .filter(c => c.company)
                .sort((a, b) => {
                    if (a.validity_date && b.validity_date) return a.validity_date.localeCompare(b.validity_date);
                    if (a.validity_date) return -1;
                    if (b.validity_date) return 1;
                    return a.company.localeCompare(b.company, 'pt-BR');
                });
        } catch {
            return [];
        }
    },

    /**
     * Sincroniza contratos da tabela v1 `contracts` (read-only) para `v2_contracts`
     * sem duplicar por id, número normalizado ou empresa normalizada.
     */
    async importLegacyContractsToV2() {
        const legacyContracts = await this.fetchLegacyContracts();
        if (legacyContracts.length === 0) {
            return { success: false, imported: 0, message: 'Nenhum contrato encontrado no sistema atual (contracts).' };
        }

        let existingV2 = [];
        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            const v2Res = await supabaseClient.select('v2_contracts', 'select=*');
            if (v2Res?.error) {
                if (!v2Res.error.missingTable) {
                    return {
                        success: false,
                        imported: 0,
                        error: v2Res.error,
                        message: v2Res.error.message || 'Falha ao consultar contratos existentes em v2_contracts.'
                    };
                }
                existingV2 = this.state.contractsFromLegacy
                    ? []
                    : (Array.isArray(this.state.contracts) ? [...this.state.contracts] : []);
            } else if (Array.isArray(v2Res?.data)) {
                existingV2 = v2Res.data;
            }
        } else {
            existingV2 = this.state.contractsFromLegacy
                ? []
                : (Array.isArray(this.state.contracts) ? [...this.state.contracts] : []);
        }

        const seenIds = new Set();
        const seenNumbers = new Set();
        const seenCompaniesNoNumber = new Set();
        const seenAllCompanies = new Set();
        for (const ct of existingV2) {
            const id = String(ct?.id || '').trim();
            const num = normalizeContractNumber(ct?.number || '');
            const comp = normalizeStr(ct?.company || '');
            if (id) seenIds.add(id);
            if (num) seenNumbers.add(num);
            if (comp) {
                seenAllCompanies.add(comp);
                if (!num) seenCompaniesNoNumber.add(comp);
            }
        }

        const nowISO = new Date().toISOString();
        const toInsert = [];
        for (const leg of legacyContracts) {
            if (!leg.company || leg.active === false) continue;
            const id = String(leg.id || '').trim();
            const num = normalizeContractNumber(leg.number || '');
            const comp = normalizeStr(leg.company);
            const isDupByCompany = comp && (!num ? seenAllCompanies.has(comp) : seenCompaniesNoNumber.has(comp));
            if ((id && seenIds.has(id)) || (num && seenNumbers.has(num)) || isDupByCompany) {
                continue;
            }
            if (id) seenIds.add(id);
            if (num) seenNumbers.add(num);
            if (comp) {
                seenAllCompanies.add(comp);
                if (!num) seenCompaniesNoNumber.add(comp);
            }
            toInsert.push({ ...leg, updated_at: nowISO });
        }

        if (toInsert.length > 0 && !supabaseClient.previewMode && !this.isDemoSession()) {
            const { error } = await supabaseClient.upsert('v2_contracts', toInsert, 'id');
            if (error && !error.missingTable) {
                return { success: false, imported: 0, error, message: error.message || 'Falha ao salvar contratos em v2_contracts.' };
            }
        }

        const merged = [...existingV2, ...toInsert]
            .filter(c => c && c.company && c.active !== false)
            .sort((a, b) => {
                if (a.validity_date && b.validity_date) return String(a.validity_date).localeCompare(String(b.validity_date));
                if (a.validity_date) return -1;
                if (b.validity_date) return 1;
                return String(a.company).localeCompare(String(b.company), 'pt-BR');
            });

        this.state.contracts = merged;
        this.state.contractsFromLegacy = false;
        writeLocal('contracts', merged);
        this.notify();

        return { success: true, imported: toInsert.length, total: merged.length };
    },

    /**
     * Salva/atualiza um único registro de forma granular (POST upsert)
     */
    async upsertRecord(table, stateKey, record, pkField = 'id') {
        const item = { ...record };
        if (!item[pkField]) {
            item[pkField] = generateId(stateKey.slice(0, 3));
        }

        // Atualiza cache local otimista imediatamente
        const list = Array.isArray(this.state[stateKey]) ? [...this.state[stateKey]] : [];
        const idx = list.findIndex(x => x[pkField] === item[pkField]);
        if (idx >= 0) {
            list[idx] = { ...list[idx], ...item };
        } else {
            list.unshift(item);
        }
        this.state[stateKey] = list;
        writeLocal(stateKey, list);
        this.notify();

        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            const { data, error } = await supabaseClient.upsert(table, [item], pkField);
            if (!error && Array.isArray(data) && data[0]) {
                const savedIdx = this.state[stateKey].findIndex(x => x[pkField] === item[pkField]);
                if (savedIdx >= 0) {
                    this.state[stateKey][savedIdx] = data[0];
                    writeLocal(stateKey, this.state[stateKey]);
                    this.notify();
                }
                return { success: true, data: data[0], remote: true };
            }
            if (error && !error.missingTable) {
                return { success: false, error, data: item };
            }
        }

        this.state.previewMode = supabaseClient.previewMode;
        return { success: true, data: item, remote: false };
    },

    /**
     * Inativa/cancela um registro via POST (soft-delete, zero DELETE HTTP).
     * Mescla o registro completo existente para preservar colunas NOT NULL no INSERT..ON CONFLICT.
     */
    async softDeleteRecord(table, stateKey, id, patch = { active: false }, pkField = 'id', removeFromView = true) {
        const prevList = Array.isArray(this.state[stateKey]) ? [...this.state[stateKey]] : [];
        const existing = prevList.find(x => x[pkField] === id);
        const fullPayload = existing ? { ...existing, ...patch } : { [pkField]: id, ...patch };

        let list = prevList;
        if (removeFromView) {
            list = list.filter(x => x[pkField] !== id);
        } else {
            list = list.map(x => (x[pkField] === id ? { ...x, ...patch } : x));
        }
        this.state[stateKey] = list;
        writeLocal(stateKey, list);
        this.notify();

        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            const { error } = await supabaseClient.upsert(table, [fullPayload], pkField);
            if (error && !error.missingTable) {
                return { success: false, error };
            }
        }
        return { success: true };
    },

    async saveSetting(key, value) {
        this.state.settings = {
            ...this.state.settings,
            [key]: { ...(this.state.settings[key] || {}), ...value }
        };
        writeLocal('settings', this.state.settings);
        this.notify();

        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            const { error } = await supabaseClient.upsert('v2_settings', [{
                key,
                value: this.state.settings[key],
                updated_at: new Date().toISOString()
            }], 'key');
            if (error && !error.missingTable) {
                return { success: false, error };
            }
        }
        return { success: true };
    },

    async logAudit(action, details, entity = '', entityId = '') {
        const user = this.state.sessionUser;
        const entry = {
            id: generateId('log'),
            action,
            user_name: user?.nome || user?.name || 'Sistema',
            user_email: user?.email || '',
            details,
            entity,
            entity_id: entityId,
            created_at: new Date().toISOString()
        };

        this.state.auditLogs = [entry, ...(this.state.auditLogs || [])].slice(0, 300);
        writeLocal('auditLogs', this.state.auditLogs);

        if (!supabaseClient.previewMode && !this.isDemoSession()) {
            await supabaseClient.insert('v2_audit_logs', [entry]).catch(() => {});
        }
        this.notify();
    },

    getActiveSemester() {
        return (this.state.semesters || []).find(s => s.is_active) || (this.state.semesters || [])[0] || DEFAULT_SEMESTERS_SEED[0];
    },

    /**
     * Computa notificações reais vivas para o sino do cabeçalho
     */
    computeNotifications() {
        const items = [];
        const s = this.state;

        if (this.state.isAdmin) {
            const pendingUsers = (s.pendingUsers || []).filter(u => u.status === 'pendente');
            if (pendingUsers.length > 0) {
                items.push({
                    id: 'notif-users',
                    type: 'warning',
                    icon: 'fa-user-clock',
                    title: `${pendingUsers.length} cadastro(s) aguardando aprovação`,
                    subtitle: 'Fila de Moderação → Cadastros',
                    targetView: 'moderacao',
                    signature: pendingUsers.map(u => String(u.id || u.email || '')).sort().join(',')
                });
            }

            const pendingBookings = (s.bookings || []).filter(b => b.status === 'pendente');
            if (pendingBookings.length > 0) {
                items.push({
                    id: 'notif-bookings',
                    type: 'warning',
                    icon: 'fa-calendar-plus',
                    title: `${pendingBookings.length} reserva(s) de sala pendente(s)`,
                    subtitle: 'Fila de Moderação → Reservas',
                    targetView: 'moderacao',
                    signature: pendingBookings.map(b => String(b.id || '')).sort().join(',')
                });
            }

            const triageReqs = (s.requisitions || []).filter(r => r.status === 'triagem');
            if (triageReqs.length > 0) {
                items.push({
                    id: 'notif-reqs',
                    type: 'info',
                    icon: 'fa-screwdriver-wrench',
                    title: `${triageReqs.length} chamado(s) de manutenção em triagem`,
                    subtitle: 'Fila de Moderação → PROINFRA',
                    targetView: 'moderacao',
                    signature: triageReqs.map(r => String(r.id || '')).sort().join(',')
                });
            }

            const preLoans = (s.loans || []).filter(l => l.status === 'pre_solicitado');
            if (preLoans.length > 0) {
                items.push({
                    id: 'notif-loans',
                    type: 'info',
                    icon: 'fa-handshake',
                    title: `${preLoans.length} pré-solicitação(ões) de empréstimo`,
                    subtitle: 'Confirmar retirada presencial',
                    targetView: 'moderacao',
                    signature: preLoans.map(l => String(l.id || '')).sort().join(',')
                });
            }

            // Contratos vencendo em <= 120 dias
            const today = new Date();
            const expiringContracts = (s.contracts || []).filter(c => {
                if (!c.validity_date || c.active === false) return false;
                const diffDays = Math.ceil((new Date(`${c.validity_date}T12:00:00`) - today) / (1000 * 60 * 60 * 24));
                return diffDays >= 0 && diffDays <= 120;
            });
            if (expiringContracts.length > 0) {
                items.push({
                    id: 'notif-contracts',
                    type: 'danger',
                    icon: 'fa-file-contract',
                    title: `${expiringContracts.length} contrato(s) vencendo em até 120 dias`,
                    subtitle: 'Operações → Contratos',
                    targetView: 'contratos',
                    signature: expiringContracts.map(c => `${c.id || c.company || ''}:${c.validity_date || ''}`).sort().join(',')
                });
            }

            // Recados novos no Mural não lidos pelo usuário atual
            const unreadNotes = getUnreadMuralNotes(s.notes || [], s.sessionUser);
            if (unreadNotes.length > 0) {
                items.push({
                    id: 'notif-mural',
                    type: 'info',
                    icon: 'fa-chalkboard',
                    title: `${unreadNotes.length} recado(s) novo(s) no Mural`,
                    subtitle: 'Painel de Gestão → Mural de Recados',
                    targetView: 'dashboard',
                    action: 'open-mural',
                    signature: unreadNotes.map(n => `${n.id || ''}:${n.created_at || ''}`).sort().join(',')
                });
            }

            // Estoque baixo
            const lowStock = (s.inventory || []).filter(i => i.active !== false && Number(i.qty) <= Number(i.min_qty ?? 3));
            if (lowStock.length > 0) {
                items.push({
                    id: 'notif-stock',
                    type: 'warning',
                    icon: 'fa-boxes-stacked',
                    title: `${lowStock.length} item(ns) com estoque baixo no Almoxarifado`,
                    subtitle: 'Operações → Almoxarifado',
                    targetView: 'almoxarifado',
                    signature: lowStock.map(i => `${i.id || i.name || ''}:${i.qty}`).sort().join(',')
                });
            }
        } else if (this.state.sessionUser) {
            const email = (this.state.sessionUser.email || '').toLowerCase();
            const myBookings = (s.bookings || []).filter(b => (b.requester_email || '').toLowerCase() === email && b.status === 'pendente');
            if (myBookings.length > 0) {
                items.push({
                    id: 'notif-my-bookings',
                    type: 'info',
                    icon: 'fa-clock',
                    title: `Você tem ${myBookings.length} reserva(s) em análise`,
                    subtitle: 'Acompanhar em Minhas Solicitações',
                    targetView: 'minhas-solicitacoes',
                    signature: myBookings.map(b => String(b.id || '')).sort().join(',')
                });
            }
        }

        return items;
    }
};
