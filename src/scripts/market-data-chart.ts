export type Candle = [string, number, number, number, number, number];
type Endpoint = [string, number];
export interface Channel {
  timeframe: string;
  channel_type: string;
  rolling_quality_score: number;
  r_squared: number;
  channel_width: number;
  containment_rate: number;
  window_start_time: string;
  window_end_time: string;
  coordinates: { lower: [Endpoint, Endpoint]; upper: [Endpoint, Endpoint] };
}
export interface Zone {
  level_type: string;
  level_price: number;
  zone_low: number;
  zone_high: number;
  touch_count: number;
  validation_score: number;
  first_touch: string;
  last_touch: string;
}
export interface Trade {
  trade_number: number;
  entry_timestamp: string;
  outcome: string;
  r_multiple: number;
  cumulative_r: number;
  drawdown_r: number;
}

const namespace = 'http://www.w3.org/2000/svg';
const colors = { navy: '#0f172a', grid: '#cbd5e1', text: '#475569', up: '#137c74', down: '#a6531c', blue: '#2563eb' };
type Attributes = Record<string, string | number>;

function element<K extends keyof SVGElementTagNameMap>(parent: SVGElement, tag: K, attributes: Attributes = {}, text?: string) {
  const node = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function frame(svg: SVGSVGElement) {
  const width = Math.max(180, svg.clientWidth);
  const height = Math.max(180, svg.clientHeight);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const left = 12;
  const top = 16;
  const right = width - 54;
  const bottom = height - 32;
  const plot = element(svg, 'g');
  const clipId = svg.id + '-clip';
  const clip = element(element(svg, 'defs'), 'clipPath', { id: clipId });
  element(clip, 'rect', { x: left, y: top, width: right - left, height: bottom - top });
  const layer = element(svg, 'g', { 'clip-path': `url(#${clipId})` });
  return { width, height, left, top, right, bottom, plot, layer };
}

type Frame = ReturnType<typeof frame>;

function verticalScale(f: Frame, values: number[]) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = (high - low || 1) * 0.08;
  const min = low - padding;
  const max = high + padding;
  const y = (value: number) => f.bottom - (value - min) / (max - min) * (f.bottom - f.top);
  for (let i = 0; i <= 4; i++) {
    const value = min + (max - min) * i / 4;
    const py = y(value);
    element(f.plot, 'line', { x1: f.left, x2: f.right, y1: py, y2: py, stroke: colors.grid });
    element(f.plot, 'text', { x: f.right + 4, y: py + 4, fill: colors.text, 'font-size': 11 }, value.toFixed(2));
  }
  return y;
}

const utcLabel = (time: string) => time.slice(5, 10) + ' ' + time.slice(11, 16);

export interface ChartData {
  candles: Candle[];
  channels: Channel[];
  zones: Zone[];
  zoneStart: number;
  trades: Trade[];
  interval: number;
}

/** Draw only the visible candle window. All analytical coordinates come from the report. */
export function drawCandles(svg: SVGSVGElement, data: ChartData, start: number, count: number) {
  const f = frame(svg);
  const rows = data.candles.slice(start, start + count);
  if (!rows.length) return null;
  const first = Date.parse(rows[0][0]);
  const last = Date.parse(rows[rows.length - 1][0]);
  const step = (f.right - f.left) / count;
  const x = (time: number) => f.left + step * ((time - first) / data.interval + 0.5);
  const values = rows.flatMap(row => [row[2], row[3]]);
  const lines = data.channels.flatMap(channel => [channel.coordinates.lower, channel.coordinates.upper]);
  // Include the visible portion of each exported line in the price scale.
  for (const [a, b] of lines) {
    const from = Date.parse(a[0]);
    const to = Date.parse(b[0]);
    if (to < first || from > last) continue;
    const priceAt = (time: number) => a[1] + (b[1] - a[1]) * (time - from) / (to - from || 1);
    values.push(priceAt(Math.max(first, from)), priceAt(Math.min(last, to)));
  }
  if (data.zoneStart <= last) {
    for (const zone of data.zones) values.push(zone.zone_low, zone.zone_high);
  }
  const y = verticalScale(f, values);
  const tickCount = f.width < 420 ? 2 : 4;
  for (let i = 0; i <= tickCount; i++) {
    const row = rows[Math.round((rows.length - 1) * i / tickCount)];
    const px = x(Date.parse(row[0]));
    element(f.plot, 'line', { x1: px, x2: px, y1: f.top, y2: f.bottom, stroke: colors.grid, 'stroke-dasharray': '2 4' });
    const anchor = i === 0 ? 'start' : i === tickCount ? 'end' : 'middle';
    element(f.plot, 'text', { x: i === 0 ? f.left : i === tickCount ? f.right : px, y: f.bottom + 19, 'font-size': 10, fill: colors.text, 'text-anchor': anchor }, utcLabel(row[0]));
  }

  if (data.zoneStart <= last) {
    const zoneX = Math.max(f.left, x(data.zoneStart) - step / 2);
    for (const zone of data.zones) {
      const color = zone.level_type === 'support' ? colors.up : colors.down;
      const group = element(f.layer, 'g', { 'data-zone': zone.level_type, 'data-low': zone.zone_low, 'data-high': zone.zone_high });
      element(group, 'rect', { x: zoneX, y: y(zone.zone_high), width: f.right - zoneX, height: y(zone.zone_low) - y(zone.zone_high), fill: color, opacity: 0.14 });
      element(group, 'line', { x1: zoneX, x2: f.right, y1: y(zone.level_price), y2: y(zone.level_price), stroke: color, 'stroke-dasharray': zone.level_type === 'support' ? '5 3' : '2 3' });
      element(group, 'title', {}, `${zone.level_type}: ${zone.zone_low}–${zone.zone_high}`);
    }
  }

  // Two paths per direction keep even the full 1,440-bar window inexpensive to draw.
  const wicks = ['', ''];
  const bodies = ['', ''];
  const bodyWidth = Math.max(0.15, Math.min(10, step * 0.65));
  const strokeWidth = Math.min(0.8, step * 0.4);
  for (const row of rows) {
    const px = x(Date.parse(row[0]));
    const kind = row[4] >= row[1] ? 0 : 1;
    const top = y(Math.max(row[1], row[4]));
    const height = Math.max(0.8, Math.abs(y(row[4]) - y(row[1])));
    wicks[kind] += `M${px} ${y(row[2])}V${y(row[3])}`;
    bodies[kind] += `M${px - bodyWidth / 2} ${top}h${bodyWidth}v${height}h-${bodyWidth}Z`;
  }
  [colors.up, colors.down].forEach((color, kind) => {
    element(f.layer, 'path', { d: wicks[kind], fill: 'none', stroke: color, 'stroke-width': strokeWidth });
    element(f.layer, 'path', { d: bodies[kind], fill: kind === 0 ? '#f5f8fb' : color, stroke: color, 'stroke-width': strokeWidth });
  });
  data.channels.forEach((channel, index) => {
    for (const boundary of ['lower', 'upper'] as const) {
      const [a, b] = channel.coordinates[boundary];
      element(f.layer, 'line', {
        x1: x(Date.parse(a[0])), x2: x(Date.parse(b[0])), y1: y(a[1]), y2: y(b[1]),
        stroke: colors.navy, 'stroke-width': index === 0 ? 1.8 : 1,
        opacity: index === 0 ? 1 : 0.48, 'stroke-dasharray': index === 0 ? '6 3' : '2 4',
        'data-channel': channel.channel_type, 'data-boundary': boundary,
        'data-start': a[0], 'data-end': b[0], 'data-start-price': a[1], 'data-end-price': b[1],
      });
    }
  });
  // Entry timestamps are recorded, but trade price and exit coordinates are absent.
  for (const trade of data.trades) {
    const px = x(Date.parse(trade.entry_timestamp));
    if (px < f.left || px > f.right) continue;
    const group = element(f.layer, 'g', { 'data-entry': trade.entry_timestamp });
    element(group, 'line', { x1: px, x2: px, y1: f.top + 8, y2: f.bottom, stroke: colors.blue, opacity: 0.65, 'stroke-dasharray': '3 5' });
    element(group, 'path', { d: `M${px - 4} ${f.top}h8l-4 8Z`, fill: colors.blue });
    element(group, 'title', {}, `Trade ${trade.trade_number} entry time: ${trade.entry_timestamp}`);
  }
  const cursor = element(f.layer, 'line', { y1: f.top, y2: f.bottom, stroke: colors.navy, 'stroke-dasharray': '3 3', visibility: 'hidden' });
  return {
    inspect(index: number) {
      const px = x(Date.parse(data.candles[index][0]));
      cursor.setAttribute('x1', String(px));
      cursor.setAttribute('x2', String(px));
      cursor.setAttribute('visibility', 'visible');
    },
    indexAt(clientX: number) {
      const rect = svg.getBoundingClientRect();
      const px = (clientX - rect.left) * f.width / rect.width;
      return start + Math.max(0, Math.min(count - 1, Math.floor((px - f.left) / step)));
    },
  };
}

export function drawEquity(svg: SVGSVGElement, trades: Trade[]) {
  const f = frame(svg);
  if (!trades.length) return;
  const y = verticalScale(f, [0, ...trades.map(trade => trade.cumulative_r)]);
  const x = (index: number) => f.left + (index + 1) / trades.length * (f.right - f.left - 4);
  element(f.plot, 'line', { x1: f.left, x2: f.right, y1: y(0), y2: y(0), stroke: colors.text, 'stroke-dasharray': '4 4' });
  // The recorded sequence starts with trade one; zero is only the reference baseline.
  element(f.layer, 'polyline', { points: trades.map((trade, index) => `${x(index)},${y(trade.cumulative_r)}`).join(' '), fill: 'none', stroke: colors.blue, 'stroke-width': 2 });
  trades.forEach((trade, index) => {
    const dot = element(f.layer, 'circle', { cx: x(index), cy: y(trade.cumulative_r), r: 3, fill: colors.blue, 'data-r': trade.cumulative_r, 'data-trade': trade.trade_number });
    element(dot, 'title', {}, `Trade ${trade.trade_number}: ${trade.cumulative_r} R`);
  });
  element(f.plot, 'text', { x: f.left, y: f.bottom + 19, fill: colors.text, 'font-size': 11 }, 'Closed trade order');
  element(f.plot, 'text', { x: f.right, y: f.bottom + 19, fill: colors.text, 'font-size': 11, 'text-anchor': 'end' }, String(trades[trades.length - 1].trade_number));
}
