/**
 * Conversão completa de datas e horários para português por extenso (qualquer ano).
 * Compatível com o padrão oficial das Atas do IAD/UFJF.
 */

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEENS = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

const MONTHS_PT = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
];

const ORDINAL_DAYS_MASC = {
    1: 'primeiro', 2: 'segundo', 3: 'terceiro', 4: 'quarto', 5: 'quinto',
    6: 'sexto', 7: 'sétimo', 8: 'oitavo', 9: 'nono', 10: 'décimo',
    11: 'décimo primeiro', 12: 'décimo segundo', 13: 'décimo terceiro',
    14: 'décimo quarto', 15: 'décimo quinto', 16: 'décimo sexto',
    17: 'décimo sétimo', 18: 'décimo oitavo', 19: 'décimo nono',
    20: 'vigésimo', 21: 'vigésimo primeiro', 22: 'vigésimo segundo',
    23: 'vigésimo terceiro', 24: 'vigésimo quarto', 25: 'vigésimo quinto',
    26: 'vigésimo sexto', 27: 'vigésimo sétimo', 28: 'vigésimo oitavo',
    29: 'vigésimo nono', 30: 'trigésimo', 31: 'trigésimo primeiro'
};

export function numberToTextPT(num, feminine = false) {
    const n = Math.floor(Number(num));
    if (isNaN(n) || n < 0) return '';
    if (n === 0) return 'zero';

    if (n < 10) {
        if (feminine && n === 1) return 'uma';
        if (feminine && n === 2) return 'duas';
        return UNITS[n];
    }
    if (n < 20) return TEENS[n - 10];
    if (n < 100) {
        const ten = Math.floor(n / 10);
        const unit = n % 10;
        return TENS[ten] + (unit > 0 ? ' e ' + numberToTextPT(unit, feminine) : '');
    }
    if (n === 100) return 'cem';
    if (n < 1000) {
        const hundred = Math.floor(n / 100);
        const rest = n % 100;
        return HUNDREDS[hundred] + (rest > 0 ? ' e ' + numberToTextPT(rest, feminine) : '');
    }
    if (n < 1000000) {
        const thousands = Math.floor(n / 1000);
        const rest = n % 1000;
        const prefix = thousands === 1 ? 'mil' : `${numberToTextPT(thousands, false)} mil`;
        if (rest === 0) return prefix;
        const needsAnd = rest < 100 || rest % 100 === 0;
        return `${prefix}${needsAnd ? ' e ' : ' '}${numberToTextPT(rest, feminine)}`;
    }
    return String(n);
}

/**
 * Converte "2026-09-23" -> "aos vinte e três dias do mês de setembro de dois mil e vinte e seis"
 * (ou forma ordinal "ao vigésimo terceiro dia do mês de setembro de dois mil e vinte e seis")
 */
export function dateToExtendedPT(dateStr, { ordinal = false } = {}) {
    if (!dateStr) return '...';
    const d = dateStr instanceof Date ? dateStr : new Date(`${String(dateStr).slice(0, 10)}T12:00:00`);
    if (isNaN(d.getTime())) return '...';

    const day = d.getDate();
    const month = MONTHS_PT[d.getMonth()];
    const yearText = numberToTextPT(d.getFullYear(), false);

    if (ordinal) {
        const ord = ORDINAL_DAYS_MASC[day] || numberToTextPT(day, false);
        return `ao ${ord} dia do mês de ${month} de ${yearText}`;
    }

    if (day === 1) {
        return `ao primeiro dia do mês de ${month} de ${yearText}`;
    }
    return `aos ${numberToTextPT(day, false)} dias do mês de ${month} de ${yearText}`;
}

/**
 * Converte "17:11" -> "dezessete horas e onze minutos"
 * "01:00" -> "uma hora"
 * "00:30" -> "zero hora e trinta minutos" (ou "meia-noite e trinta minutos")
 */
export function timeToExtendedPT(timeStr) {
    if (!timeStr || !String(timeStr).includes(':')) return '...';
    const [hRaw, mRaw] = String(timeStr).split(':');
    const hour = parseInt(hRaw, 10);
    const minute = parseInt(mRaw, 10);
    if (isNaN(hour) || isNaN(minute)) return '...';

    const hourText = hour === 0 ? 'zero' : numberToTextPT(hour, true);
    let result = `${hourText} hora${hour === 1 || hour === 0 ? '' : 's'}`;

    if (minute > 0) {
        const minuteText = numberToTextPT(minute, false);
        result += ` e ${minuteText} minuto${minute === 1 ? '' : 's'}`;
    }
    return result;
}
