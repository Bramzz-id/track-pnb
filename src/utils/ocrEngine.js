import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';

// Ubah baris ini saja agar cocok dengan pdfjs-dist v6+ dan terhindar dari error CDN
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

// Ekstrak teks dari Gambar (Hasil Scan Kamera)
export async function extractTextFromImage(imageFile) {
  const { data: { text } } = await Tesseract.recognize(imageFile, 'ind+eng');
  return text.toLowerCase();
}

// Ekstrak teks dari File PDF
export async function extractTextFromPDF(pdfFile) {
  const arrayBuffer = await pdfFile.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => item.str).join(' ');
    fullText += ' ' + pageText;
  }
  return fullText.toLowerCase();
}

// Pencocokan Pola Teks OCR dengan Aturan Database
export function matchOcrWithRules(rawText, rules) {
  let bestMatch = null;
  let highestScore = 0;

  for (const rule of rules) {
    const keywordList = rule.keywords.split(',').map((k) => k.trim().toLowerCase());
    let matchCount = 0;

    for (const kw of keywordList) {
      if (rawText.includes(kw)) {
        matchCount++;
      }
    }

    // Minimal 2 kata kunci cocok agar dianggap valid
    if (matchCount >= 2 && matchCount > highestScore) {
      highestScore = matchCount;
      bestMatch = rule;
    }
  }

  return bestMatch; // Mengembalikan objek aturan jika cocok, atau null jika gagal
}