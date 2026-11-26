import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { day, label, money, row, rows, str, type Data } from "./shared";

export async function receiptPdf(receipt: Data, thermal: boolean) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const width = thermal ? 226.77 : 595.28;
  const padding = thermal ? 14 : 48;
  const payments = rows(receipt.payments);
  const height = thermal ? 390 + payments.length * 17 : 841.89;
  let page = document.addPage([width, height]);
  let y = height - padding - 10;
  const ink = rgb(0.1, 0.11, 0.12);
  const knownCharacters = new Set(font.getCharacterSet());
  const safe = (value: string) => Array.from(value.normalize("NFC"), character =>
    character === "₹" || knownCharacters.has(character.codePointAt(0) ?? 0) ? character : " ").join("").replace(/\s+/g, " ").trim();
  function line(value: string, size = 10, strong = false, right = false) {
    const face = strong ? bold : font;
    const measure = (text: string) => face.widthOfTextAtSize(text.replaceAll("₹", ""), size) + (text.split("₹").length - 1) * size * 0.62;
    let part = "";
    for (const word of safe(value).split(" ")) {
      let candidate = part ? `${part} ${word}` : word;
      if (part && measure(candidate) > width - padding * 2) {
        draw(part); candidate = word;
      }
      while (measure(candidate) > width - padding * 2) {
        let end = 1;
        while (measure(candidate.slice(0, end + 1)) <= width - padding * 2) end++;
        draw(candidate.slice(0, end)); candidate = candidate.slice(end);
      }
      part = candidate;
    }
    draw(part);
    function draw(text: string) {
      if (y < padding + 14) { page = document.addPage([width, height]); y = height - padding; }
      let left = right ? width - padding - measure(text) : padding;
      const spans = text.split("₹");
      spans.forEach((span, index) => {
        if (span) page.drawText(span, { x: left, y, size, font: face, color: ink });
        left += face.widthOfTextAtSize(span, size);
        if (index === spans.length - 1) return;
        page.drawSvgPath("M0 1 H8 M0 4 H8 M0 1 C8 1 8 8 0 8 L7 13", {
          x: left, y: y + size * 0.78, scale: size * 0.067, borderColor: ink, borderWidth: 1.13,
        });
        left += size * 0.62;
      });
      y -= size + 5;
    }
  }
  function rule() {
    page.drawLine({ start: { x: padding, y: y + 3 }, end: { x: width - padding, y: y + 3 }, color: rgb(0.77, 0.78, 0.8), thickness: 0.6 });
    y -= 12;
  }
  const seller = row(receipt.seller);
  line(str(seller.name) || "KD Fitness", thermal ? 16 : 27, true);
  if (seller.address) line(str(seller.address));
  if (seller.phone) line(str(seller.phone));
  if (seller.gstin) {
    line(`GSTIN ${str(seller.gstin)}`);
    line(`Place of supply: ${str(seller.supply_state ?? seller.state)} | SAC ${str(seller.sac)}`);
  }
  y -= 8;
  if (receipt.voided_at) line("VOID", 11, true);
  line(`${seller.gstin ? "Tax Invoice No." : "Receipt No."} ${str(receipt.number)}`, 11, true);
  line(day(receipt.issued_on));
  if (receipt.opening_paid_paise != null) line("Opening balance from paper register", 9);
  line(`Member: ${str(receipt.who)}`);
  y -= 8; rule();
  line(str(receipt.item), 11, true);
  if (Number(receipt.discount_paise)) {
    line(`Subtotal  ${money(receipt.subtotal_paise)}`, 10, false, true);
    line(`Discount  ${money(receipt.discount_paise)}`, 10, false, true);
  }
  if (seller.gstin) {
    line(`Taxable value  ${money(receipt.taxable_paise)}`, 10, false, true);
    for (const tax of ["cgst_paise", "sgst_paise", "igst_paise"]) {
      if (Number(receipt[tax])) line(`${label(tax)}  ${money(receipt[tax])}`, 10, false, true);
    }
  }
  line(`Total  ${money(receipt.total_paise)}`, 11, true, true);
  rule();
  const received = Number(receipt.opening_paid_paise ?? 0) + payments.reduce((sum, payment) => sum + Number(payment.amount_paise), 0);
  line(`Amount received  ${money(received)}`, 11, true, true);
  const modes = [...new Set([str(receipt.opening_mode), ...payments.map(payment => str(payment.mode))].filter(Boolean).map(label))];
  if (modes.length) line(`Mode  ${modes.join(", ")}`, 10, false, true);
  if (receipt.opening_paid_paise != null && payments.length > 0) {
    line(`From paper register  ${money(receipt.opening_paid_paise)}`, 9, false, true);
  }
  if (payments.length > 1 || receipt.opening_paid_paise != null) for (const payment of payments) {
    line(`${day(payment.received_at)}  ${label(str(payment.mode))}  ${money(payment.amount_paise)}`, 9, false, true);
  }
  if (!receipt.voided_at) line(`Balance due  ${money(receipt.due_paise)}`, 11, true, true);
  y -= 7;
  line("Thank you", 10);
  if (thermal && document.getPageCount() === 1) {
    const trim = Math.min(0, padding - y);
    page.translateContent(0, trim);
    page.setSize(width, height + trim);
  }
  document.setTitle(`KD Fitness ${str(receipt.number)}`);
  return document.save();
}
