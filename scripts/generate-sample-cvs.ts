import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

type SampleCv = {
  fileName: string;
  title: string;
  subtitle: string;
};

const samples: SampleCv[] = [
  {
    fileName: "automation-en.pdf",
    title: "Automation Resume Placeholder",
    subtitle: "Replace this file with your real English automation CV.",
  },
  {
    fileName: "automation-es.pdf",
    title: "CV Automation Placeholder",
    subtitle: "Reemplaza este archivo por tu CV real de automatizacion en espanol.",
  },
  {
    fileName: "data-en.pdf",
    title: "Data Resume Placeholder",
    subtitle: "Replace this file with your real English data CV.",
  },
  {
    fileName: "data-es.pdf",
    title: "CV Data Placeholder",
    subtitle: "Reemplaza este archivo por tu CV real de datos en espanol.",
  },
];

function escapePdfText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildPdf(title: string, subtitle: string) {
  const stream = [
    "BT",
    "/F1 22 Tf",
    "72 720 Td",
    `(${escapePdfText(title)}) Tj`,
    "0 -34 Td",
    "/F1 12 Tf",
    `(${escapePdfText(subtitle)}) Tj`,
    "0 -28 Td",
    "(This placeholder keeps auto-apply file paths valid until you upload your real CV.) Tj",
    "ET",
  ].join("\n");

  const streamLength = Buffer.byteLength(stream, "utf8");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${streamLength} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];

  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}

async function main() {
  const targetDir = path.resolve(process.cwd(), "public", "cvs");
  mkdirSync(targetDir, { recursive: true });

  const force = process.env.FORCE_SAMPLE_CVS === "true";

  for (const sample of samples) {
    const filePath = path.join(targetDir, sample.fileName);

    if (existsSync(filePath) && !force) {
      const current = readFileSync(filePath);
      if (current.length > 0) {
        console.log(`Skipping existing file: ${sample.fileName}`);
        continue;
      }
    }

    writeFileSync(filePath, buildPdf(sample.title, sample.subtitle));
    console.log(`Generated ${sample.fileName}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
