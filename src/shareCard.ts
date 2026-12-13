/** Cartão de 1200×630 para redes sociais. Só números do relatório: nada de nomes, caminhos ou conversas. */
import { formatNumber, t } from './language.js';
import { percent, short, type XrayReport } from './xray.js';

const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 72;
const BAR = WIDTH - MARGIN * 2;
const FONT = `font-family="'Segoe UI', 'Helvetica Neue', 'DejaVu Sans', Arial, sans-serif"`;

function text(x: number, y: number, size: number, fill: string, value: string, extra = ''): string {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${FONT} ${extra}>${value}</text>`;
}

/** Segunda linha do cartão: o resultado medido, se houver; senão a simulação. */
function result(r: XrayReport): string {
  const since = r.sinceAutoCompact;
  if (since && since.change < 0) {
    return t(`Com resumo automático: ${-since.change}% menos por chamada`, `With automatic summaries: ${-since.change}% less per call`);
  }
  if (!r.autoCompact.reduction) return '';
  return t(
    `Resumo automático cortaria cerca de ${r.autoCompact.reduction}% da entrada (simulação)`,
    `Automatic summaries would cut input by about ${r.autoCompact.reduction}% (simulated)`,
  );
}

export function shareCard(r: XrayReport): string {
  const total = Object.values(r.tokens).reduce((a, b) => a + b, 0);
  const usage = t(
    `${short(total)} de tokens em ${r.days} dias, ${formatNumber(r.calls)} chamadas`,
    `${short(total)} tokens in ${r.days} days, ${formatNumber(r.calls)} calls`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<rect width="${WIDTH}" height="${HEIGHT}" fill="#10151c"/>
${text(MARGIN - 8, 230, 190, '#ffb454', percent(r.rereadPercent), 'font-weight="700"')}
${text(MARGIN, 305, 38, '#f2f4f7', t('dos meus tokens de IA foram a mesma conversa sendo relida', 'of my AI tokens were the same conversation, read again'))}
<rect x="${MARGIN}" y="350" width="${BAR}" height="26" fill="#2f3b4a"/>
<rect x="${MARGIN}" y="350" width="${Math.round((BAR * r.rereadPercent) / 100)}" height="26" fill="#ffb454"/>
${text(MARGIN, 440, 30, '#7ee0b5', result(r))}
${text(MARGIN, 486, 26, '#9aa7b6', usage)}
${text(MARGIN, 572, 30, '#f2f4f7', 'npx compress-token', 'font-weight="600"')}
${text(WIDTH - MARGIN, 572, 24, '#9aa7b6', 'github.com/F7BRASIL/Compress-token', 'text-anchor="end"')}
</svg>`;
}
