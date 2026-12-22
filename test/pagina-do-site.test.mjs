/**
 * Conteúdo estático do site (sem navegador): as abas que existem, o texto
 * escrito com "-" em vez de travessão e o HTML dentro do que a política de
 * segurança de public/_headers aceita. Uso: npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PUBLICO = new URL('../public/', import.meta.url);
const ler = (arquivo) => fs.readFileSync(new URL(arquivo, PUBLICO), 'utf8');
const pagina = ler('index.html');

// Abas do site: Monitor, Histórico e Desativadas. A aba Grade horária, com a
// impressão da grade e o arquivo DOCX, não existe mais.
const abas = Array.from(pagina.matchAll(/class="view-tab[^"]*" data-view="([^"]+)"/g), (achado) => achado[1]);
assert.deepEqual(abas, ['monitor', 'historico', 'desativadas']);
for (const resto of ['data-view="grade"', 'gradeView', 'Grade horária', 'printDocument', 'printSchedule', '@media print', 'docxDialog', 'generateDocx', 'DOCX', 'curriculo']) {
  assert.ok(!pagina.includes(resto), `sobrou da aba Grade horária: ${resto}`);
}

// Todo texto do site usa "-" no lugar de travessão (— e –), inclusive o que o
// JavaScript monta, como os horários "seg 11:10-12:50". O travessão também
// chegaria à tela escrito como escape (—) ou entidade (&mdash;); escapes só
// aparecem nas classes das expressões que leem o Júpiter, que começam por
// hífen: [-–—·:].
const CLASSE_DE_LEITURA = /\[-(?:\\u201[34])+[^\]\n]*\]/g;
const TRAVESSAO_ESCRITO = /\\u201[34]|\\u\{201[34]\}|&[mn]dash;|&#821[12];|&#x201[34];/i;
const comTravessao = [];
for (const arquivo of fs.readdirSync(PUBLICO)) {
  ler(arquivo).split('\n').forEach((linha, indice) => {
    if (/[–—]/.test(linha) || TRAVESSAO_ESCRITO.test(linha.replace(CLASSE_DE_LEITURA, ''))) comTravessao.push(`public/${arquivo}:${indice + 1}`);
  });
}
assert.deepEqual(comTravessao, [], `travessão em ${comTravessao.join(', ')}`);

// A política de segurança só libera script e estilo em arquivo do próprio site.
// O que estivesse dentro do HTML seria bloqueado pelo navegador sem aviso.
const politica = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
assert.ok(ler('_headers').endsWith(`\n/*\n  Content-Security-Policy: ${politica}\n  X-Content-Type-Options: nosniff\n`), 'public/_headers não aplica a política a todos os arquivos');
assert.ok(!/<style\b/i.test(pagina), 'estilo dentro do HTML');
for (const [marca] of pagina.matchAll(/<script\b[^>]*>/gi)) assert.match(marca, /\ssrc="[^":]+"/, 'script dentro do HTML');
for (const arquivo of ['index.html', 'pagina.js']) assert.ok(!/<[a-z][^>]*\s(?:style|on[a-z]+)=/i.test(ler(arquivo)), `style="" ou on...="" em public/${arquivo}`);

// Todo arquivo que a página pede existe em public/.
for (const [, arquivo] of pagina.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="([^"]+)"/gi)) assert.ok(fs.existsSync(new URL(arquivo, PUBLICO)), `public/${arquivo} não existe`);

console.log('ok - site: abas Monitor, Histórico e Desativadas, texto sem travessão, política de segurança');
