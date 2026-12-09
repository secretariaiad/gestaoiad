/**
 * Exportação oficial de Atas e Convocações (.docx + HTML limpo para SEI/UFJF)
 */

import { escapeHTML } from '../utils/dom.js';

/**
 * Constrói HTML limpo e compatível com o editor do SEI/UFJF (sem classes externas ou estilos sujos).
 */
export function buildCleanSEIHtml({ title, paragraphs = [] }) {
    const cleanParas = paragraphs
        .map(p => String(p || '').trim())
        .filter(Boolean)
        .map(p => `<p style="text-align: justify; font-family: Arial, sans-serif; font-size: 12pt; line-height: 1.5; margin: 0 0 10pt 0;">${escapeHTML(p).replace(/\n/g, '<br>')}</p>`)
        .join('\n');

    return `<h2 style="text-align: center; font-family: Arial, sans-serif; font-size: 12pt; font-weight: bold; margin: 0 0 14pt 0;">${escapeHTML(title)}</h2>\n${cleanParas}`;
}

export async function copyCleanSEIHtml({ title, paragraphs }) {
    const html = buildCleanSEIHtml({ title, paragraphs });
    const plain = `${title}\n\n${paragraphs.filter(Boolean).join('\n\n')}`;

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
            try {
                const item = new ClipboardItem({
                    'text/html': new Blob([html], { type: 'text/html' }),
                    'text/plain': new Blob([plain], { type: 'text/plain' })
                });
                await navigator.clipboard.write([item]);
                return { success: true, mode: 'rich-html' };
            } catch (_) {
                // fallback para writeText abaixo
            }
        }
        await navigator.clipboard.writeText(plain);
        return { success: true, mode: 'plain-text' };
    }
    throw new Error('Área de transferência indisponível neste navegador.');
}

/**
 * Exporta documento .docx usando window.docx (ou fallback .doc HTML compatível com Word/LibreOffice)
 */
export async function exportMeetingDocx({ filename, title, paragraphs = [] }) {
    const cleanParas = paragraphs.map(p => String(p || '').trim()).filter(Boolean);

    if (typeof window !== 'undefined' && window.docx) {
        const { Document, Packer, Paragraph, TextRun, AlignmentType } = window.docx;

        const children = [
            new Paragraph({
                children: [new TextRun({ text: title, bold: true, font: 'Arial', size: 24 })],
                alignment: AlignmentType.CENTER,
                spacing: { after: 280 }
            }),
            ...cleanParas.flatMap(block =>
                block.split('\n').map(line =>
                    new Paragraph({
                        children: [new TextRun({ text: line, font: 'Arial', size: 24 })],
                        alignment: AlignmentType.JUSTIFIED || AlignmentType.BOTH,
                        spacing: { after: 180, line: 320 }
                    })
                )
            )
        ];

        const doc = new Document({
            sections: [{ properties: {}, children }]
        });

        const blob = await Packer.toBlob(doc);
        triggerDownload(blob, filename.endsWith('.docx') ? filename : `${filename}.docx`);
        return { success: true, format: 'docx' };
    }

    // Fallback offline caso o CDN da biblioteca docx esteja inacessível
    const htmlDoc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta charset="utf-8"><title>${escapeHTML(title)}</title></head>
<body style="font-family: Arial, sans-serif; font-size: 12pt;">
${buildCleanSEIHtml({ title, paragraphs: cleanParas })}
</body></html>`;
    const blob = new Blob(['\ufeff', htmlDoc], { type: 'application/msword' });
    const docName = filename.replace(/\.docx$/i, '') + '.doc';
    triggerDownload(blob, docName);
    return { success: true, format: 'doc-fallback' };
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
