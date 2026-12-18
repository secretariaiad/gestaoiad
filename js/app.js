/**
 * Orquestrador Principal — Secretaria Virtual IAD v2.0
 * - Roteamento por hash (#dashboard, #agenda, #horarios, #consultas, #secretaria, #moderacao, etc.)
 * - Menu lateral oficial (Admin Secretaria vs. Visitante/Usuário Simples)
 * - Command Palette (Ctrl+K)
 * - Sino de Notificações vivo (incluindo recados não lidos do Mural)
 * - Alternância Tema Claro IAD / Tema Escuro
 * - Autenticação compartilhada com secretaria_usuarios + Preview Mode gracioso
 */

import { store } from './services/store.js';
import { authService, createDemoUser, getUserRoleLabel, isLocalDemoEnabled, isSecretariaAdmin } from './services/auth-service.js';
import { supabaseClient } from './services/supabase-client.js';
import { IAD_DEPARTMENTS } from './data/iad-organs-seed.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderLanding } from './modules/landing.js';
import { renderAgenda, renderHorarios, openBookingModal } from './modules/agenda.js';
import { renderPortalRequests } from './modules/portal-requests.js';
import { renderModeration } from './modules/moderation.js';
import { renderRequisitions, renderInventory, renderContracts } from './modules/operations.js';
import { renderInternships } from './modules/academic-people.js';
import { renderAIAssistant } from './modules/settings-ai.js';
import { renderConsultasHub, renderSecretariaHub } from './modules/hubs.js';
import { escapeHTML, normalizeStr, showToast } from './utils/dom.js';
import { getUnreadNotifications, markNotificationsRead } from './utils/notifications.js';

const THEME_KEY = 'iad_v2_theme';
const SIDEBAR_GROUPS_KEY = 'iad_v2_nav_groups';

let currentRoute = 'inicio';
let routeParams = {};
let isHydratingSession = false;
let openBellNotifications = [];

const ADMIN_DIRECT_SUBROUTES = {
    emprestimos: 'secretaria',
    reunioes: 'secretaria',
    'calendario-2027': 'secretaria',
    'orgaos-pessoas': 'secretaria',
    servidores: 'secretaria',
    bolsistas: 'secretaria',
    interrupcoes: 'secretaria',
    configuracoes: 'secretaria',
    'salas-chaves': 'consultas',
    catalogo: 'consultas'
};

const ADMIN_NAV_GROUPS = [
    {
        id: 'principal',
        label: 'Secretaria do IAD',
        items: [
            { id: 'dashboard', label: 'Painel de Gestão', icon: 'fa-house' },
            { id: 'agenda', label: 'Agendamentos', icon: 'fa-calendar-check', badgeKey: 'bookings' },
            { id: 'almoxarifado', label: 'Almoxarifado', icon: 'fa-boxes-stacked' },
            { id: 'consultas', label: 'Consultas', icon: 'fa-magnifying-glass' },
            { id: 'contratos', label: 'Contratos', icon: 'fa-file-contract' },
            { id: 'estagios', label: 'Estágios', icon: 'fa-graduation-cap' },
            { id: 'horarios', label: 'Horários', icon: 'fa-clock' },
            { id: 'requisicoes', label: 'Requisições', icon: 'fa-clipboard-list' },
            { id: 'secretaria', label: 'Secretaria', icon: 'fa-building-columns' },
            { id: 'assistente-ia', label: 'Assistente IA', icon: 'fa-wand-magic-sparkles' }
        ]
    },
    {
        id: 'controle',
        label: 'Aprovações',
        dividerBefore: true,
        items: [
            { id: 'moderacao', label: 'Moderação', icon: 'fa-user-shield', badgeKey: 'mod' }
        ]
    }
];

const PUBLIC_NAV_GROUPS = [
    {
        id: 'portal',
        label: 'Acesso Público & Solicitações',
        items: [
            { id: 'inicio', label: 'Início', icon: 'fa-house' },
            { id: 'agenda', label: 'Salas Vagas & Agenda', icon: 'fa-calendar-check' },
            { id: 'minhas-solicitacoes', label: 'Minhas Solicitações', icon: 'fa-clipboard-list' }
        ]
    }
];

export function getVisibleNavGroups(isAdmin = store.state.isAdmin) {
    return isAdmin ? ADMIN_NAV_GROUPS : PUBLIC_NAV_GROUPS;
}

export function getAllowedRoutesSet(isAdmin = store.state.isAdmin) {
    const routes = new Set();
    getVisibleNavGroups(isAdmin).forEach(g => g.items.forEach(i => routes.add(i.id)));
    if (isAdmin) {
        Object.keys(ADMIN_DIRECT_SUBROUTES).forEach(r => routes.add(r));
    }
    return routes;
}

export function getDefaultRoute(isAdmin = store.state.isAdmin, sessionUser = store.state.sessionUser) {
    if (isAdmin) return 'dashboard';
    return sessionUser ? 'agenda' : 'inicio';
}

export function getMobileBottomNavItems(isAdmin = store.state.isAdmin, sessionUser = store.state.sessionUser, pendingModCount = 0) {
    if (isAdmin) {
        return [
            { type: 'route', id: 'dashboard', label: 'Painel', icon: 'fa-house' },
            { type: 'route', id: 'agenda', label: 'Agenda', icon: 'fa-calendar-check' },
            { type: 'route', id: 'requisicoes', label: 'Requisições', icon: 'fa-clipboard-list' },
            { type: 'route', id: 'moderacao', label: 'Moderação', icon: 'fa-user-shield', badge: pendingModCount },
            { type: 'action', id: 'menu', label: 'Menu', icon: 'fa-bars' }
        ];
    }
    return [
        { type: 'route', id: 'inicio', label: 'Início', icon: 'fa-house' },
        { type: 'route', id: 'agenda', label: 'Agenda', icon: 'fa-calendar-check' },
        { type: 'route', id: 'minhas-solicitacoes', label: 'Solicitações', icon: 'fa-clipboard-list' },
        sessionUser
            ? { type: 'action', id: 'logout', label: 'Sair', icon: 'fa-right-from-bracket' }
            : { type: 'action', id: 'auth', label: 'Entrar', icon: 'fa-right-to-bracket' }
    ];
}

export function navigateTo(route, params = {}) {
    const allowed = getAllowedRoutesSet();
    const target = allowed.has(route) ? route : getDefaultRoute();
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
    void host.offsetWidth;
    host.classList.add('view-enter');

    switch (currentRoute) {
        case 'inicio':
            renderLanding(host, {
                onOpenAgenda: (initialTab = 'timeline') => navigateTo('agenda', { initialTab }),
                onOpenAuth: () => (store.state.sessionUser ? navigateTo(getDefaultRoute()) : openAuthModal()),
                onToggleTheme: () => toggleTheme()
            });
            break;
        case 'dashboard': renderDashboard(host, navigateTo, routeParams); break;
        case 'moderacao': renderModeration(host, routeParams); break;
        case 'agenda': renderAgenda(host, routeParams); break;
        case 'horarios': renderHorarios(host); break;
        case 'minhas-solicitacoes': renderPortalRequests(host, navigateTo, openAuthModal); break;
        case 'almoxarifado': renderInventory(host); break;
        case 'contratos': renderContracts(host); break;
        case 'estagios': renderInternships(host); break;
        case 'requisicoes': renderRequisitions(host); break;
        case 'assistente-ia': renderAIAssistant(host); break;
        case 'consultas': renderConsultasHub(host, { ...routeParams, onNavigate: navigateTo }); break;
        case 'salas-chaves': renderConsultasHub(host, { tab: 'salas-chaves', ...routeParams, onNavigate: navigateTo }); break;
        case 'catalogo': renderConsultasHub(host, { tab: 'catalogo', ...routeParams, onNavigate: navigateTo }); break;
        case 'secretaria': renderSecretariaHub(host, { ...routeParams, onNavigate: navigateTo }); break;
        case 'emprestimos': renderSecretariaHub(host, { tab: 'emprestimos', ...routeParams, onNavigate: navigateTo }); break;
        case 'reunioes': renderSecretariaHub(host, { tab: 'reunioes', ...routeParams, onNavigate: navigateTo }); break;
        case 'calendario-2027': renderSecretariaHub(host, { tab: 'calendario-2027', ...routeParams, onNavigate: navigateTo }); break;
        case 'orgaos-pessoas': renderSecretariaHub(host, { tab: 'orgaos-pessoas', ...routeParams, onNavigate: navigateTo }); break;
        case 'servidores': renderSecretariaHub(host, { tab: 'servidores', ...routeParams, onNavigate: navigateTo }); break;
        case 'bolsistas': renderSecretariaHub(host, { tab: 'bolsistas', ...routeParams, onNavigate: navigateTo }); break;
        case 'interrupcoes': renderSecretariaHub(host, { tab: 'interrupcoes', ...routeParams, onNavigate: navigateTo }); break;
        case 'configuracoes': renderSecretariaHub(host, { tab: 'configuracoes', ...routeParams, onNavigate: navigateTo }); break;
        default: renderAgenda(host);
    }
}

function renderMobileBottomNav({ isLandingMode, pendingModCount, user, highlightedRoute }) {
    const bottomNav = document.getElementById('mobile-bottom-nav');
    if (!bottomNav) return;

    if (isLandingMode) {
        bottomNav.classList.add('hidden');
        bottomNav.innerHTML = '';
        return;
    }

    const items = getMobileBottomNavItems(store.state.isAdmin, user, pendingModCount);
    bottomNav.classList.remove('hidden');
    bottomNav.innerHTML = items.map(it => {
        const active = it.type === 'route' && highlightedRoute === it.id;
        const badge = it.badge > 0 ? `<span class="mobile-nav-badge">${it.badge}</span>` : '';
        return `
            <button type="button" class="mobile-bottom-btn ${active ? 'active' : ''}" data-mobile-type="${it.type}" data-mobile-id="${it.id}">
                <span class="mobile-bottom-icon">
                    <i class="fa-solid ${it.icon}"></i>
                    ${badge}
                </span>
                <span class="mobile-bottom-label">${escapeHTML(it.label)}</span>
            </button>
        `;
    }).join('');

    bottomNav.querySelectorAll('.mobile-bottom-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const { mobileType, mobileId } = btn.dataset;
            if (mobileType === 'route') {
                navigateTo(mobileId);
            } else if (mobileId === 'menu') {
                toggleMobileSidebar();
            } else if (mobileId === 'auth') {
                openAuthModal();
            } else if (mobileId === 'logout') {
                authService.logout();
                window.location.reload();
            }
        });
    });
}

function renderAppChrome() {
    const s = store.state;
    const user = s.sessionUser;
    const groups = getVisibleNavGroups();
    const isLandingMode = currentRoute === 'inicio' && !user;

    const shell = document.getElementById('app-shell');
    if (shell) {
        shell.classList.toggle('landing-mode', isLandingMode);
    }
    if (isLandingMode) {
        closeMobileSidebar();
    }

    let savedCollapsed = {};
    try { savedCollapsed = JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) || '{}'); } catch (_) {}

    const pendingBookingsCount = (s.bookings || []).filter(b => b.status === 'pendente').length;
    const pendingModCount =
        pendingBookingsCount +
        (s.requisitions || []).filter(r => r.status === 'triagem').length +
        (s.loans || []).filter(l => l.status === 'pre_solicitado').length +
        (s.pendingUsers || []).filter(u => u.status === 'pendente').length;

    const highlightedRoute = ADMIN_DIRECT_SUBROUTES[currentRoute] || currentRoute;

    const navRoot = document.getElementById('sidebar-nav');
    if (navRoot) {
        navRoot.innerHTML = groups.map(group => {
            const isCollapsed = Boolean(savedCollapsed[group.id]);
            return `
                ${group.dividerBefore ? '<hr class="sidebar-divider">' : ''}
                <div class="nav-group ${isCollapsed ? 'collapsed' : ''}" data-group-id="${group.id}">
                    <button type="button" class="nav-group-header" data-toggle-group="${group.id}">
                        <span>${escapeHTML(group.label)}</span>
                        <i class="fa-solid fa-chevron-down nav-group-arrow"></i>
                    </button>
                    <div class="nav-group-items">
                        ${group.items.map(it => {
                            const active = highlightedRoute === it.id;
                            let badgeVal = 0;
                            if (it.badgeKey === 'mod') badgeVal = pendingModCount;
                            else if (it.badgeKey === 'bookings') badgeVal = pendingBookingsCount;
                            const badge = badgeVal > 0 ? `<span class="nav-badge">${badgeVal}</span>` : '';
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
                    <button type="button" class="btn-icon" id="btn-change-own-pwd" title="Alterar minha senha"><i class="fa-solid fa-key"></i></button>
                    <button type="button" class="btn-icon" id="btn-logout" title="Sair da conta"><i class="fa-solid fa-right-from-bracket"></i></button>
                </div>
            `;
            userBox.querySelector('#btn-change-own-pwd')?.addEventListener('click', () => openChangeOwnPasswordModal(user));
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

    const previewBanner = document.getElementById('preview-mode-banner');
    if (previewBanner) {
        previewBanner.classList.toggle('hidden', !s.previewMode);
    }

    renderMobileBottomNav({ isLandingMode, pendingModCount, user, highlightedRoute });
    updateNotificationBell();
}

function isBellPopoverOpen() {
    const pop = document.getElementById('bell-popover');
    return Boolean(pop && !pop.classList.contains('hidden'));
}

function renderBellList(items = []) {
    const list = document.getElementById('bell-list');
    if (!list) return;

    if (items.length === 0) {
        list.innerHTML = '<div class="empty-muted p-md">Tudo em dia! Nenhuma pendência detectada.</div>';
        return;
    }

    list.innerHTML = items.map(n => `
        <button type="button" class="bell-item" data-bell-nav="${escapeHTML(n.targetView)}" data-bell-action="${escapeHTML(n.action || '')}">
            <div class="bell-icon bell-${n.type}"><i class="fa-solid ${n.icon}"></i></div>
            <div>
                <strong>${escapeHTML(n.title)}</strong>
                <div class="text-xs text-muted">${escapeHTML(n.subtitle)}</div>
            </div>
        </button>
    `).join('');

    list.querySelectorAll('[data-bell-nav]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.bellNav;
            const extra = btn.dataset.bellAction === 'open-mural' ? { openMural: true } : {};
            closeBellPopover();
            navigateTo(target, extra);
        });
    });
}

function closeBellPopover() {
    document.getElementById('bell-popover')?.classList.add('hidden');
    openBellNotifications = [];
    updateNotificationBell();
}

function updateNotificationBell() {
    const unread = getUnreadNotifications(store.computeNotifications(), store.state.sessionUser);
    const bellWrap = document.getElementById('bell-wrap');
    const badge = document.getElementById('bell-badge');
    const popoverOpen = isBellPopoverOpen();

    if (badge) {
        badge.textContent = unread.length;
        badge.classList.toggle('hidden', unread.length === 0);
    }

    if (bellWrap) {
        bellWrap.classList.toggle('hidden', unread.length === 0 && !popoverOpen);
    }

    if (!popoverOpen) {
        renderBellList(unread);
    }
}

// ----------------------------------------------------------------------------
// ALTERAR PRÓPRIA SENHA (USUÁRIO LOGADO)
// ----------------------------------------------------------------------------
function openChangeOwnPasswordModal(user) {
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot || !user) return;

    modalRoot.innerHTML = `
        <div class="modal-backdrop active" id="own-pwd-backdrop">
            <div class="modal-card">
                <div class="modal-header">
                    <h3><i class="fa-solid fa-key"></i> Alterar Minha Senha</h3>
                    <button type="button" class="btn-icon" id="own-pwd-close" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="form-own-pwd" class="modal-body form-stack">
                    <div id="own-pwd-feedback" class="hidden"></div>
                    <div class="info-note">
                        Alterando a senha de <strong>${escapeHTML(user.nome || user.email)}</strong> (${escapeHTML(user.email || '')}). Vale também para o sistema DFD.
                    </div>
                    <div class="form-group">
                        <label for="own-cur-pwd">Senha Atual *</label>
                        <input type="password" id="own-cur-pwd" class="input" required autocomplete="current-password">
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label for="own-new-pwd">Nova Senha (mín. 6 caracteres) *</label>
                            <input type="password" id="own-new-pwd" class="input" minlength="6" required autocomplete="new-password">
                        </div>
                        <div class="form-group">
                            <label for="own-new-pwd2">Confirmar Nova Senha *</label>
                            <input type="password" id="own-new-pwd2" class="input" minlength="6" required autocomplete="new-password">
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="own-pwd-cancel">Cancelar</button>
                        <button type="submit" class="btn btn-primary" id="own-pwd-submit"><i class="fa-solid fa-check"></i> Salvar Nova Senha</button>
                    </div>
                </form>
            </div>
        </div>
    `;

    const close = () => { modalRoot.innerHTML = ''; };
    modalRoot.querySelector('#own-pwd-close')?.addEventListener('click', close);
    modalRoot.querySelector('#own-pwd-cancel')?.addEventListener('click', close);
    modalRoot.querySelector('#own-pwd-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'own-pwd-backdrop') close();
    });

    const feedback = modalRoot.querySelector('#own-pwd-feedback');
    const showFb = (msg, type = 'danger') => {
        feedback.className = `banner-alert banner-${type}`;
        feedback.innerHTML = `<div>${escapeHTML(msg)}</div>`;
    };

    modalRoot.querySelector('#form-own-pwd')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (user.is_demo || store.isDemoSession()) {
            showFb('Modo demonstração: alteração de senha desabilitada para contas fictícias.', 'warning');
            return;
        }
        const cur = modalRoot.querySelector('#own-cur-pwd').value;
        const p1 = modalRoot.querySelector('#own-new-pwd').value;
        const p2 = modalRoot.querySelector('#own-new-pwd2').value;
        if (p1 !== p2) {
            showFb('A confirmação da nova senha não confere.', 'danger');
            return;
        }

        const btn = modalRoot.querySelector('#own-pwd-submit');
        btn.disabled = true;
        btn.textContent = 'Salvando...';

        const res = await authService.alterarPropriaSenha(user, cur, p1);
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Salvar Nova Senha';

        if (!res.success) {
            showFb(res.error?.message || 'Não foi possível alterar a senha.', 'danger');
            return;
        }

        close();
        showToast('Sua senha foi alterada com sucesso!', 'success');
    });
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

    if (store.state.isAdmin) {
        items.push(
            { type: 'view', label: 'Empréstimos & Termos', group: 'Secretaria', id: 'emprestimos', icon: 'fa-handshake' },
            { type: 'view', label: 'Reuniões: Convocações → Atas', group: 'Secretaria', id: 'reunioes', icon: 'fa-file-signature' },
            { type: 'view', label: 'Calendário Acadêmico 2027', group: 'Secretaria', id: 'calendario-2027', icon: 'fa-calendar-days' },
            { type: 'view', label: 'Organograma IAD', group: 'Secretaria', id: 'orgaos-pessoas', icon: 'fa-sitemap' },
            { type: 'view', label: 'Servidores', group: 'Secretaria', id: 'servidores', icon: 'fa-users' },
            { type: 'view', label: 'Bolsistas Autorizados', group: 'Secretaria', id: 'bolsistas', icon: 'fa-user-graduate' },
            { type: 'view', label: 'Interrupções Prediais', group: 'Secretaria', id: 'interrupcoes', icon: 'fa-bolt' },
            { type: 'view', label: 'Configurações & Semestres', group: 'Secretaria', id: 'configuracoes', icon: 'fa-sliders' },
            { type: 'view', label: 'Salas do IAD', group: 'Consultas', id: 'salas-chaves', icon: 'fa-door-open' },
            { type: 'view', label: 'Catálogo Telefônico UFJF', group: 'Consultas', id: 'catalogo', icon: 'fa-address-book' }
        );
    }

    if (store.state.sessionUser) {
        items.push({ type: 'action', label: 'Novo Evento / Solicitar Agendamento', group: 'Ação Rápida', id: 'new-booking', icon: 'fa-calendar-plus' });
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
                    <small>Agendamento</small>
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
    const iconHtml = theme === 'dark'
        ? '<i class="fa-solid fa-sun"></i>'
        : '<i class="fa-solid fa-moon"></i>';
    const title = theme === 'dark' ? 'Alternar para Tema Claro' : 'Alternar para Tema Escuro';
    [document.getElementById('btn-theme-toggle'), document.getElementById('landing-theme-toggle')].forEach(btn => {
        if (!btn) return;
        btn.innerHTML = iconHtml;
        btn.title = title;
    });
}

function openMobileSidebar() {
    document.getElementById('app-sidebar')?.classList.add('mobile-open');
    document.getElementById('mobile-drawer-backdrop')?.classList.remove('hidden');
}

function closeMobileSidebar() {
    document.getElementById('app-sidebar')?.classList.remove('mobile-open');
    document.getElementById('mobile-drawer-backdrop')?.classList.add('hidden');
}

function toggleMobileSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;
    if (sidebar.classList.contains('mobile-open')) {
        closeMobileSidebar();
    } else {
        openMobileSidebar();
    }
}

async function hydrateSessionAndRoute(usuario, { freshLogin = false } = {}) {
    isHydratingSession = true;
    try {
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
        const defaultRoute = getDefaultRoute();
        let initialRoute = hashRoute || defaultRoute;
        if (freshLogin) {
            if (store.state.isAdmin) {
                initialRoute = (!hashRoute || hashRoute === 'inicio' || hashRoute === 'agenda') ? 'dashboard' : hashRoute;
            } else if (store.state.sessionUser) {
                initialRoute = (!hashRoute || hashRoute === 'inicio') ? 'agenda' : hashRoute;
            }
        }
        isHydratingSession = false;
        navigateTo(initialRoute);
    } finally {
        isHydratingSession = false;
    }
}

async function boot() {
    initTheme();
    renderAppChrome();

    document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
    document.getElementById('btn-cmd-palette')?.addEventListener('click', openCommandPalette);
    document.getElementById('btn-sidebar-collapse')?.addEventListener('click', () => {
        document.getElementById('app-shell')?.classList.toggle('sidebar-collapsed');
    });
    document.getElementById('btn-mobile-menu')?.addEventListener('click', toggleMobileSidebar);
    document.getElementById('mobile-drawer-backdrop')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('btn-bell')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isBellPopoverOpen()) {
            closeBellPopover();
            return;
        }
        const unread = getUnreadNotifications(store.computeNotifications(), store.state.sessionUser);
        if (unread.length === 0) {
            updateNotificationBell();
            return;
        }
        openBellNotifications = unread;
        renderBellList(openBellNotifications);
        document.getElementById('bell-popover')?.classList.remove('hidden');
        markNotificationsRead(openBellNotifications, store.state.sessionUser);
        const badge = document.getElementById('bell-badge');
        if (badge) {
            badge.textContent = '0';
            badge.classList.add('hidden');
        }
    });
    document.addEventListener('click', (e) => {
        if (isBellPopoverOpen() && !e.target.closest('.bell-wrap')) {
            closeBellPopover();
        }
    });

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            openCommandPalette();
        } else if (e.key === 'Escape') {
            const modalRoot = document.getElementById('modal-root');
            if (modalRoot && modalRoot.innerHTML) modalRoot.innerHTML = '';
            if (isBellPopoverOpen()) closeBellPopover();
            closeMobileSidebar();
        }
    });

    window.addEventListener('hashchange', () => {
        const next = window.location.hash.replace('#', '').trim().toLowerCase() || getDefaultRoute();
        if (next && next !== currentRoute) {
            navigateTo(next);
        }
    });

    window.addEventListener('iad-v2-settings-updated', () => {
        renderAppChrome();
    });

    window.addEventListener('iad-v2-navigate', (e) => {
        if (e?.detail?.route) {
            navigateTo(e.detail.route, e.detail.params || {});
        }
    });

    supabaseClient.onPreviewModeChange(() => {
        store.state.previewMode = supabaseClient.previewMode;
        if (isHydratingSession) {
            document.getElementById('preview-mode-banner')?.classList.toggle('hidden', !store.state.previewMode);
        } else {
            renderAppChrome();
        }
    });

    store.subscribe(() => {
        if (isHydratingSession) {
            updateNotificationBell();
        } else {
            renderAppChrome();
        }
    });

    const sessionUser = authService.obterSessao();
    const initialHash = window.location.hash.replace('#', '').trim().toLowerCase();
    if (!sessionUser && (!initialHash || initialHash === 'inicio')) {
        currentRoute = 'inicio';
        renderAppChrome();
        renderCurrentView();
    }
    await hydrateSessionAndRoute(sessionUser);
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', boot);
}
