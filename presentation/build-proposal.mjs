// Builds the MID 3020 research-proposal deck (5 Nov 2026): same stage, type and cards as the pitched-roof decks, no data to embed.
import fs from 'node:fs';
const h = fs.readFileSync(new URL('./proposal-deck.src.html', import.meta.url), 'utf8');
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700;800&display=swap">';
fs.writeFileSync(new URL('./proposal-deck.fragment.html', import.meta.url), h.replace('</title>', () => '</title><meta name="claude:viewport-fit-sides" content="cover">' + FONT));
fs.writeFileSync(new URL('./proposal-deck.html', import.meta.url), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONT + h);
console.log('built', (h.length / 1e3).toFixed(0) + ' KB');
