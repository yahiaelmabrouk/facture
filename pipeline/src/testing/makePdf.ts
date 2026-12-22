// Builds a tiny valid PDF in memory, for tests only.
// `encrypted: true` adds an /Encrypt dictionary whose password check fails,
// so PDF readers ask for a password.
// `text` writes one line on the first page (Latin-1 characters only), as a text layer.
export function makePdf({ pages = 1, encrypted = false, text = "" } = {}): Buffer {
  const fontRef = pages + 3;
  const contentRef = pages + 4;
  const page = (i: number) =>
    i === 0 && text
      ? `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 ${fontRef} 0 R >> >> /Contents ${contentRef} 0 R >>`
      : "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ")}] /Count ${pages} >>`,
    ...Array.from({ length: pages }, (_, i) => page(i)),
  ];
  if (text) {
    const stream = `BT /F1 8 Tf 10 100 Td (${text.replace(/[\\()]/g, "\\$&")}) Tj ET`;
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  if (encrypted) {
    objects.push(`<< /Filter /Standard /V 1 /R 2 /O <${"01".repeat(32)}> /U <${"02".repeat(32)}> /P -4 >>`);
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const id = `<${"03".repeat(16)}>`;
  const encrypt = encrypted ? ` /Encrypt ${objects.length} 0 R /ID [${id} ${id}]` : "";
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encrypt} >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, "latin1");
}
