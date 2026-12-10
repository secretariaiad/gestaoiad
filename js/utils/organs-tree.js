/**
 * Utilitários puros para o Organograma Hierárquico do IAD,
 * metadados de portarias/edições e resolução de destinatários (To / CC).
 */

import { normalizeStr } from './dom.js';

function sortOrgansComparator(a, b) {
    const sa = Number(a?.sort_order ?? 100);
    const sb = Number(b?.sort_order ?? 100);
    if (sa !== sb) return sa - sb;
    return String(a?.name || '').localeCompare(String(b?.name || ''), 'pt-BR');
}

/**
 * Monta árvore hierárquica a partir de `parent_id`, filtrando `active !== false`,
 * ordenando por `sort_order`, com proteção contra ciclos e nós órfãos.
 */
export function buildOrganTree(organs = []) {
    const active = (Array.isArray(organs) ? organs : [])
        .filter(o => o && o.id && o.active !== false)
        .slice()
        .sort(sortOrgansComparator);

    const nodeMap = new Map();
    for (const organ of active) {
        nodeMap.set(organ.id, { ...organ, children: [] });
    }

    const attachedParent = new Map();
    const wouldCreateCycle = (childId, candidateParentId) => {
        const visited = new Set([childId]);
        let cur = candidateParentId;
        while (cur) {
            if (visited.has(cur)) return true;
            visited.add(cur);
            cur = attachedParent.get(cur) || null;
        }
        return false;
    };

    const roots = [];
    for (const organ of active) {
        const node = nodeMap.get(organ.id);
        const parentId = organ.parent_id;
        if (parentId && parentId !== organ.id && nodeMap.has(parentId) && !wouldCreateCycle(organ.id, parentId)) {
            nodeMap.get(parentId).children.push(node);
            attachedParent.set(organ.id, parentId);
        } else {
            roots.push(node);
        }
    }

    const sortChildrenRecursively = (nodes) => {
        nodes.sort(sortOrgansComparator);
        for (const n of nodes) {
            if (n.children.length > 0) sortChildrenRecursively(n.children);
        }
    };
    sortChildrenRecursively(roots);

    return roots;
}

/**
 * Retorna um Set com os IDs de todos os descendentes de `organId` (protegido contra ciclos).
 */
export function getDescendantIds(organs = [], organId) {
    const descendants = new Set();
    if (!organId) return descendants;

    const active = (Array.isArray(organs) ? organs : []).filter(o => o && o.id && o.active !== false);
    const childrenByParent = new Map();
    for (const o of active) {
        if (!o.parent_id) continue;
        if (!childrenByParent.has(o.parent_id)) childrenByParent.set(o.parent_id, []);
        childrenByParent.get(o.parent_id).push(o.id);
    }

    const queue = [organId];
    const visited = new Set([organId]);
    while (queue.length > 0) {
        const current = queue.shift();
        const kids = childrenByParent.get(current) || [];
        for (const kidId of kids) {
            if (!visited.has(kidId)) {
                visited.add(kidId);
                descendants.add(kidId);
                queue.push(kidId);
            }
        }
    }
    return descendants;
}

/**
 * Achata a árvore em lista ordenada com profundidade (útil para selects e visualização em lista).
 */
export function flattenOrganTree(tree = [], depth = 0, out = []) {
    for (const node of tree) {
        out.push({ organ: node, depth });
        if (Array.isArray(node.children) && node.children.length > 0) {
            flattenOrganTree(node.children, depth + 1, out);
        }
    }
    return out;
}

export function normalizeMemberCategory(category) {
    const norm = normalizeStr(category);
    if (norm === 'tae' || norm.includes('tecnic')) return 'TAE';
    if (norm.includes('discent') || norm.includes('estud') || norm.includes('alun')) return 'DISCENTE';
    return 'DOCENTE';
}

function sanitizeEmailString(raw) {
    return String(raw || '').replace(/[\r\n<>]/g, '').trim();
}

/**
 * Lê metadados persistidos em `settings.organs_meta?.[organId]`.
 */
export function getOrganMeta(organId, settings = {}) {
    const raw = (organId && settings?.organs_meta && settings.organs_meta[organId]) || {};
    const headGender = ['M', 'F', 'N'].includes(raw.head_gender) ? raw.head_gender : 'N';
    const members = Array.isArray(raw.members)
        ? raw.members
            .filter(m => m && (m.name || m.email))
            .map(m => ({
                id: String(m.id || ''),
                employee_id: String(m.employee_id || ''),
                name: String(m.name || '').trim(),
                email: sanitizeEmailString(m.email),
                category: normalizeMemberCategory(m.category),
                role: String(m.role || '').trim()
            }))
        : [];

    const history = Array.isArray(raw.portaria_history)
        ? raw.portaria_history.filter(h => h && h.portaria).map(h => ({
            portaria: String(h.portaria).trim(),
            edited_at: String(h.edited_at || ''),
            edited_by: String(h.edited_by || '')
        }))
        : [];

    return {
        portaria: String(raw.portaria || '').trim(),
        last_edited_at: String(raw.last_edited_at || ''),
        last_edited_by: String(raw.last_edited_by || ''),
        portaria_history: history,
        head_name: String(raw.head_name || '').trim(),
        head_gender: headGender,
        members
    };
}

/**
 * Gera novo objeto de metadados para `organs_meta[organId]` ao salvar edição/criação,
 * atualizando data da última edição, autor e histórico de portarias.
 */
export function buildUpdatedOrganMeta(organId, settings = {}, patch = {}) {
    const prev = getOrganMeta(organId, settings);
    const nowISO = patch.nowISO || new Date().toISOString();
    const editedBy = String(patch.editedBy || 'Secretaria').trim();
    const incomingPortaria = String(patch.portaria ?? '').trim();
    const nextPortaria = incomingPortaria || prev.portaria;

    const history = [...prev.portaria_history];
    if (incomingPortaria) {
        const latest = history[0];
        if (!latest || latest.portaria !== incomingPortaria || latest.edited_at !== nowISO) {
            history.unshift({
                portaria: incomingPortaria,
                edited_at: nowISO,
                edited_by: editedBy
            });
        }
    }

    const nextMembers = Array.isArray(patch.members)
        ? patch.members
            .filter(m => m && (m.name || m.email))
            .map(m => ({
                id: String(m.id || ''),
                employee_id: String(m.employee_id || ''),
                name: String(m.name || '').trim(),
                email: sanitizeEmailString(m.email),
                category: normalizeMemberCategory(m.category),
                role: String(m.role || '').trim()
            }))
        : prev.members;

    return {
        portaria: nextPortaria,
        last_edited_at: nowISO,
        last_edited_by: editedBy,
        portaria_history: history,
        head_name: patch.head_name !== undefined ? String(patch.head_name || '').trim() : prev.head_name,
        head_gender: ['M', 'F', 'N'].includes(patch.head_gender) ? patch.head_gender : prev.head_gender,
        members: nextMembers
    };
}

/**
 * Agrega os membros e e-mails especificamente dos órgãos selecionados:
 * - Prioriza `settings.organs_meta[organId].members`
 * - Soma servidores de `v2_employees` cujo `organ_id` é exatamente igual a `organId`
 *   (sem vazar servidores de outros órgãos/NDEs do mesmo departamento)
 * - Retorna `toEmails`, `ccEmails` (sem duplicar `toEmails`) e `members`
 */
export function resolveOrganRecipients(organIds = [], state = {}) {
    const ids = [...new Set((Array.isArray(organIds) ? organIds : [organIds]).filter(Boolean))];
    const allOrgans = (state.organs || []).filter(o => o && o.active !== false);
    const activeEmployees = (state.employees || []).filter(e => e && e.active !== false);
    const empById = new Map(activeEmployees.map(e => [e.id, e]));

    const selectedOrgans = ids.map(id => allOrgans.find(o => o.id === id)).filter(Boolean);

    const toEmails = [];
    const toSeen = new Set();
    for (const organ of selectedOrgans) {
        const email = sanitizeEmailString(organ.email);
        if (email && !toSeen.has(email.toLowerCase())) {
            toSeen.add(email.toLowerCase());
            toEmails.push(email);
        }
    }

    const members = [];
    const memberSeen = new Set();
    const pushMember = (member) => {
        const email = sanitizeEmailString(member.email);
        const name = String(member.name || '').trim();
        const category = normalizeMemberCategory(member.category);
        if (!name && !email) return;

        const dedupKey = email ? `email:${email.toLowerCase()}` : `name:${normalizeStr(name)}::${category}`;
        if (memberSeen.has(dedupKey)) return;
        memberSeen.add(dedupKey);

        members.push({
            id: member.id || '',
            employee_id: member.employee_id || '',
            name: name || email,
            email,
            category,
            role: String(member.role || '').trim(),
            organ_id: member.organ_id || '',
            source: member.source || 'meta'
        });
    };

    for (const organId of ids) {
        const meta = getOrganMeta(organId, state.settings || {});
        for (const m of meta.members) {
            const linkedEmp = m.employee_id ? empById.get(m.employee_id) : (m.id ? empById.get(m.id) : null);
            pushMember({
                ...m,
                email: m.email || linkedEmp?.email || '',
                name: m.name || linkedEmp?.name || '',
                organ_id: organId,
                source: 'meta'
            });
        }

        for (const emp of activeEmployees) {
            if (emp.organ_id === organId) {
                pushMember({
                    id: emp.id,
                    employee_id: emp.id,
                    name: emp.name,
                    email: emp.email,
                    category: normalizeMemberCategory(emp.role),
                    role: emp.cargo || '',
                    organ_id: organId,
                    source: 'employee'
                });
            }
        }
    }

    const ccEmails = [];
    const ccSeen = new Set();
    for (const m of members) {
        const email = sanitizeEmailString(m.email);
        if (!email) continue;
        const low = email.toLowerCase();
        if (toSeen.has(low) || ccSeen.has(low)) continue;
        ccSeen.add(low);
        ccEmails.push(email);
    }

    return { toEmails, ccEmails, members, selectedOrgans };
}

/**
 * Gera links seguros para Gmail Web e mailto: colocando os membros explicitamente em `cc`.
 */
export function buildConvocationEmailLinks({ toEmails = [], ccEmails = [], subject = '', body = '' } = {}) {
    const to = [];
    const toSeen = new Set();
    for (const raw of (Array.isArray(toEmails) ? toEmails : [toEmails])) {
        const email = sanitizeEmailString(raw);
        if (email && !toSeen.has(email.toLowerCase())) {
            toSeen.add(email.toLowerCase());
            to.push(email);
        }
    }

    const cc = [];
    const ccSeen = new Set();
    for (const raw of (Array.isArray(ccEmails) ? ccEmails : [ccEmails])) {
        const email = sanitizeEmailString(raw);
        if (!email) continue;
        const low = email.toLowerCase();
        if (toSeen.has(low) || ccSeen.has(low)) continue;
        ccSeen.add(low);
        cc.push(email);
    }

    const toStr = to.join(',');
    const ccStr = cc.join(',');

    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(toStr)}&cc=${encodeURIComponent(ccStr)}&su=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;

    const mailtoParams = [];
    if (ccStr) mailtoParams.push(`cc=${encodeURIComponent(ccStr)}`);
    mailtoParams.push(`subject=${encodeURIComponent(subject || '')}`);
    mailtoParams.push(`body=${encodeURIComponent(body || '')}`);
    const mailtoUrl = `mailto:${toStr}?${mailtoParams.join('&')}`;

    return { gmailUrl, mailtoUrl, to, cc };
}
