// Exports the proposal deck as a PDF: one 1920 x 1200 page per slide, all animations at their end state.
// Usage: node presentation/make-proposal-pdf.mjs   (needs Chrome and an internet connection for the Archivo font)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const src = fs.readFileSync(dir + 'proposal-deck.html', 'utf8');
const PRINT = `<style>
@page { size: 1920px 1200px; margin: 0; }
html, body { overflow: visible !important; height: auto !important; background: #fff !important; }
#stage { position: static !important; transform: none !important; width: 1920px !important; height: auto !important; overflow: visible !important; }
.slide { position: relative !important; inset: auto !important; width: 1920px !important; height: 1200px !important; opacity: 1 !important; visibility: visible !important; transition: none !important; break-after: page; page-break-after: always; }
.pop { opacity: 1 !important; animation: none !important; transform: none !important; }
.seg { animation: none !important; transform: none !important; }
#tdot { animation: none !important; opacity: 1 !important; left: 100% !important; }
#dots, #timer, #tbar, #count, #foot, #laser { display: none !important; }
</style>`;
const html = src.replace('<title>', () => PRINT + '<title>') + '<script>document.querySelectorAll(".slide").forEach((s) => s.classList.add("on"));</script>';
const out = dir + 'proposal-deck.print.html';
fs.writeFileSync(out, html);
const pdf = dir + 'Capture-to-Dynamic-BIM-Proposal-5Nov2026.pdf';
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=15000', '--print-to-pdf=' + pdf, pathToFileURL(out).href], { stdio: 'inherit' });
fs.unlinkSync(out);
console.log('written', pdf, (fs.statSync(pdf).size / 1e6).toFixed(2) + ' MB');
