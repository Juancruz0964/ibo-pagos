import jsPDF from 'jspdf';
import { IBO_LOGO_PNG_BASE64 } from './assets/iboLogoBase64.js';

const fmtMoney = (n) => '$' + Math.round(n || 0).toLocaleString('es-AR');

const fmtFechaDMY = (iso) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
};

const METODO_LABEL = { efectivo: 'Efectivo', transferencia: 'Transferencia', mp: 'Mercado Pago' };

const PAGE_W = 148;
const PAGE_H = 210;
const MARGIN_X = 14;

// Arma el PDF de un comprobante de pago (una o varias cuotas de un mismo
// alumno, cobradas juntas en la misma operación). Devuelve el objeto jsPDF
// -- de ahí se puede descargar (descargarComprobantePDF) o convertir a
// base64 para mandarlo por mail (comprobantePDFBase64).
export function generarComprobantePDF({ alumno, curso, lineas, fecha, nroComprobante }) {
  const doc = new jsPDF({ unit: 'mm', format: [PAGE_W, PAGE_H] });

  const logoW = 16;
  const logoH = logoW * (321 / 222);
  doc.addImage(`data:image/png;base64,${IBO_LOGO_PNG_BASE64}`, 'PNG', MARGIN_X, 14, logoW, logoH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(20, 20, 20);
  doc.text('IBO', MARGIN_X + logoW + 6, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text('Instituto de idiomas', MARGIN_X + logoW + 6, 28);

  const lineaY = 14 + logoH + 6;
  doc.setDrawColor(210, 210, 210);
  doc.line(MARGIN_X, lineaY, PAGE_W - MARGIN_X, lineaY);

  let y = lineaY + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(20, 20, 20);
  doc.text('COMPROBANTE DE PAGO', MARGIN_X, y);

  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text(`Comprobante N°: ${nroComprobante}`, MARGIN_X, y);
  doc.text(`Fecha: ${fmtFechaDMY(fecha)}`, PAGE_W - MARGIN_X, y, { align: 'right' });

  y += 10;
  const campo = (label, valor) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(140, 140, 140);
    doc.text(label.toUpperCase(), MARGIN_X, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 30, 30);
    doc.text(String(valor || '—'), MARGIN_X, y + 5.5);
    y += 13;
  };

  campo('Alumno', `${alumno.apellido}, ${alumno.nombre}`);
  campo('Curso', curso?.nombre || '—');

  y += 2;
  doc.setDrawColor(230, 230, 230);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  y += 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(140, 140, 140);
  doc.text('PERÍODO', MARGIN_X, y);
  doc.text('FORMA DE PAGO', MARGIN_X + 55, y);
  doc.text('MONTO', PAGE_W - MARGIN_X, y, { align: 'right' });
  y += 6;

  let total = 0;
  lineas.forEach(l => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(40, 40, 40);
    doc.text(l.label, MARGIN_X, y);
    doc.text(METODO_LABEL[l.metodo] || l.metodo || '—', MARGIN_X + 55, y);
    doc.text(fmtMoney(l.monto), PAGE_W - MARGIN_X, y, { align: 'right' });
    if (l.parcial) {
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(180, 110, 20);
      doc.text(`Pago parcial · saldo pendiente ${fmtMoney(l.saldo)}`, MARGIN_X, y);
    }
    total += l.monto;
    y += 7;
  });

  y += 4;
  doc.setDrawColor(210, 210, 210);
  doc.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
  y += 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(40, 40, 40);
  doc.text('TOTAL COBRADO', MARGIN_X, y);
  doc.setFontSize(18);
  doc.setTextColor(5, 150, 105);
  doc.text(fmtMoney(total), PAGE_W - MARGIN_X, y, { align: 'right' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(150, 150, 150);
  const disclaimer = 'Este comprobante certifica el pago recibido y no reemplaza una factura. Ante cualquier diferencia, comunicate con el instituto.';
  doc.text(doc.splitTextToSize(disclaimer, PAGE_W - MARGIN_X * 2), MARGIN_X, PAGE_H - 14);

  return doc;
}

// jsPDF da el PDF como "datauristring" con el prefijo data:...;base64, --
// esto saca solo el base64 puro, que es lo que espera MailApp en Apps Script.
export function comprobantePDFBase64(doc) {
  return doc.output('datauristring').split(',')[1];
}

export function descargarComprobantePDF(doc, nombreArchivo) {
  doc.save(nombreArchivo);
}
