/**
 * Orquestrador Principal — Secretaria Virtual IAD v2.0
 * - Roteamento por hash (#agenda, #dashboard, #moderacao, etc.)
 * - Sidebar retrátil com grupos colapsáveis animados e indicador ativo deslizante
 * - Command Palette (Ctrl+K)
 * - Sino de Notificações vivo
 * - Alternância Tema Claro Editorial IAD / Tema Escuro
 * - Autenticação compartilhada com secretaria_usuarios + Preview Mode gracioso
 */

import { store } from './services/store.js';
import { authService, createDemoUser, getUserRoleLabel, isLocalDemoEnabled, isSecretariaAdmin } from './services/auth-service.js';
import { supabaseClient } from './services/supabase-client.js';
import { IAD_DEPARTMENTS } from './data/iad-organs-seed.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderAgenda, openBookingModal } from './modules/agenda.js';
import { renderPortalRequests } from './modules/portal-requests.js';
import { renderModeration } from './modules/moderation.js';
import { renderMeetings } from './modules/meetings.js';
import { renderLoans, renderRequisitions, renderInventory, renderContracts, renderInterruptions } from './modules/operations.js';
import { renderInternships, renderScholars, renderRoomsAndKeys, renderOrgansAndPeople, renderPhoneCatalog } from './modules/academic-people.js';
import { renderSettings, renderAIAssistant } from './modules/settings-ai.js';
import { escapeHTML, normalizeStr, showToast } from './utils/dom.js';

const THEME_KEY = 'iad_v2_theme';
const SIDEBAR_GROUPS_KEY = 'iad_v2_nav_groups';

let currentRoute = 'agenda';
let routeParams = {};

const NAV_GROUPS = [
    {
        id: 'visao',
        label: 'Visão Geral',
        adminOnly: true,
        items: [
            { id: 'dashboard', label: 'Painel Executivo', icon: 'fa-gauge-high' },
            { id: 'moderacao', label: 'Fila de Moderação', icon: 'fa-inbox', badgeKey: 'mod' }
        ]
    },
    {
        id: 'espacos',
        label: 'Agenda & Espaços',
        items: [
            { id: 'agenda', label: 'Agenda Multi-Salas', icon: 'fa-calendar-days' },
            { id: 'minhas-solicitacoes', label: 'Minhas Solicitações', icon: 'fa-clipboard-list', userOnly: true },
            { id: 'salas-chaves', label: 'Salas (101) & Chaves', icon: 'fa-door-open', adminOnly: true }
        ]
    },
    {
        id: 'operacoes',
        label: 'Operações da Secretaria',
        adminOnly: true,
        items: [
            { id: 'emprestimos', label: 'Empréstimos & Termos', icon: 'fa-handshake' },
            { id: 'requisicoes', label: 'PROINFRA (30 Setores)', icon: 'fa-screwdriver-wrench' },
            { id: 'almoxarifado', label: 'Almoxarifado', icon: 'fa-boxes-stacked' },
            { id: 'contratos', label: 'Contratos & Terceirizados', icon: 'fa-file-contract' },
            { id: 'interrupcoes', label: 'Interrupções Prediais', icon: 'fa-bolt' }
        ]
    },
    {
        id: 'academico',
        label: 'Acadêmico & Pessoas',
        items: [
            { id: 'reunioes', label: 'Reuniões: Convocações → Atas', icon: 'fa-file-signature', adminOnly: true },
            { id: 'estagios', label: 'Estágios (OCR)', icon: 'fa-graduation-cap', adminOnly: true },
            { id: 'bolsistas', label: 'Bolsistas Autorizados', icon: 'fa-key', adminOnly: true },
            { id: 'orgaos-pessoas', label: 'Órgãos, Servidores & E-mails', icon: 'fa-sitemap', adminOnly: true },
            { id: 'catalogo', label: 'Catálogo Telefônico', icon: 'fa-address-book' }
        ]
    },
    {
        id: 'sistema',
        label: 'Sistema',
        adminOnly: true,
        items: [
            { id: 'configuracoes', label: 'Configurações & Semestres', icon: 'fa-sliders' },
            { id: 'assistente-ia', label: 'Assistente IA (Gemini)', icon: 'fa-wand-magic-sparkles', aiOnly: true }
        ]
    }
];

function getVisibleNavGroups() {
    const isAdmin = store.state.isAdmin;
    const isLogged = Boolean(store.state.sessionUser);
    const aiEnabled = Boolean(store.state.settings?.integrations?.gemini_enabled);

    return NAV_GROUPS.map(g => {
        if (g.adminOnly && !isAdmin) return null;
        const items = g.items.filter(it => {
            if (it.adminOnly && !isAdmin) return false;
            if (it.userOnly && !isLogged) return false;
            if (it.aiOnly && !aiEnabled) return false;
            return true;
        });
        if (!items.length) return null;
        return { ...g, items };
    }).filter(Boolean);
}

function getAllowedRoutesSet() {
    const routes = new Set();
    getVisibleNavGroups().forEach(g => g.items.forEach(i => routes.add(i.id)));
    return routes;
}

export function navigateTo(route, params = {}) {
    const allowed = getAllowedRoutesSet();
    const target = allowed.has(route) ? route : (store.state.isAdmin ? 'dashboard' : 'agenda');
    currentRoute = target;
    routeParams = params;
    if (window.location.hash !== `#${target}`) {
        window.location.hash = `#${target}`;
    }
    renderAppChrome();
    renderCurrentView();
    closeMobileSidebar();
}

function renderCurrentView() {
    const host = document.getElementById('view-host');
    if (!host) return;

    host.classList.remove('view-enter');
    void host.offsetWidth; // Reinicia animação CSS
    host.classList.add('view-enter');

    switch (currentRoute) {
        case 'dashboard': renderDashboard(host, navigateTo); break;
        case 'moderacao': renderModeration(host, routeParams); break;
        case 'agenda': renderAgenda(host, routeParams); break;
        case 'minhas-solicitacoes': renderPortalRequests(host, navigateTo, openAuthModal); break;
        case 'salas-chaves': renderRoomsAndKeys(host); break;
        case 'emprestimos': renderLoans(host, routeParams); break;
        case 'requisicoes': renderRequisitions(host); break;
        case 'almoxarifado': renderInventory(host); break;
        case 'contratos': renderContracts(host); break;
        case 'interrupcoes': renderInterruptions(host); break;
        case 'reunioes': renderMeetings(host); break;
        case 'estagios': renderInternships(host); break;
        case 'bolsistas': renderScholars(host); break;
        case 'orgaos-pessoas': renderOrgansAndPeople(host); break;
        case 'catalogo': renderPhoneCatalog(host); break;
        case 'configuracoes': renderSettings(host); break;
        case 'assistente-ia': renderAIAssistant(host); break;
        default: renderAgenda(host);
    }
}

function renderAppChrome() {
    const s = store.state;
    const user = s.sessionUser;
    const groups = getVisibleNavGroups();

    let savedCollapsed = {};
    try { savedCollapsed = JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) || '{}'); } catch (_) {}

    const pendingModCount =
        (s.bookings || []).filter(b => b.status === 'pendente').length +
        (s.requisitions || []).filter(r => r.status === 'triagem').length +
        (s.loans || []).filter(l => l.status === 'pre_solicitado').length +
        (s.pendingUsers || []).filter(u => u.status === 'pendente').length;

    const navRoot = document.getElementById('sidebar-nav');
    if (navRoot) {
        navRoot.innerHTML = groups.map(group => {
            const isCollapsed = Boolean(savedCollapsed[group.id]);
            return `
                <div class="nav-group ${isCollapsed ? 'collapsed' : ''}" data-group-id="${group.id}">
                    <button type="button" class="nav-group-header" data-toggle-group="${group.id}">
                        <span>${escapeHTML(group.label)}</span>
                        <i class="fa-solid fa-chevron-down nav-group-arrow"></i>
                    </button>
                    <div class="nav-group-items">
                        ${group.items.map(it => {
                            const active = currentRoute === it.id;
                            const badge = it.badgeKey === 'mod' && pendingModCount > 0
                                ? `<span class="nav-badge">${pendingModCount}</span>` : '';
                            return `
                                <a href="#${it.id}" class="nav-link ${active ? 'active' : ''}" data-route="${it.id}">
                                    <i class="fa-solid ${it.icon}"></i>
                                    <span class="nav-link-text">${escapeHTML(it.label)}</span>
                                    ${badge}
                                </a>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }).join('');

        navRoot.querySelectorAll('[data-toggle-group]').forEach(btn => {
            btn.addEventListener('click', () => {
                const gid = btn.dataset.toggleGroup;
                const grp = navRoot.querySelector(`[data-group-id="${gid}"]`);
                grp.classList.toggle('collapsed');
                savedCollapsed[gid] = grp.classList.contains('collapsed');
                localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(savedCollapsed));
            });
        });

        navRoot.querySelectorAll('[data-route]').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                navigateTo(link.dataset.route);
            });
        });
    }

    // Perfil no rodapé da sidebar
    const userBox = document.getElementById('sidebar-user-box');
    if (userBox) {
        if (user) {
            userBox.innerHTML = `
                <div class="user-chip">
                    <div class="user-avatar">${escapeHTML((user.nome || user.email || 'U').charAt(0).toUpperCase())}</div>
                    <div class="user-meta">
                        <strong>${escapeHTML(user.nome || user.email)}</strong>
                        <span>${escapeHTML(getUserRoleLabel(user))}</span>
                    </div>
                    <button type="button" class="btn-icon" id="btn-logout" title="Sair da conta"><i class="fa-solid fa-right-from-bracket"></i></button>
                </div>
            `;
            userBox.querySelector('#btn-logout')?.addEventListener('click', () => {
                authService.logout();
                window.location.reload();
            });
        } else {
            userBox.innerHTML = `
                <button type="button" class="btn btn-primary btn-full" id="btn-sidebar-login" title="Entrar / Solicitar Acesso">
                    <i class="fa-solid fa-right-to-bracket"></i> <span class="login-btn-label">Entrar / Solicitar Acesso</span>
                </button>
            `;
            userBox.querySelector('#btn-sidebar-login')?.addEventListener('click', openAuthModal);
        }
    }

    // Preview Mode Banner
    const previewBanner = document.getElementById('preview-mode-banner');
    if (previewBanner) {
        previewBanner.classList.toggle('hidden', !s.previewMode);
    }

    // Sino de Notificações Vivo
    updateNotificationBell();
}

function updateNotificationBell() {
    const notifications = store.computeNotifications();
    const badge = document.getElementById('bell-badge');
    const list = document.getElementById('bell-list');

    if (badge) {
        badge.textContent = notifications.length;
        badge.classList.toggle('hidden', notifications.length === 0);
    }

    if (list) {
        if (notifications.length === 0) {
            list.innerHTML = '<div class="empty-muted p-md">Tudo em dia! Nenhuma pendência detectada.</div>';
        } else {
            list.innerHTML = notifications.map(n => `
                <button type="button" class="bell-item" data-bell-nav="${escapeHTML(n.targetView)}">
                    <div class="bell-icon bell-${n.type}"><i class="fa-solid ${n.icon}"></i></div>
                    <div>
                        <strong>${escapeHTML(n.title)}</strong>
                        <div class="text-xs text-muted">${escapeHTML(n.subtitle)}</div>
                    </div>
                </button>
            `).join('');

            list.querySelectorAll('[data-bell-nav]').forEach(btn => {
                btn.addEventListener('click', () => {
                    document.getElementById('bell-popover')?.classList.add('hidden');
                    navigateTo(btn.dataset.bellNav);
                });
            });
        }
    }
}

// ----------------------------------------------------------------------------
// AUTH MODAL (LOGIN + SOLICITAR ACESSO)
// ----------------------------------------------------------------------------
export function openAuthModal() {
    const showLocalDemo = isLocalDemoEnabled(supabaseClient.previewMode, window.location?.hostname);
    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-building-columns"></i> Acesso à Secretaria Virtual IAD</h3>
                    <button class="btn-icon" id="auth-close"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body">
                    <div class="tabs-bar mb-md">
                        <button type="button" class="tab-pill active" id="tab-login-btn">Entrar</button>
                        <button type="button" class="tab-pill" id="tab-reg-btn">Solicitar Acesso</button>
                    </div>
                    <div id="auth-feedback" class="hidden mb-md"></div>

                    <form id="form-v2-login" class="form-stack">
                        <div class="form-group">
                            <label>E-mail Institucional ou Matrícula SIAPE *</label>
                            <input type="text" id="auth-id" class="input" placeholder="nome@ufjf.br ou SIAPE" required>
                        </div>
                        <div class="form-group">
                            <label>Senha *</label>
                            <input type="password" id="auth-pass" class="input" required>
                        </div>
                        <label class="checkbox-inline">
                            <input type="checkbox" id="auth-keep" checked>
                            <span>Manter conectado neste dispositivo</span>
                        </label>
                        <button type="submit" class="btn btn-primary btn-full" id="auth-login-submit">Entrar no Sistema</button>
                    </form>

                    ${showLocalDemo ? `
                    <div id="auth-demo-box" class="demo-auth-box">
                        <div class="demo-auth-title">
                            <i class="fa-solid fa-flask"></i>
                            <span>Demonstração Local (Modo Pré-visualização)</span>
                        </div>
                        <p class="demo-auth-desc">Sessões fictícias apenas neste navegador (sem credenciais reais):</p>
                        <div class="demo-auth-actions">
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-demo-docente">
                                <i class="fa-solid fa-chalkboard-user"></i> Entrar como Usuário Simples (Docente)
                            </button>
                            <button type="button" class="btn btn-secondary btn-sm" id="btn-demo-admin">
                                <i class="fa-solid fa-user-shield"></i> Entrar como Admin (Secretaria)
                            </button>
                        </div>
                    </div>
                    ` : ''}

                    <form id="form-v2-register" class="form-stack hidden">
                        <div class="form-group"><label>Nome Completo *</label><input type="text" id="reg-nome" class="input" required></div>
                        <div class="form-row">
                            <div class="form-group"><label>E-mail Institucional *</label><input type="email" id="reg-email" class="input" required></div>
                            <div class="form-group"><label>SIAPE / Matrícula *</label><input type="text" id="reg-siape" class="input" required></div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Perfil / Cargo *</label>
                                <select id="reg-cargo" class="input">
                                    <option value="Docente">Docente</option>
                                    <option value="Coordenação">Coordenação</option>
                                    <option value="Técnico de Laboratório">Técnico de Laboratório</option>
                                    <option value="Discente">Discente</option>
                                    <option value="Bolsista">Bolsista</option>
                                    <option value="Estagiário">Estagiário</option>
                                    <option value="Secretaria">Secretaria</option>
                                </select>
                            </div>
                            <div class="form-group"><label>Setor / Departamento *</label>
                                <select id="reg-setor" class="input">
                                    ${IAD_DEPARTMENTS.map(d => `<option value="${escapeHTML(d)}">${escapeHTML(d)}</option>`).join('')}
                                    <option value="Secretaria">Secretaria</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group"><label>Senha (mín. 6 caracteres) *</label><input type="password" id="reg-pass" class="input" required></div>
                            <div class="form-group"><label>Confirmar Senha *</label><input type="password" id="reg-pass2" class="input" required></div>
                        </div>
                        <button type="submit" class="btn btn-primary btn-full" id="auth-reg-submit">Enviar Solicitação de Cadastro</button>
                    </form>
                </div>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#auth-close').addEventListener('click', close);

    const feedback = modalRoot.querySelector('#auth-feedback');
    const showFeedback = (msg, type = 'danger') => {
        feedback.className = `banner-alert banner-${type} mb-md`;
        feedback.innerHTML = `<div>${escapeHTML(msg)}</div>`;
    };

    const tabLogin = modalRoot.querySelector('#tab-login-btn');
    const tabReg = modalRoot.querySelector('#tab-reg-btn');
    const formLogin = modalRoot.querySelector('#form-v2-login');
    const formReg = modalRoot.querySelector('#form-v2-register');
    const demoBox = modalRoot.querySelector('#auth-demo-box');

    tabLogin.addEventListener('click', () => {
        tabLogin.classList.add('active');
        tabReg.classList.remove('active');
        formLogin.classList.remove('hidden');
        formReg.classList.add('hidden');
        demoBox?.classList.remove('hidden');
        feedback.className = 'hidden';
    });
    tabReg.addEventListener('click', () => {
        tabReg.classList.add('active');
        tabLogin.classList.remove('active');
        formReg.classList.remove('hidden');
        formLogin.classList.add('hidden');
        demoBox?.classList.add('hidden');
        feedback.className = 'hidden';
    });

    if (showLocalDemo) {
        const enterDemo = async (role) => {
            const btnDocente = modalRoot.querySelector('#btn-demo-docente');
            const btnAdmin = modalRoot.querySelector('#btn-demo-admin');
            if (btnDocente) btnDocente.disabled = true;
            if (btnAdmin) btnAdmin.disabled = true;
            const demoUser = createDemoUser(role);
            authService.salvarSessao(demoUser, false);
            close();
            await hydrateSessionAndRoute(demoUser, { freshLogin: true });
            showToast(`Modo demonstração ativo: ${demoUser.nome}`, 'info');
        };
        modalRoot.querySelector('#btn-demo-docente')?.addEventListener('click', () => enterDemo('docente'));
        modalRoot.querySelector('#btn-demo-admin')?.addEventListener('click', () => enterDemo('admin'));
    }

    formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = modalRoot.querySelector('#auth-login-submit');
        btn.disabled = true;
        btn.textContent = 'Autenticando...';
        const res = await authService.login(
            modalRoot.querySelector('#auth-id').value,
            modalRoot.querySelector('#auth-pass').value,
            modalRoot.querySelector('#auth-keep').checked
        );
        btn.disabled = false;
        btn.textContent = 'Entrar no Sistema';

        if (!res.success) {
            showFeedback(res.message, res.pendente ? 'warning' : 'danger');
            return;
        }
        close();
        await hydrateSessionAndRoute(res.usuario, { freshLogin: true });
        showToast(`Bem-vindo(a), ${res.usuario.nome || res.usuario.email}!`, 'success');
    });

    formReg.addEventListener('submit', async (e) => {
        e.preventDefault();
        const p1 = modalRoot.querySelector('#reg-pass').value;
        const p2 = modalRoot.querySelector('#reg-pass2').value;
        if (p1 !== p2) {
            return showFeedback('As senhas não conferem.', 'danger');
        }
        const btn = modalRoot.querySelector('#auth-reg-submit');
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        const res = await authService.cadastrarUsuario({
            nome: modalRoot.querySelector('#reg-nome').value,
            email: modalRoot.querySelector('#reg-email').value,
            siape: modalRoot.querySelector('#reg-siape').value,
            cargo: modalRoot.querySelector('#reg-cargo').value,
            setor: modalRoot.querySelector('#reg-setor').value,
            senha: p1
        });
        btn.disabled = false;
        btn.textContent = 'Enviar Solicitação de Cadastro';

        if (!res.success) return showFeedback(res.message, 'danger');
        showFeedback(res.message, 'success');
        formReg.reset();
    });
}

// ----------------------------------------------------------------------------
// COMMAND PALETTE (Ctrl+K)
// ----------------------------------------------------------------------------
function openCommandPalette() {
    const groups = getVisibleNavGroups();
    const items = groups.flatMap(g => g.items.map(i => ({ type: 'view', label: i.label, group: g.label, id: i.id, icon: i.icon })));
    if (store.state.sessionUser) {
        items.push({ type: 'action', label: 'Solicitar Reserva de Sala', group: 'Ação Rápida', id: 'new-booking', icon: 'fa-calendar-plus' });
    }

    const modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="cmd-backdrop">
            <div class="modal-card cmd-card">
                <div class="cmd-input-wrap">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="text" id="cmd-search" class="cmd-input" placeholder="Ir para módulo, sala ou ação... (Esc para fechar)" autofocus>
                </div>
                <div class="cmd-results" id="cmd-results"></div>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    const input = modalRoot.querySelector('#cmd-search');
    const resultsEl = modalRoot.querySelector('#cmd-results');

    const renderResults = (term = '') => {
        const norm = normalizeStr(term);
        const filteredViews = items.filter(it => !norm || normalizeStr(`${it.label} ${it.group}`).includes(norm));
        const matchingRooms = norm
            ? (store.state.rooms || []).filter(r => r.reservavel && normalizeStr(`${r.code} ${r.old_name} ${r.location}`).includes(norm)).slice(0, 5)
            : [];

        resultsEl.innerHTML = `
            ${filteredViews.map(it => `
                <button type="button" class="cmd-item" data-cmd-type="${it.type}" data-cmd-id="${it.id}">
                    <i class="fa-solid ${it.icon}"></i>
                    <span>${escapeHTML(it.label)}</span>
                    <small>${escapeHTML(it.group)}</small>
                </button>
            `).join('')}
            ${matchingRooms.map(r => `
                <button type="button" class="cmd-item" data-cmd-type="room" data-cmd-id="${escapeHTML(r.code)}">
                    <i class="fa-solid fa-door-open"></i>
                    <span>Sala ${escapeHTML(r.code)} — ${escapeHTML(r.old_name || r.category)}</span>
                    <small>Agenda / Reserva</small>
                </button>
            `).join('')}
            ${filteredViews.length + matchingRooms.length === 0 ? '<div class="empty-muted p-md">Nenhum comando encontrado.</div>' : ''}
        `;

        resultsEl.querySelectorAll('.cmd-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const { cmdType, cmdId } = btn.dataset;
                close();
                if (cmdType === 'view') navigateTo(cmdId);
                else if (cmdType === 'action' && cmdId === 'new-booking') openBookingModal({}, () => renderCurrentView());
                else if (cmdType === 'room') openBookingModal({ room_code: cmdId }, () => navigateTo('agenda'));
            });
        });
    };

    input.addEventListener('input', (e) => renderResults(e.target.value));
    modalRoot.querySelector('#cmd-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'cmd-backdrop') close();
    });
    renderResults('');
    setTimeout(() => input.focus(), 20);
}

// ----------------------------------------------------------------------------
// TEMA & SIDEBAR RESPONSIVA
// ----------------------------------------------------------------------------
function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || 'light';
    document.documentElement.setAttribute('data-theme', saved);
    updateThemeIcon(saved);
}

function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(THEME_KEY, next);
    updateThemeIcon(next);
}

function updateThemeIcon(theme) {
    const btn = document.getElementById('btn-theme-toggle');
    if (!btn) return;
    btn.innerHTML = theme === 'dark'
        ? '<i class="fa-solid fa-sun"></i>'
        : '<i class="fa-solid fa-moon"></i>';
    btn.title = theme === 'dark' ? 'Alternar para Tema Claro Editorial' : 'Alternar para Tema Escuro';
}

function closeMobileSidebar() {
    document.getElementById('app-sidebar')?.classList.remove('mobile-open');
}

async function hydrateSessionAndRoute(usuario, { freshLogin = false } = {}) {
    store.state.sessionUser = usuario || null;
    store.state.isAdmin = isSecretariaAdmin(usuario);

    if (store.state.isAdmin) {
        await store.loadAllAdminData();
    } else if (usuario) {
        await store.loadUserScopedData(usuario.email);
    } else {
        await store.loadPublicData();
    }

    if (usuario?.is_demo && !isLocalDemoEnabled(supabaseClient.previewMode, window.location?.hostname)) {
        authService.logout();
        store.state.sessionUser = null;
        store.state.isAdmin = false;
        await store.loadPublicData();
    }

    const hashRoute = window.location.hash.replace('#', '').trim().toLowerCase();
    const defaultRoute = store.state.isAdmin ? 'dashboard' : 'agenda';
    const initialRoute = freshLogin && store.state.isAdmin && (!hashRoute || hashRoute === 'agenda')
        ? 'dashboard'
        : (hashRoute || defaultRoute);
    navigateTo(initialRoute);
}

async function boot() {
    initTheme();
    renderAppChrome();

    // Listeners globais do Shell
    document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
    document.getElementById('btn-cmd-palette')?.addEventListener('click', openCommandPalette);
    document.getElementById('btn-sidebar-collapse')?.addEventListener('click', () => {
        document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed');
    });
    document.getElementById('btn-mobile-menu')?.addEventListener('click', () => {
        document.getElementById('app-sidebar')?.classList.toggle('mobile-open');
    });
    document.getElementById('btn-bell')?.addEventListener('click', (e) => {
        e.stopPropagation();
        document.getElementById('bell-popover')?.classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
        const pop = document.getElementById('bell-popover');
        if (pop && !pop.classList.contains('hidden') && !e.target.closest('.bell-wrap')) {
            pop.classList.add('hidden');
        }
    });

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            openCommandPalette();
        } else if (e.key === 'Escape') {
            const modalRoot = document.getElementById('modal-root');
            if (modalRoot && modalRoot.innerHTML) modalRoot.innerHTML = '';
            document.getElementById('bell-popover')?.classList.add('hidden');
            closeMobileSidebar();
        }
    });

    window.addEventListener('hashchange', () => {
        const next = window.location.hash.replace('#', '').trim().toLowerCase();
        if (next && next !== currentRoute) {
            navigateTo(next);
        }
    });

    window.addEventListener('iad-v2-settings-updated', () => {
        renderAppChrome();
    });

    supabaseClient.onPreviewModeChange(() => {
        store.state.previewMode = supabaseClient.previewMode;
        renderAppChrome();
    });

    store.subscribe(() => {
        updateNotificationBell();
    });

    const sessionUser = authService.obterSessao();
    await hydrateSessionAndRoute(sessionUser);
}

document.addEventListener('DOMContentLoaded', boot);
