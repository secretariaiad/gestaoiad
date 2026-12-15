import { normalizeStr } from '../utils/dom.js';

export const ACADEMIC_CALENDAR_2027 = {
    year: 2027,
    resolution: 'Resolução CONGRAD/UFJF nº 396/2026',
    resolutionDate: '18 de novembro de 2026',
    campus: 'Campus Juiz de Fora',
    pdfUrl: 'https://www2.ufjf.br/cdara/wp-content/uploads/sites/82/2026/11/resolu%C3%A7%C3%A3o-congrad-1.pdf',
    semesters: [
        {
            id: 'sem1',
            label: '1º Semestre (1º/2027)',
            period: '15/03 a 17/07/2027',
            letivos: 100,
            meta: '100 dias letivos · Notas até 21/07'
        },
        {
            id: 'sem2',
            label: '2º Semestre (2º/2027)',
            period: '16/08 a 18/12/2027',
            letivos: 100,
            meta: '100 dias letivos · Notas até 22/12'
        }
    ],
    items: [
        // Janeiro
        { month: 'Janeiro', semester: 'sem1', category: 'feriado', event: 'Confraternização Universal', date: '01/01' },

        // Fevereiro
        { month: 'Fevereiro', semester: 'sem1', category: 'feriado', event: 'Carnaval e Quarta-feira de Cinzas', date: '08 a 10/02' },
        { month: 'Fevereiro', semester: 'sem1', category: 'matricula', event: 'Matrícula veteranos 1º/2027 (1ª etapa) e prazo de reintegração (15/02)', date: '11 a 15/02' },
        { month: 'Fevereiro', semester: 'sem1', category: 'matricula', event: 'Matrícula veteranos 1º/2027 (2ª etapa)', date: '18 a 20/02' },
        { month: 'Fevereiro', semester: 'sem1', category: 'admin', event: 'Ajuste no plano departamental no SIGA', date: '22/02' },
        { month: 'Fevereiro', semester: 'sem1', category: 'matricula', event: 'Matrícula veteranos 1º/2027 (3ª etapa) e envio da lista de formandos 2º/2026 (JF)', date: '25/02' },

        // Março
        { month: 'Março', letivos: '12 dias letivos', semester: 'sem1', category: 'discente', event: 'Colação de Grau Unificada 2º/2026 (Campus Juiz de Fora)', date: '01 a 05/03' },
        { month: 'Março', semester: 'sem1', category: 'admin', event: 'Ajuste de matrícula pelos Coordenadores (continua até 12/04)', date: '02/03 a 12/04' },
        { month: 'Março', semester: 'sem1', category: 'marco', event: 'Início do 1º Semestre Letivo (1º/2027)', date: '15/03/2027' },
        { month: 'Março', semester: 'sem1', category: 'discente', event: 'Pedido de dispensa de disciplinas (Central de Atendimentos)', date: '17 a 29/03' },
        { month: 'Março', semester: 'sem1', category: 'feriado', event: 'Semana Santa — Paixão de Cristo (26/03) e Recessos letivos (25 e 27/03)', date: '25 a 27/03' },

        // Abril
        { month: 'Abril', letivos: '25 dias letivos', semester: 'sem1', category: 'matricula', event: 'Disciplina isolada: inscrição (08/04) e confirmação (16/04)', date: '08 e 16/04' },
        { month: 'Abril', semester: 'sem1', category: 'admin', event: 'Último dia para reclassificação de ingresso presencial', date: '09/04' },
        { month: 'Abril', semester: 'sem1', category: 'discente', event: 'Inscrição para Colação de Grau 1º/2027 (SIGA) e correção cadastral (até 20/04)', date: '16 a 20/04' },
        { month: 'Abril', semester: 'sem1', category: 'feriado', event: 'Tiradentes', date: '21/04' },
        { month: 'Abril', semester: 'sem1', category: 'admin', event: 'Autorização da inscrição para colação de grau 1º/2027 (Coordenadores, SIGA)', date: '22 a 28/04' },
        { month: 'Abril', semester: 'sem1', category: 'discente', event: 'Último dia para trancamento de disciplina no SIGA', date: '24/04' },

        // Maio
        { month: 'Maio', letivos: '22 dias letivos', semester: 'sem1', category: 'feriado', event: 'Dia do Trabalhador', date: '01/05' },
        { month: 'Maio', semester: 'sem1', category: 'admin', event: 'Envio de projetos vinculados a disciplinas extensionistas à CAEX', date: '12/05' },
        { month: 'Maio', semester: 'sem1', category: 'discente', event: 'Inscrição de Refugiados Políticos para 2º/2027', date: '18 e 19/05' },
        { month: 'Maio', semester: 'sem1', category: 'feriado', event: 'Corpus Christi (27/05) e Recesso letivo (28 e 29/05)', date: '27 a 29/05' },
        { month: 'Maio', semester: 'sem1', category: 'discente', event: 'Prazo para formandos requererem flexibilização curricular no SIGA', date: '31/05' },

        // Junho
        { month: 'Junho', letivos: '26 dias letivos', semester: 'sem1', category: 'admin', event: 'Coordenadores solicitam vagas aos Departamentos para 2º/2027', date: '01/06' },
        { month: 'Junho', semester: 'sem1', category: 'discente', event: 'Pedidos de nova modalidade e habilitação (mesma ABI)', date: '14 e 15/06' },
        { month: 'Junho', semester: 'sem1', category: 'admin', event: 'Departamentos respondem vagas/horários e cadastram turmas 2º/2027 (SIGA); devolução de dispensas à CDARA (SEI)', date: '21/06' },
        { month: 'Junho', semester: 'sem1', category: 'admin', event: 'Coordenadores autorizam aproveitamento/flexibilização de formandos (SIGAX)', date: '25/06' },

        // Julho
        { month: 'Julho', letivos: '15 dias letivos', semester: 'sem1', category: 'admin', event: 'Horário linear 2º/2027: fim da digitação no SIGA (01/07) e divulgação (05/07)', date: '01 e 05/07' },
        { month: 'Julho', semester: 'sem1', category: 'admin', event: 'Envio dos horários dos calouros à CDARA (Coordenadores)', date: '07/07' },
        { month: 'Julho', semester: 'sem1', category: 'marco', event: 'Término do 1º Semestre Letivo (1º/2027) — Total: 100 dias letivos', date: '17/07/2027' },
        { month: 'Julho', semester: 'sem1', category: 'admin', event: 'Último dia para lançamento de notas e regularização de pendências de formandos (1º/2027)', date: '21/07' },
        { month: 'Julho', semester: 'sem2', category: 'matricula', event: 'Matrícula veteranos 2º/2027 (1ª etapa) e prazo de reintegração (01/08)', date: '29/07 a 01/08' },

        // Agosto
        { month: 'Agosto', letivos: '14 dias letivos', semester: 'sem2', category: 'matricula', event: 'Matrícula veteranos 2º/2027 (2ª etapa)', date: '04 e 05/08' },
        { month: 'Agosto', semester: 'sem2', category: 'admin', event: 'Ajuste no plano departamental no SIGA', date: '06/08' },
        { month: 'Agosto', semester: 'sem2', category: 'matricula', event: 'Matrícula veteranos 2º/2027 (3ª etapa)', date: '11 e 12/08' },
        { month: 'Agosto', semester: 'sem2', category: 'marco', event: 'Início do 2º Semestre Letivo (2º/2027)', date: '16/08/2027' },
        { month: 'Agosto', semester: 'sem2', category: 'admin', event: 'Ajuste de matrícula pelos Coordenadores (continua até 03/09)', date: '16/08 a 03/09' },
        { month: 'Agosto', semester: 'sem2', category: 'discente', event: 'Pedido de dispensa de disciplinas (Central de Atendimentos)', date: '18 a 30/08' },
        { month: 'Agosto', semester: 'sem2', category: 'matricula', event: 'Disciplina isolada (presenciais): inscrição (24/08) e confirmação (02/09)', date: '24/08 e 02/09' },

        // Setembro
        { month: 'Setembro', letivos: '24 dias letivos', semester: 'sem2', category: 'admin', event: 'Último dia para reclassificação de candidatos dos processos seletivos', date: '01/09' },
        { month: 'Setembro', semester: 'sem2', category: 'feriado', event: 'Recesso acadêmico (06/09) e Feriado: Independência do Brasil (07/09)', date: '06 e 07/09' },
        { month: 'Setembro', semester: 'sem2', category: 'discente', event: 'Colação de Grau Unificada 1º/2027 (Campus JF; envio lista CDARA em 10/09)', date: '13 a 17/09' },
        { month: 'Setembro', semester: 'sem2', category: 'discente', event: 'Inscrição para Colação de Grau 2º/2027 (SIGA) e correção cadastral (até 21/09)', date: '17 a 21/09' },
        { month: 'Setembro', semester: 'sem2', category: 'admin', event: 'Autorização da inscrição para colação de grau 2º/2027 (Coordenadores, SIGA)', date: '22 a 28/09' },
        { month: 'Setembro', semester: 'sem2', category: 'discente', event: 'Último dia para trancamento de disciplina no SIGA', date: '27/09' },

        // Outubro
        { month: 'Outubro', letivos: '23 dias letivos', semester: 'sem2', category: 'admin', event: 'Envio de projetos vinculados a disciplinas extensionistas à CAEX', date: '04/10' },
        { month: 'Outubro', semester: 'sem2', category: 'feriado', event: 'Recesso acadêmico (11/10) e Feriado: N. Sra. Aparecida (12/10)', date: '11 e 12/10' },
        { month: 'Outubro', semester: 'sem2', category: 'feriado', event: 'Dia do Servidor Público', date: '28/10' },
        { month: 'Outubro', semester: 'sem2', category: 'admin', event: 'Prazo de flexibilização curricular (formandos) e solicitação de vagas aos Deptos para 1º/2028', date: '29/10' },

        // Novembro
        { month: 'Novembro', letivos: '23 dias letivos', semester: 'sem2', category: 'feriado', event: 'Finados', date: '02/11' },
        { month: 'Novembro', semester: 'sem2', category: 'discente', event: 'Pedidos de nova modalidade e habilitação (mesma ABI)', date: '11 e 12/11' },
        { month: 'Novembro', semester: 'sem2', category: 'feriado', event: 'Proclamação da República (15/11) e Consciência Negra (20/11)', date: '15 e 20/11' },
        { month: 'Novembro', semester: 'sem2', category: 'admin', event: 'Departamentos respondem vagas/horários e cadastram turmas 1º/2028 no SIGA', date: '19/11' },
        { month: 'Novembro', semester: 'sem2', category: 'admin', event: 'Devolução de dispensas à CDARA via SEI (22/11) e autorização SIGAX formandos (25/11)', date: '22 e 25/11' },
        { month: 'Novembro', semester: 'sem2', category: 'admin', event: 'Último dia para digitação de horário linear 1º/2028 no SIGA', date: '30/11' },

        // Dezembro
        { month: 'Dezembro', letivos: '16 dias letivos', semester: 'sem2', category: 'admin', event: 'Divulgação de horário linear 1º/2028 (03/12) e envio horários calouros à CDARA (07/12)', date: '03 e 07/12' },
        { month: 'Dezembro', semester: 'sem2', category: 'marco', event: 'Término do 2º Semestre Letivo (2º/2027) — Total: 100 dias letivos', date: '18/12/2027' },
        { month: 'Dezembro', semester: 'sem2', category: 'admin', event: 'Último dia para lançamento de notas e regularização de pendências de formandos (2º/2027)', date: '22/12' },
        { month: 'Dezembro', semester: 'sem2', category: 'feriado', event: 'Natal', date: '25/12' },

        // Jan-Fev/2028
        { month: 'Jan–Fev/2028', semester: 'sem2', category: 'feriado', event: 'Confraternização Universal', date: '01/01/2028' },
        { month: 'Jan–Fev/2028', semester: 'sem2', category: 'discente', event: 'Colação de Grau Unificada 2º/2027 (Campus Juiz de Fora)', date: '07 a 11/02/2028' }
    ]
};

export function filterAcademicCalendarItems(items = ACADEMIC_CALENDAR_2027.items, { filter = 'all', search = '' } = {}) {
    const query = normalizeStr(search);
    return (items || []).filter(item => {
        if (filter === 'sem1' && item.semester !== 'sem1') return false;
        if (filter === 'sem2' && item.semester !== 'sem2') return false;
        if (filter === 'feriados' && item.category !== 'feriado') return false;
        if (filter === 'admin' && item.category !== 'admin') return false;
        if (filter === 'matricula' && item.category !== 'matricula') return false;

        if (!query) return true;
        const haystack = normalizeStr(`${item.month} ${item.event} ${item.date}`);
        return haystack.includes(query);
    });
}
