// Gera o PDF do invoice no próprio aparelho (sem servidor), a partir do
// documento já montado na tela. Formato Carta (EUA), várias páginas se precisar.
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export async function buildInvoicePdf(el: HTMLElement): Promise<Blob> {
  // mede o documento no tamanho real (8.5in = 816 px), sem zoom da tela
  const clone = el.cloneNode(true) as HTMLElement;
  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-10000px;top:0;width:816px;background:#fff;z-index:-1";
  clone.style.transform = "none";
  clone.style.width = "816px";
  clone.style.minHeight = "1056px";
  clone.style.boxShadow = "none";
  holder.appendChild(clone);
  document.body.appendChild(holder);
  try {
    // espera a logo e as fontes carregarem
    await Promise.all([...clone.querySelectorAll("img")].map((img) =>
      img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })));
    if (document.fonts?.ready) await document.fonts.ready;

    // logos em SVG não aparecem no PDF: converte para PNG antes de capturar
    for (const img of [...clone.querySelectorAll("img")]) {
      if (!/\.svg(\?|$)/i.test(img.src) && !img.src.startsWith("data:image/svg")) continue;
      try { img.src = await svgToPng(img.src, img.getBoundingClientRect().width || 300, img.getBoundingClientRect().height || 120); }
      catch { /* mantém a original */ }
    }
    await Promise.all([...clone.querySelectorAll("img")].map((img) =>
      img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })));

    const canvas = await html2canvas(clone, { scale: 2, useCORS: true, backgroundColor: "#ffffff", windowWidth: 816 });
    const pdf = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait", compress: true });
    const pageW = pdf.internal.pageSize.getWidth();   // 612 pt
    const pageH = pdf.internal.pageSize.getHeight();  // 792 pt
    const pxPerPage = Math.floor(canvas.width * (pageH / pageW));

    let y = 0, page = 0;
    while (y < canvas.height) {
      const h = Math.min(pxPerPage, canvas.height - y);
      const slice = document.createElement("canvas");
      slice.width = canvas.width; slice.height = h;
      slice.getContext("2d")!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (page > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pageW, (h * pageW) / canvas.width);
      y += h; page++;
      // não cria página só com sobra em branco
      if (canvas.height - y < 40) break;
    }
    return pdf.output("blob");
  } finally {
    holder.remove();
  }
}

async function svgToPng(src: string, w: number, h: number): Promise<string> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
  const ratio = (img.naturalWidth || w) / (img.naturalHeight || h);
  const outW = Math.round(Math.max(w, 300) * 3);
  const outH = Math.round(outW / ratio);
  const c = document.createElement("canvas");
  c.width = outW; c.height = outH;
  c.getContext("2d")!.drawImage(img, 0, 0, outW, outH);
  return c.toDataURL("image/png");
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Abre o menu de compartilhar do aparelho (WhatsApp, E-mail…). Devolve false se não houver suporte. */
export async function shareFile(blob: Blob, filename: string, title: string, text: string) {
  const file = new File([blob], filename, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title, text }); return true; }
    catch (e) { if ((e as Error).name === "AbortError") return true; }
  }
  return false;
}

/** Abre o PDF numa aba nova para imprimir (funciona também no iPhone). */
export function openForPrint(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank");
  if (!w) window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
