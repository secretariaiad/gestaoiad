/**
 * Página Inicial Institucional Criativa (Visitantes & Acesso Público) — Secretaria Virtual IAD v2.0
 * - Identidade Visual Oficial do Manual do IAD (#FDB913, #F7941E, #F15A22, #B11116, #1E1E1E)
 * - Arte geométrica inspirada na Espiral de Fibonacci do Manual do IAD
 * - Card vivo "Agora no IAD" usando computeFreeSlotsForDate (turnos 08h–12h / 14h–18h / 18h–22h)
 * - Suporte completo a Tema Claro / Tema Escuro e responsividade mobile
 */

import { store } from '../services/store.js';
import { computeFreeSlotsForDate } from '../services/calendar-sync.js';
import { escapeHTML, formatDateBR, getDayOfWeekPT, getLocalISODate, toMinutes } from '../utils/dom.js';

export function getCurrentShiftInfo(now = new Date()) {
    const minutes = now.getHours() * 60 + now.getMinutes();
    if (minutes >= 8 * 60 && minutes < 12 * 60) {
        return { label: 'Manhã 08h–12h', code: 'manha', isActiveShift: true, isWithinDayHours: true };
    }
    if (minutes >= 14 * 60 && minutes < 18 * 60) {
        return { label: 'Tarde 14h–18h', code: 'tarde', isActiveShift: true, isWithinDayHours: true };
    }
    if (minutes >= 18 * 60 && minutes < 22 * 60) {
        return { label: 'Noite 18h–22h', code: 'noite', isActiveShift: true, isWithinDayHours: true };
    }
    return {
        label: 'Fora do expediente',
        code: 'fora',
        isActiveShift: false,
        isWithinDayHours: minutes >= 8 * 60 && minutes < 22 * 60
    };
}

export function computeLandingLiveSummary(state, now = new Date()) {
    const todayISO = getLocalISODate(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const shift = getCurrentShiftInfo(now);
    const slots = computeFreeSlotsForDate(todayISO, state);
    const totalReservable = slots.length;

    const freeNowRooms = slots.filter(item => {
        if (!shift.isWithinDayHours) return false;
        const hasOccupiedNow = (item.occupied || []).some(b => {
            const s = toMinutes(b.start);
            const e = toMinutes(b.end);
            return !Number.isNaN(s) && !Number.isNaN(e) && s <= nowMin && e > nowMin;
        });
        return !hasOccupiedNow;
    });

    const freeTodayRooms = slots.filter(item => (item.free || []).length > 0);
    const sampleRooms = (shift.isWithinDayHours ? freeNowRooms : freeTodayRooms)
        .slice(0, 5)
        .map(item => item.room.code);

    return {
        todayISO,
        dayOfWeek: getDayOfWeekPT(todayISO),
        nowHHMM,
        shift,
        totalReservable,
        freeNowCount: freeNowRooms.length,
        freeTodayCount: freeTodayRooms.length,
        sampleRooms
    };
}

function buildFibonacciSpiralSVG() {
    return `
        <svg class="landing-fibonacci-svg" viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <defs>
                <linearGradient id="iadFibGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#FDB913" />
                    <stop offset="35%" stop-color="#F7941E" />
                    <stop offset="72%" stop-color="#F15A22" />
                    <stop offset="100%" stop-color="#B11116" />
                </linearGradient>
                <linearGradient id="iadFibSoft" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#FDB913" stop-opacity="0.22" />
                    <stop offset="50%" stop-color="#F15A22" stop-opacity="0.16" />
                    <stop offset="100%" stop-color="#B11116" stop-opacity="0.24" />
                </linearGradient>
            </defs>

            <!-- Malha áurea construtiva inspirada no Manual do IAD -->
            <g class="fib-grid-squares" stroke="currentColor" stroke-opacity="0.13" stroke-width="1.2">
                <rect x="20" y="18" width="224" height="224" rx="4" />
                <rect x="244" y="18" width="138" height="138" rx="4" />
                <rect x="296" y="156" width="86" height="86" rx="4" />
                <rect x="244" y="189" width="52" height="53" rx="3" />
                <rect x="244" y="156" width="33" height="33" rx="3" />
                <rect x="277" y="156" width="19" height="19" rx="2" />
            </g>

            <!-- Blocos cromáticos proporcionais -->
            <rect x="20" y="18" width="224" height="224" rx="14" fill="url(#iadFibSoft)" />
            <circle cx="244" cy="242" r="14" fill="#FDB913" fill-opacity="0.32" />
            <circle cx="296" cy="156" r="10" fill="#F15A22" fill-opacity="0.28" />
            <circle cx="382" cy="18" r="7" fill="#B11116" fill-opacity="0.45" />

            <!-- Arcos da Espiral de Fibonacci nas cores oficiais -->
            <path class="fib-arc fib-arc-1"
                  d="M 20 242 A 224 224 0 0 1 244 18"
                  stroke="#FDB913" stroke-width="11" stroke-linecap="round" />
            <path class="fib-arc fib-arc-2"
                  d="M 244 18 A 138 138 0 0 1 382 156"
                  stroke="#F7941E" stroke-width="10" stroke-linecap="round" />
            <path class="fib-arc fib-arc-3"
                  d="M 382 156 A 86 86 0 0 1 296 242"
                  stroke="#F15A22" stroke-width="9" stroke-linecap="round" />
            <path class="fib-arc fib-arc-4"
                  d="M 296 242 A 53 53 0 0 1 244 189"
                  stroke="#B11116" stroke-width="8" stroke-linecap="round" />
            <path class="fib-arc fib-arc-5"
                  d="M 244 189 A 33 33 0 0 1 277 156 A 19 19 0 0 1 296 175"
                  stroke="url(#iadFibGrad)" stroke-width="6.5" stroke-linecap="round" />

            <!-- Ponto focal geométrico -->
            <circle cx="277" cy="175" r="5" fill="#1E1E1E" />
            <circle cx="277" cy="175" r="2.2" fill="#FDB913" />
        </svg>
    `;
}

export function renderLanding(container, { onOpenAgenda, onOpenAuth, onToggleTheme } = {}) {
    const isDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
    const isLogged = Boolean(store.state.sessionUser);
    const live = computeLandingLiveSummary(store.state, new Date());

    container.innerHTML = `
        <div class="landing-page">
            <div class="landing-gradient-strip" aria-hidden="true"></div>

            <header class="landing-topbar">
                <div class="landing-topbar-inner">
                    <div class="landing-brand">
                        <div class="landing-brand-logo-frame">
                            <img src="img/logo_iad.jpg" alt="Logo Instituto de Artes e Design - IAD UFJF" class="landing-iad-logo">
                        </div>
                        <div class="landing-brand-text">
                            <strong>INSTITUTO DE ARTES E DESIGN • IAD • UFJF</strong>
                            <span>Secretaria Virtual 2.0</span>
                        </div>
                    </div>

                    <div class="landing-topbar-actions">
                        <img src="img/Logo_da_UFJF.png" alt="Universidade Federal de Juiz de Fora" class="ufjf-mini-logo landing-ufjf-logo">
                        <button type="button" class="btn btn-secondary btn-sm" id="landing-nav-agenda">
                            <i class="fa-solid fa-calendar-check"></i> <span>Consultar Agenda</span>
                        </button>
                        <button type="button" class="btn-icon topbar-icon-btn" id="landing-theme-toggle" title="${isDark ? 'Alternar para Tema Claro' : 'Alternar para Tema Escuro'}" aria-label="Alternar Tema">
                            <i class="fa-solid ${isDark ? 'fa-sun' : 'fa-moon'}"></i>
                        </button>
                        <button type="button" class="btn btn-primary btn-sm" id="landing-nav-auth">
                            <i class="fa-solid ${isLogged ? 'fa-arrow-right-to-bracket' : 'fa-right-to-bracket'}"></i>
                            <span>${isLogged ? 'Acessar Painel' : 'Entrar'}</span>
                        </button>
                    </div>
                </div>
            </header>

            <main class="landing-main">
                <section class="landing-hero">
                    <div class="landing-hero-copy">
                        <span class="landing-eyebrow">
                            <span class="landing-eyebrow-dot"></span>
                            Universidade Federal de Juiz de Fora • Campus Martelos
                        </span>
                        <h1 class="landing-title">Secretaria Virtual do IAD</h1>
                        <p class="landing-lead">
                            O portal integrado do <strong>Instituto de Artes e Design</strong> para consultar horários de aulas e salas disponíveis em tempo real, solicitar reservas de espaços, acompanhar empréstimos de equipamentos, chamados prediais e rotinas da Secretaria.
                        </p>

                        <div class="landing-hero-actions">
                            <button type="button" class="btn landing-cta-primary" id="landing-cta-agenda">
                                <i class="fa-solid fa-calendar-days"></i>
                                Consultar Agenda &amp; Salas Vagas
                            </button>
                            <button type="button" class="btn landing-cta-secondary" id="landing-cta-auth">
                                <i class="fa-solid fa-user-check"></i>
                                ${isLogged ? 'Ir para Minha Área' : 'Entrar / Solicitar Acesso'}
                            </button>
                        </div>

                        <div class="landing-quick-meta">
                            <span><i class="fa-solid fa-door-open"></i> Consulta pública sem login</span>
                            <span><i class="fa-solid fa-clock"></i> Turnos 08h–12h • 14h–18h • 18h–22h</span>
                            <span><i class="fa-solid fa-mobile-screen-button"></i> Otimizado para celular</span>
                        </div>
                    </div>

                    <div class="landing-hero-visual">
                        <div class="landing-spiral-wrap">
                            ${buildFibonacciSpiralSVG()}
                        </div>

                        <aside class="landing-live-card" aria-label="Status em tempo real do IAD">
                            <div class="landing-live-head">
                                <span class="landing-live-pill">
                                    <span class="live-pulse-dot"></span>
                                    Agora no IAD
                                </span>
                                <span class="landing-live-date">${escapeHTML(live.dayOfWeek)} • ${escapeHTML(formatDateBR(live.todayISO))} • ${escapeHTML(live.nowHHMM)}</span>
                            </div>

                            <div class="landing-live-shift-row">
                                <span class="landing-live-label">Turno atual</span>
                                <strong class="landing-live-shift ${live.shift.isActiveShift ? 'active' : ''}">
                                    <i class="fa-regular fa-clock"></i> ${escapeHTML(live.shift.label)}
                                </strong>
                            </div>

                            <div class="landing-live-metric">
                                <div class="landing-live-number">${live.shift.isWithinDayHours ? live.freeNowCount : live.freeTodayCount}</div>
                                <div class="landing-live-metric-text">
                                    <strong>
                                        ${live.shift.isWithinDayHours
                                            ? `de ${live.totalReservable} salas reserváveis livres agora`
                                            : `salas com horários livres hoje (de ${live.totalReservable})`}
                                    </strong>
                                    <span>Calculado sobre a grade semestral e eventos confirmados.</span>
                                </div>
                            </div>

                            ${live.sampleRooms.length > 0 ? `
                            <div class="landing-live-rooms">
                                ${live.sampleRooms.map(code => `<span class="landing-room-chip">${escapeHTML(code)}</span>`).join('')}
                                ${(live.shift.isWithinDayHours ? live.freeNowCount : live.freeTodayCount) > live.sampleRooms.length
                                    ? `<span class="landing-room-chip more">+${(live.shift.isWithinDayHours ? live.freeNowCount : live.freeTodayCount) - live.sampleRooms.length}</span>`
                                    : ''}
                            </div>
                            ` : ''}

                            <button type="button" class="landing-live-link" id="landing-live-vagos">
                                <span>Consultar salas vagas agora</span>
                                <i class="fa-solid fa-arrow-right"></i>
                            </button>
                        </aside>
                    </div>
                </section>

                <section class="landing-features-section" aria-label="Funcionalidades por perfil">
                    <div class="landing-section-head">
                        <span class="eyebrow-tag"><i class="fa-solid fa-compass"></i> Acesso por Perfil</span>
                        <h2>Tudo o que você pode fazer no sistema</h2>
                        <p class="subtitle">Interface direta para visitantes, docentes, discentes, técnicos e equipe administrativa do IAD.</p>
                    </div>

                    <div class="landing-cards-grid">
                        <article class="landing-feature-card feature-card-clickable" id="landing-card-agenda" tabindex="0" role="button">
                            <div class="landing-card-accent accent-yellow"></div>
                            <div class="landing-card-top">
                                <div class="landing-card-icon"><i class="fa-solid fa-calendar-check"></i></div>
                                <span class="badge badge-amber">Sem login</span>
                            </div>
                            <h3>Agenda &amp; Salas Vagas</h3>
                            <p>Consulte a timeline completa das 08h às 22h, aulas da grade, eventos institucionais e salas livres em tempo real.</p>
                            <span class="landing-card-cta">Abrir Agenda Pública <i class="fa-solid fa-arrow-right"></i></span>
                        </article>

                        <article class="landing-feature-card">
                            <div class="landing-card-accent accent-orange"></div>
                            <div class="landing-card-top">
                                <div class="landing-card-icon"><i class="fa-solid fa-door-open"></i></div>
                                <span class="badge badge-orange">Docentes &amp; Equipe</span>
                            </div>
                            <h3>Reservas de Espaços</h3>
                            <p>Solicite reservas pontuais ou recorrentes para salas, ateliês e Auditório Geraldo Pereira (F05) com checagem de conflitos.</p>
                        </article>

                        <article class="landing-feature-card">
                            <div class="landing-card-accent accent-red-orange"></div>
                            <div class="landing-card-top">
                                <div class="landing-card-icon"><i class="fa-solid fa-screwdriver-wrench"></i></div>
                                <span class="badge badge-terracotta">Acompanhamento</span>
                            </div>
                            <h3>Equipamentos &amp; Manutenção</h3>
                            <p>Registre pré-solicitações de empréstimo de equipamentos e acompanhe chamados prediais encaminhados à PROINFRA.</p>
                        </article>

                        <article class="landing-feature-card">
                            <div class="landing-card-accent accent-dark"></div>
                            <div class="landing-card-top">
                                <div class="landing-card-icon"><i class="fa-solid fa-building-columns"></i></div>
                                <span class="badge badge-charcoal">Administração IAD</span>
                            </div>
                            <h3>Gestão da Secretaria</h3>
                            <p>Moderação unificada, almoxarifado, contratos, estágios, organograma com portarias, convocações, atas SEI e Assistente IA.</p>
                        </article>
                    </div>
                </section>
            </main>

            <footer class="landing-footer">
                <div class="landing-footer-inner">
                    <div class="landing-footer-brand">
                        <span class="landing-footer-bar"></span>
                        <strong>Instituto de Artes e Design – UFJF</strong>
                    </div>
                    <p>Campus Universitário, Bairro Martelos • Juiz de Fora – MG • CEP 36036-330 • <a href="mailto:secretaria.iad@ufjf.br">secretaria.iad@ufjf.br</a></p>
                </div>
            </footer>
        </div>
    `;

    const goAgenda = (tab = 'timeline') => {
        if (typeof onOpenAgenda === 'function') {
            onOpenAgenda(tab);
        }
    };
    const goAuth = () => {
        if (typeof onOpenAuth === 'function') {
            onOpenAuth();
        } else if (isLogged) {
            goAgenda('timeline');
        }
    };

    container.querySelector('#landing-nav-agenda')?.addEventListener('click', () => goAgenda('timeline'));
    container.querySelector('#landing-cta-agenda')?.addEventListener('click', () => goAgenda('timeline'));
    container.querySelector('#landing-live-vagos')?.addEventListener('click', () => goAgenda('vagos'));
    container.querySelector('#landing-card-agenda')?.addEventListener('click', () => goAgenda('timeline'));
    container.querySelector('#landing-card-agenda')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            goAgenda('timeline');
        }
    });

    container.querySelector('#landing-nav-auth')?.addEventListener('click', goAuth);
    container.querySelector('#landing-cta-auth')?.addEventListener('click', goAuth);

    container.querySelector('#landing-theme-toggle')?.addEventListener('click', () => {
        if (typeof onToggleTheme === 'function') {
            onToggleTheme();
        }
        const nowDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
        const btn = container.querySelector('#landing-theme-toggle');
        if (btn) {
            btn.innerHTML = `<i class="fa-solid ${nowDark ? 'fa-sun' : 'fa-moon'}"></i>`;
            btn.title = nowDark ? 'Alternar para Tema Claro' : 'Alternar para Tema Escuro';
        }
    });
}
