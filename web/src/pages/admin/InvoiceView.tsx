import { useEffect, useRef, useState } from "react";
import { buildInvoicePdf, downloadBlob, openForPrint, shareFile } from "../../lib/invoicePdf";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { docT, useI18n } from "../../lib/i18n";
import { fmtDate, money } from "../../lib/format";
import type { Client, Company, Invoice, InvoiceItem } from "../../lib/types";

export function InvoiceDocument({ inv, items, client, company }: { inv: Invoice; items: InvoiceItem[]; client: Client | null; company: Company }) {
  const d = docT(inv.language);
  const L = inv.language;
  const cur = company.currency;
  const brand = company.brand_color || "#2b3d2f";
  const accent = company.accent_color || "#7ed957";
  const terms = Math.round((new Date(inv.due_date).getTime() - new Date(inv.issue_date).getTime()) / 86400000);
  const companyLines = [
    company.address,
    [company.city, company.state].filter(Boolean).join(", ") + (company.zip ? ` ${company.zip}` : ""),
    company.phone, company.email, company.website,
  ].filter((x) => x && x.trim());
  const clientLines = client ? [
    client.contact_name,
    client.address,
    [client.city, client.state].filter(Boolean).join(", ") + (client.zip ? ` ${client.zip}` : ""),
    client.phone, client.email,
  ].filter((x) => x && x.trim()) : [];

  return (
    <div className="relative mx-auto flex min-h-[11in] w-[8.5in] flex-col bg-white text-[13px] leading-relaxed text-slate-700 shadow-xl print:min-h-[10in] print:w-full print:shadow-none" style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}>
      <div style={{ height: 10, background: brand }} />
      <div style={{ height: 4, background: accent }} />
      <div className="flex-1 px-12 pt-10 pb-12 print:px-2">
        {/* cabeçalho */}
        <div className="flex items-start justify-between gap-8">
          <div>
            {company.logo_url
              ? <img src={company.logo_url} alt={company.name} className="mb-3 max-h-28 max-w-[280px] object-contain" />
              : null}
            <div>
              <div className={company.logo_url ? "text-sm font-bold text-slate-900" : "text-xl font-bold text-slate-900"}>{company.name}</div>
              {company.tagline && <div className="text-xs font-medium" style={{ color: brand }}>{company.tagline}</div>}
              {company.owner_name && <div className="text-slate-500">{company.owner_name}</div>}
              {companyLines.map((l) => <div key={l} className="text-slate-500">{l}</div>)}
              {company.tax_id && <div className="text-slate-500">EIN {company.tax_id}</div>}
            </div>
          </div>
          <div className="text-right">
            <div className="text-4xl font-extrabold tracking-tight" style={{ color: brand }}>{d("INVOICE")}</div>
            <table className="mt-3 ml-auto text-right">
              <tbody>
                <tr><td className="pr-4 text-slate-500">{d("invoiceNo")}</td><td className="font-semibold text-slate-900">{inv.number}</td></tr>
                <tr><td className="pr-4 text-slate-500">{d("date")}</td><td className="text-slate-900">{fmtDate(inv.issue_date, L)}</td></tr>
                <tr><td className="pr-4 text-slate-500">{d("due")}</td><td className="text-slate-900">{fmtDate(inv.due_date, L)}</td></tr>
                {terms > 0 && <tr><td className="pr-4 text-slate-500">{d("terms")}</td><td className="text-slate-900">{d("netDays", { n: terms })}</td></tr>}
                {inv.po_number && <tr><td className="pr-4 text-slate-500">{d("po")}</td><td className="text-slate-900">{inv.po_number}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        {/* cliente / local */}
        <div className="mt-10 grid grid-cols-2 gap-8">
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-widest" style={{ color: brand }}>{d("billTo")}</div>
            <div className="text-base font-semibold text-slate-900">{client?.name}</div>
            {clientLines.map((l) => <div key={l}>{l}</div>)}
          </div>
          {inv.job_address && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-widest" style={{ color: brand }}>{d("jobSite")}</div>
              <div className="whitespace-pre-line">{inv.job_address}</div>
            </div>
          )}
        </div>

        {/* itens */}
        <table className="mt-8 w-full border-collapse">
          <thead>
            <tr style={{ background: brand }} className="text-left text-[11px] uppercase tracking-wider text-white">
              <th className="px-3 py-2.5 font-semibold">{d("description")}</th>
              <th className="w-20 px-3 py-2.5 text-right font-semibold">{d("qty")}</th>
              <th className="w-28 px-3 py-2.5 text-right font-semibold">{d("rate")}</th>
              <th className="w-32 px-3 py-2.5 text-right font-semibold">{d("amount")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={n} className="border-b border-slate-200 align-top" style={{ breakInside: "avoid" }}>
                <td className="whitespace-pre-line px-3 py-3 text-slate-900">{i.description}</td>
                <td className="px-3 py-3 text-right">{Number(i.quantity).toLocaleString(L === "pt" ? "pt-BR" : "en-US")}{i.unit ? ` ${i.unit}` : ""}</td>
                <td className="px-3 py-3 text-right">{money(i.unit_price, L, cur)}</td>
                <td className="px-3 py-3 text-right font-medium text-slate-900">{money(Number(i.quantity) * Number(i.unit_price), L, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* totais */}
        <div className="mt-6 flex justify-end" style={{ breakInside: "avoid" }}>
          <table className="w-72">
            <tbody>
              <tr><td className="py-1 text-slate-500">{d("subtotal")}</td><td className="py-1 text-right">{money(inv.subtotal, L, cur)}</td></tr>
              {Number(inv.discount) > 0 && <tr><td className="py-1 text-slate-500">{d("discount")}</td><td className="py-1 text-right">−{money(inv.discount, L, cur)}</td></tr>}
              {Number(inv.tax_rate) > 0 && <tr><td className="py-1 text-slate-500">{d("tax")} ({Number(inv.tax_rate)}%)</td><td className="py-1 text-right">{money(inv.tax_amount, L, cur)}</td></tr>}
              <tr className="border-t-4" style={{ borderColor: accent }}>
                <td className="pt-3 text-base font-bold text-slate-900">{inv.status === "paid" ? d("total") : d("balanceDue")}</td>
                <td className="pt-3 text-right text-xl font-extrabold" style={{ color: brand }}>{money(inv.total, L, cur)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* observações / pagamento */}
        <div className="mt-10 grid grid-cols-2 gap-8" style={{ breakInside: "avoid" }}>
          {company.payment_instructions && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-widest" style={{ color: brand }}>{d("paymentInstructions")}</div>
              <div className="whitespace-pre-line">{company.payment_instructions}</div>
            </div>
          )}
          {inv.notes && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-widest" style={{ color: brand }}>{d("notes")}</div>
              <div className="whitespace-pre-line">{inv.notes}</div>
            </div>
          )}
        </div>
      </div>

      {(inv.status === "paid" || inv.status === "void") && (
        <div className={`pointer-events-none absolute right-16 top-56 rotate-[-14deg] rounded-lg border-4 px-6 py-2 text-4xl font-black tracking-widest opacity-80 ${inv.status === "paid" ? "border-emerald-600 text-emerald-600" : "border-red-500 text-red-500"}`}>
          {inv.status === "paid" ? d("paid") : d("void")}
        </div>
      )}

      <div className="px-12 pb-6 text-center text-[11px] text-slate-400">
        {company.name}{company.phone ? ` · ${company.phone}` : ""}{company.email ? ` · ${company.email}` : ""}
      </div>
    </div>
  );
}

export default function InvoiceView() {
  const { id } = useParams();
  const { company } = useAuth();
  const { t } = useI18n();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [client, setClient] = useState<Client | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("invoices").select("*").eq("id", id).single();
      if (!data) return;
      setInv(data as Invoice);
      const [it, c] = await Promise.all([
        supabase.from("invoice_items").select("*").eq("invoice_id", id).order("position"),
        supabase.from("clients").select("*").eq("id", data.client_id).single(),
      ]);
      setItems((it.data ?? []) as InvoiceItem[]);
      setClient(c.data as Client);
      document.title = `${data.number} — ${c.data?.name ?? ""}`;
    })();
    return () => { document.title = "Evolution Pro"; };
  }, [id]);

  if (!inv || !company) return <div className="p-8 text-slate-500">{t("loading")}</div>;

  return <InvoiceScreen inv={inv} items={items} client={client} company={company} />;
}

function InvoiceScreen({ inv, items, client, company }: { inv: Invoice; items: InvoiceItem[]; client: Client | null; company: Company }) {
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState<"" | "share" | "download" | "print">("");
  const [msg, setMsg] = useState("");
  const filename = `${inv.number}${client?.name ? " - " + client.name : ""}.pdf`.replace(/[\\/:*?"<>|]/g, "");

  // no celular: encolhe o invoice para caber na largura da tela
  useEffect(() => {
    const fit = () => {
      const w = wrap.current?.clientWidth ?? 816;
      setScale(Math.min(1, (w - 16) / 816));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const make = async () => buildInvoicePdf(doc.current!.firstElementChild as HTMLElement);

  const run = async (kind: "share" | "download" | "print") => {
    setBusy(kind); setMsg("");
    try {
      if (kind === "print" && scale === 1 && !(window.matchMedia?.("(display-mode: standalone)").matches)) {
        window.print(); // computador: impressão direta, com qualidade máxima
        return;
      }
      const pdf = await make();
      if (kind === "download") downloadBlob(pdf, filename);
      if (kind === "print") openForPrint(pdf);
      if (kind === "share") {
        const ok = await shareFile(pdf, filename, `${t("invoice")} ${inv.number}`, `${t("invoice")} ${inv.number} — ${company.name}`);
        if (!ok) { downloadBlob(pdf, filename); setMsg(t("pdfShareFallback")); }
      }
    } catch (e) {
      console.error(e);
      setMsg(t("pdfError"));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="min-h-screen bg-slate-200 pb-10 print:bg-white print:pb-0">
      <div className="no-print sticky top-0 z-10 border-b border-slate-300 bg-white/95 px-3 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-[8.5in] flex-wrap items-center gap-2">
          <Link to={`/invoices/${inv.id}`} className="btn-secondary">✏️ {t("editInvoice")}</Link>
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => run("share")} disabled={!!busy}>📤 {busy === "share" ? t("pdfMaking") : t("pdfShare")}</button>
            <button className="btn-secondary" onClick={() => run("download")} disabled={!!busy}>⬇ {busy === "download" ? t("pdfMaking") : t("pdfDownload")}</button>
            <button className="btn-secondary" onClick={() => run("print")} disabled={!!busy}>🖨 {busy === "print" ? t("pdfMaking") : t("printShort")}</button>
          </div>
        </div>
        {msg && <p className="mx-auto mt-2 max-w-[8.5in] text-sm text-slate-600">{msg}</p>}
      </div>
      <div ref={wrap} className="mx-auto mt-4 max-w-[8.5in] px-2 print:mt-0 print:px-0">
        {/* área reservada com a altura já encolhida, para a página não ficar com buraco embaixo */}
        <div style={{ height: scale < 1 ? 1056 * scale + 40 : undefined }} className="print:!h-auto">
          <div ref={doc} style={{ transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: "top left", width: 816 }} className="print:!transform-none">
            <InvoiceDocument inv={inv} items={items} client={client} company={company} />
          </div>
        </div>
      </div>
    </div>
  );
}
