/**
 * Catálogo completo das 101 salas e espaços do Instituto de Artes e Design (IAD / UFJF)
 * Extraído e enriquecido a partir da base oficial do sistema de produção.
 */

const RAW_ROOMS = [
    { oldName: '102', name: 'A01', location: '1º Andar - Bloco A' },
    { oldName: '104', name: 'A02', location: '1º Andar - Bloco A' },
    { oldName: '106', name: 'A03', location: '1º Andar - Bloco A' },
    { oldName: '108', name: 'A04', location: '1º Andar - Bloco A' },
    { oldName: '110', name: 'A05', location: '1º Andar - Bloco A' },
    { oldName: '112', name: 'A06', location: '1º Andar - Bloco A' },
    { oldName: 'D.A', name: 'B01', location: '1º Andar - Bloco B (Diretório Acadêmico)' },
    { oldName: 'Funcionários', name: 'B02', location: 'Copinha que eles almoçam.' },
    { oldName: 'DML 1º Andar', name: 'B03', location: 'Depósito de Material de Limpeza - 1º Andar' },
    { oldName: 'Copa Funcionários', name: 'B04', location: 'Cozinha do pessoal da limpeza' },
    { oldName: '101', name: 'C01', location: '1º Andar - Bloco C' },
    { oldName: 'Sala de Estudos', name: 'C02', location: 'Sala de estudos da música' },
    { oldName: 'Acesso Restrito', name: 'C03', location: 'Salinha embaixo da escada' },
    { oldName: 'NUVEN Design LAB', name: 'C04', location: '1º Andar - Bloco C' },
    { oldName: '107', name: 'C05', location: '1º Andar - Bloco C' },
    { oldName: '109', name: 'C06', location: '1º Andar - Bloco C' },
    { oldName: '111', name: 'C07', location: '1º Andar - Bloco C' },
    { oldName: 'Lab MODA', name: 'D01', location: '1º Andar - Bloco D' },
    { oldName: 'Lab Design', name: 'D02', location: '1º Andar - Bloco D' },
    { oldName: 'Cantina', name: 'D03', location: '1º Andar - Bloco D' },
    { oldName: 'LAPHI', name: 'E01', location: 'Bloco E - Música' },
    { oldName: 'Vigilância', name: 'E02', location: 'Copinha dos vigilantes' },
    { oldName: 'Manutenção', name: 'E03', location: 'Em frente a Maestro' },
    { oldName: 'Maestro', name: 'E04', location: 'Bloco E - Música' },
    { oldName: '113', name: 'E05', location: 'Bloco E - Música' },
    { oldName: '114', name: 'E06', location: 'Musicalização Infantil' },
    { oldName: '116', name: 'E07', location: 'Musicalização Infantil' },
    { oldName: '115', name: 'E08', location: 'Bloco E - Música' },
    { oldName: 'DML Música', name: 'E09', location: 'Quartinho entre os banheiros da Música' },
    { oldName: 'Música 01', name: 'E10', location: 'Bloco E - Música' },
    { oldName: 'Música 02', name: 'E11', location: 'Bloco E - Música' },
    { oldName: 'Música 03', name: 'E12', location: 'Bloco E - Música' },
    { oldName: 'Música 04', name: 'E13', location: 'Bloco E - Música' },
    { oldName: 'Música 05', name: 'E14', location: 'Bloco E - Música' },
    { oldName: 'Música 06', name: 'E15', location: 'Bloco E - Música' },
    { oldName: 'Música 07', name: 'E16', location: 'Bloco E - Música' },
    { oldName: 'Música 08', name: 'E17', location: 'Bloco E - Música' },
    { oldName: 'Música 09', name: 'E18', location: 'Bloco E - Música' },
    { oldName: 'Música 10', name: 'E19', location: 'Bloco E - Música' },
    { oldName: 'Galeria Guaçuí', name: 'F01', location: 'Bloco F - Espaço Cultural' },
    { oldName: 'Estúdio', name: 'F02', location: 'Bloco F - Estúdio de Audiovisual' },
    { oldName: 'Sala de Apoio', name: 'F03', location: 'Salinha de apoio ao estúdio/auditório' },
    { oldName: 'Est. Áudio', name: 'F04', location: 'Bloco F - Estúdio de Áudio' },
    { oldName: 'Auditório', name: 'F05', location: 'Bloco F - Auditório do IAD' },
    { oldName: 'Ilha', name: 'F06', location: 'Bloco F - Ilha de Edição' },
    { oldName: 'Copa Galera', name: 'F07', location: 'Copinha dos Terceirizados da Galeria' },
    { oldName: 'Sala dos Professores', name: 'G01', location: 'Bloco G' },
    { oldName: 'Bach. Artes', name: 'G02', location: 'Bloco G - Colegiado/Coordenação' },
    { oldName: 'História das Artes', name: 'G03', location: 'Bloco G' },
    { oldName: 'Design', name: 'G04', location: 'Bloco G' },
    { oldName: 'Moda', name: 'G05', location: 'Bloco G' },
    { oldName: 'Cinema', name: 'G06', location: 'Bloco G' },
    { oldName: 'Licenc. Artes', name: 'G07', location: 'Bloco G' },
    { oldName: '204', name: 'H01', location: '2º Andar - Bloco H' },
    { oldName: '206', name: 'H02', location: 'Sala fundida com a 204' },
    { oldName: '208', name: 'H03', location: '2º Andar - Bloco H' },
    { oldName: '210', name: 'H04', location: '2º Andar - Bloco H' },
    { oldName: 'Coordenação', name: 'I02', location: '2º Andar - Bloco I' },
    { oldName: 'B.I', name: 'I03', location: '2º Andar - Bloco I' },
    { oldName: 'Artes Visuais', name: 'I04', location: '2º Andar - Bloco I' },
    { oldName: 'Moda', name: 'I05', location: '2º Andar - Bloco I' },
    { oldName: 'Design e Cinema', name: 'I06', location: '2º Andar - Bloco I' },
    { oldName: 'Lab. Cinema', name: 'I07', location: '2º Andar - Bloco I' },
    { oldName: 'INTEGRA', name: 'I08', location: '2º Andar - Bloco I' },
    { oldName: 'LAVIDOC', name: 'I09', location: '2º Andar - Bloco I' },
    { oldName: 'Secretaria', name: 'J01', location: '2º Andar - Bloco J (Secretaria Geral IAD)' },
    { oldName: 'T.I', name: 'J02', location: '2º Andar - Bloco J' },
    { oldName: 'Sala de Reunião', name: 'J03', location: '2º Andar - Bloco J' },
    { oldName: '207', name: 'J04', location: '2º Andar - Bloco J' },
    { oldName: '209', name: 'J05', location: '2º Andar - Bloco J' },
    { oldName: '211', name: 'J06', location: '2º Andar - Bloco J' },
    { oldName: '212', name: 'K01', location: '2º Andar - Bloco K' },
    { oldName: 'Sala de Cinema', name: 'K02', location: '2º Andar - Bloco K' },
    { oldName: 'Manutenção', name: 'K03', location: 'Em frente à sala de cinema' },
    { oldName: 'NUVEN', name: 'K04', location: '2º Andar - Bloco K' },
    { oldName: 'ASPECTO', name: 'K05', location: '2º Andar - Bloco K' },
    { oldName: 'Secretaria PPG', name: 'K06', location: '2º Andar - Bloco K' },
    { oldName: 'Sala de Produção', name: 'K07', location: '2º Andar - Bloco K' },
    { oldName: 'Infocentro', name: 'K08', location: '2º Andar - Bloco K' },
    { oldName: 'DML 2º Andar', name: 'K09', location: '2º Andar - Bloco K' },
    { oldName: 'Biblioteca', name: 'K10', location: '2º Andar - Bloco K' },
    { oldName: 'WC1', name: 'WC1', location: 'Masculino Bloco A' },
    { oldName: 'WC2', name: 'WC2', location: 'Feminino Bloco A' },
    { oldName: 'WC3', name: 'WC3', location: 'Adaptado Bloco A' },
    { oldName: 'WC4', name: 'WC4', location: 'Masculino Bloco C' },
    { oldName: 'WC5', name: 'WC5', location: 'Feminino Bloco C' },
    { oldName: 'WC6', name: 'WC6', location: 'Adaptado Bloco C' },
    { oldName: 'WC7', name: 'WC7', location: 'Feminino Música' },
    { oldName: 'WC8', name: 'WC8', location: 'Feminino Adaptado Música' },
    { oldName: 'WC9', name: 'WC9', location: 'Masculino Música' },
    { oldName: 'WC10', name: 'WC10', location: 'Masculino Adaptado Música' },
    { oldName: 'WC11', name: 'WC11', location: 'Estúdio de Cinema' },
    { oldName: 'WC12', name: 'WC12', location: 'Auditório' },
    { oldName: 'WC13', name: 'WC13', location: 'Sala dos Professores' },
    { oldName: 'WC14', name: 'WC14', location: 'Professoras' },
    { oldName: 'WC15', name: 'WC15', location: 'Professores e TAES' },
    { oldName: 'WC16', name: 'WC16', location: 'Secretaria' },
    { oldName: 'WC17', name: 'WC17', location: 'Feminino 2º andar' },
    { oldName: 'WC18', name: 'WC18', location: 'Feminino Adaptado 2º andar' },
    { oldName: 'WC19', name: 'WC19', location: 'Masculino Adaptado 2º andar' },
    { oldName: 'WC20', name: 'WC20', location: 'Masculino 2º andar' }
];

const NON_RESERVABLE_CODES = new Set([
    'B02', 'B03', 'B04', 'C03', 'D03',
    'E02', 'E03', 'E09', 'F07',
    'I02', 'J01', 'K03', 'K06', 'K09', 'K10'
]);

const SPECIAL_SPACE_CODES = new Set(['F01', 'F02', 'F04', 'F05', 'F06', 'J03', 'K02', 'K08']);

function inferBlock(code) {
    if (code.startsWith('WC')) return 'Sanitários';
    return 'Bloco ' + code.charAt(0);
}

function inferCategory(r) {
    const code = r.name;
    const old = (r.oldName || '').toLowerCase();
    if (code.startsWith('WC')) return 'Sanitário';
    if (old.includes('dml')) return 'DML / Serviço';
    if (old.includes('copa') || old.includes('funcionários') || old.includes('vigilância') || old.includes('cantina')) return 'Apoio / Copa';
    if (old.includes('manutenção') || code === 'C03') return 'Acesso Restrito / Manutenção';
    if (old.includes('secretaria') || old.includes('coordenação') || code === 'J02' || old.includes('biblioteca')) return 'Administrativo';
    if (SPECIAL_SPACE_CODES.has(code)) return 'Espaço Especial';
    if (old.includes('lab') || old.includes('nuven') || old.includes('lavidoc') || old.includes('integra') || old.includes('aspecto') || old.includes('laphi')) return 'Laboratório / Ateliê';
    if (code.startsWith('E') && Number(code.slice(1)) >= 10) return 'Sala de Música';
    return 'Sala de Aula';
}

function inferDepartment(r) {
    const code = r.name;
    const old = (r.oldName || '').toLowerCase();
    if (code.startsWith('E')) return 'Departamento de Música';
    if (old.includes('moda') || old.includes('design') || old.includes('cinema') || code === 'F02' || code === 'F04' || code === 'F06') {
        return 'Departamento de Artes e Design';
    }
    if (old.includes('artes') || code === 'C05' || code === 'C06' || code === 'C07' || code === 'C01') {
        return 'Departamento de Artes Visuais';
    }
    if (code === 'J01') return 'Secretaria da Graduação';
    if (code === 'K06') return 'Secretaria da Pós-Graduação';
    return 'IAD';
}

function inferCapacity(r) {
    if (r.name === 'F05') return 120;
    if (r.name === 'K02') return 45;
    if (r.name === 'J03') return 18;
    if (r.name === 'F01') return 80;
    if (r.name.startsWith('WC') || NON_RESERVABLE_CODES.has(r.name)) return 0;
    if (r.name.startsWith('E') && Number(r.name.slice(1)) >= 10) return 10;
    return 30;
}

export const ROOMS_SEED = RAW_ROOMS.map(r => {
    const isWc = r.name.startsWith('WC');
    const reservavel = !isWc && !NON_RESERVABLE_CODES.has(r.name);
    const isSpecial = SPECIAL_SPACE_CODES.has(r.name);
    return {
        code: r.name,
        old_name: r.oldName,
        block: inferBlock(r.name),
        location: r.location || '',
        category: inferCategory(r),
        department: inferDepartment(r),
        capacity: inferCapacity(r),
        resources: isSpecial ? ['Projetor / Multimídia', 'Sonorização'] : (reservavel ? ['Quadro', 'Tomadas'] : []),
        is_special_space: isSpecial,
        reservavel,
        active: true
    };
});
