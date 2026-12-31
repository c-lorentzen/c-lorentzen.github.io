import { drawCandles, drawEquity, type Candle, type Channel, type Zone, type Trade } from './market-data-chart';

const profiles = ['synthetic_rising_v1', 'synthetic_falling_v1', 'synthetic_range_v1'] as const;
const modes = ['quick', 'deep', 'backtesting'] as const;
const modeLabels = { quick: 'Quick analysis', deep: 'Deep analysis', backtesting: 'Walk-forward evaluation' };
type Mode = typeof modes[number];
type Timeframe = 'H1' | 'M15';
type Metrics = Record<string, unknown>;
type Preview<T> = { rows: number; preview: T[] };
type Feature<T> = { status: string; reason?: string; result?: T | null };
interface SyntheticFile { schema_version: number; data_kind: string }
interface RegistryEntry {
  dataset_id: string;
  profile: { description: string; seed: number };
  dataset_file: string;
  candle_counts: Record<Timeframe, number>;
  results: Partial<Record<Mode, { file: string; bytes: number; status: string; elapsed_seconds: number }>>;
}
interface Manifest extends SyntheticFile {
  cutoff_utc: string;
  datasets: RegistryEntry[];
  modes: Record<Mode, string[]>;
  limitations: string[];
  execution: { python: string; numpy: string; pandas: string };
}
interface Dataset extends SyntheticFile {
  profile: { dataset_id: string; seed: number };
  candle_fields: string[];
  timeframes: Record<Timeframe, Candle[]>;
  aggregation: Metrics;
}
interface TimeWindow {
  timeframe: Timeframe;
  start: string;
  end: string;
  estimated_grid_candles: number;
  recent_lookback_bars: number;
}
interface TimeFeatures {
  structure?: Feature<Metrics>;
  scale?: Feature<Metrics>;
  levels?: Feature<LevelResult>;
}
interface ChannelResult {
  summary: Preview<Metrics>;
  candidates: Preview<Channel>;
  alignment: Metrics;
}
type LevelResult = Preview<Zone> & { candles_analyzed: number };
interface BacktestResult {
  summary: Metrics;
  equity_curve: Trade[];
  strategy: string;
}
interface Report {
  status: string;
  analysis_plan: { source: string; mode: Mode; symbol: string; cutoff: string; windows: TimeWindow[] };
  configuration: Metrics;
  data_availability: Partial<Record<Timeframe, { rows: number; first_open: string; last_open: string; quality: Metrics }>>;
  features: Partial<Record<Timeframe, TimeFeatures>> & {
    channels?: Feature<ChannelResult>;
    performance?: Feature<Metrics>;
  };
  scenarios?: Feature<Preview<Metrics>> | null;
  backtesting?: Feature<BacktestResult> | null;
  warnings: string[];
}
interface ResultFile extends SyntheticFile {
  dataset_id: string;
  dataset_file: string;
  mode: Mode;
  report: Report;
}

const allowedFiles = new Set(['manifest.json', ...profiles.flatMap(id => [
  id + '.json', ...modes.map(mode => `${id}_${mode}.json`),
])]);
const candleFields = ['timestamp_utc', 'open_price', 'high_price', 'low_price', 'close_price', 'tick_volume'];
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 });

function display(value: unknown): string {
  if (value === null || value === undefined) return 'Unavailable';
  if (typeof value === 'number') return Number.isFinite(value) ? numberFormat.format(value) : 'Unavailable';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value).replaceAll('_', ' ');
}

function metricList(target: HTMLElement, rows: [string, unknown][]) {
  target.replaceChildren(...rows.map(([label, value]) => {
    const item = document.createElement('div');
    const term = document.createElement('dt');
    const definition = document.createElement('dd');
    term.textContent = label;
    definition.textContent = display(value);
    if (typeof value === 'number') {
      definition.dataset.value = String(value);
      definition.title = String(value);
    }
    item.append(term, definition);
    return item;
  }));
}

function setOptions(select: HTMLSelectElement, options: [string, string][], preferred: string) {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  select.value = options.some(([value]) => value === preferred) ? preferred : options[0]?.[0] ?? '';
  select.disabled = options.length === 0;
}

function checkedResult<T>(feature: Feature<T> | undefined | null): T | undefined {
  return feature?.status === 'completed' ? feature.result ?? undefined : undefined;
}

export function initializeDashboard(root: HTMLElement) {
  const get = <T extends Element = HTMLElement>(id: string) => root.querySelector<T>('#mdp-' + id)!;
  const profile = get<HTMLSelectElement>('profile');
  const mode = get<HTMLSelectElement>('mode');
  const timeframe = get<HTMLSelectElement>('timeframe');
  const status = get('status');
  const retry = get<HTMLButtonElement>('retry');
  const results = get('results');
  const svg = get<SVGSVGElement>('candles');
  const equity = get<SVGSVGElement>('equity');
  const pan = get<HTMLInputElement>('pan');
  const inspect = get<HTMLInputElement>('inspect');
  const channelToggle = get<HTMLInputElement>('channels');
  const zoneToggle = get<HTMLInputElement>('zones');
  const entryToggle = get<HTMLInputElement>('entries');
  const zoomIn = get<HTMLButtonElement>('zoom-in');
  const zoomOut = get<HTMLButtonElement>('zoom-out');
  const cache = new Map<string, Promise<SyntheticFile>>();
  const base = new URL(root.dataset.source!, document.baseURI);
  let manifest: Manifest | undefined;
  let dataset: Dataset;
  let report: Report;
  let entry: RegistryEntry;
  let revision = 0;
  let currentTimeframe: Timeframe = 'H1';
  let candles: Candle[] = [];
  let channels: Channel[] = [];
  let zones: Zone[] = [];
  let trades: Trade[] = [];
  let zoneStart = 0;
  let start = 0;
  let count = 0;
  let selected = 0;
  let chart: ReturnType<typeof drawCandles> = null;
  let ready = false;

  async function load<T extends SyntheticFile>(filename: string): Promise<T> {
    if (!allowedFiles.has(filename)) throw new Error('Unexpected demonstration filename.');
    if (!cache.has(filename)) {
      const request = fetch(new URL(filename, base)).then(async response => {
        if (!response.ok) throw new Error('A demonstration file could not be loaded.');
        const json = await response.json() as SyntheticFile;
        if (json.schema_version !== 1 || json.data_kind !== 'synthetic') throw new Error('Unsupported demonstration schema.');
        return json;
      }).catch(error => {
        cache.delete(filename);
        throw error;
      });
      cache.set(filename, request);
    }
    return await cache.get(filename)! as T;
  }

  function availableModes() {
    const selectedEntry = manifest!.datasets.find(item => item.dataset_id === profile.value)!;
    setOptions(mode, modes.filter(id => selectedEntry.results[id]?.status === 'completed' && Array.isArray(manifest!.modes[id]))
      .map(id => [id, modeLabels[id]]), mode.value || 'quick');
  }

  async function initialize() {
    try {
      retry.hidden = true;
      status.textContent = 'Loading demonstration registry…';
      manifest = await load<Manifest>('manifest.json');
      if (!Array.isArray(manifest.datasets) || manifest.datasets.length !== profiles.length ||
          !profiles.every(id => manifest!.datasets.some(item => item.dataset_id === id && item.dataset_file === id + '.json' && item.results))) {
        cache.delete('manifest.json');
        manifest = undefined;
        throw new Error('Unexpected demonstration registry.');
      }
      setOptions(profile, manifest.datasets.map(item => [item.dataset_id, item.profile.description]), 'synthetic_range_v1');
      availableModes();
      await selectReport();
    } catch {
      showError();
    }
  }

  function showError() {
    ready = false;
    root.dataset.ready = 'false';
    results.hidden = true;
    results.inert = true;
    retry.hidden = false;
    timeframe.disabled = true;
    status.textContent = 'The demonstration could not be loaded. Retry or use the static examples below.';
  }

  async function selectReport() {
    const generation = ++revision;
    const id = profile.value;
    const selectedMode = mode.value as Mode;
    ready = false;
    root.dataset.ready = 'false';
    results.hidden = false;
    results.inert = true;
    timeframe.disabled = true;
    retry.hidden = true;
    status.textContent = 'Loading selected synthetic report…';
    try {
      const registry = manifest!.datasets.find(item => item.dataset_id === id)!;
      const record = registry.results[selectedMode];
      if (!record || record.file !== `${id}_${selectedMode}.json`) throw new Error('Unexpected result reference.');
      const [loadedDataset, result] = await Promise.all([
        load<Dataset>(registry.dataset_file), load<ResultFile>(record.file),
      ]);
      if (generation !== revision) return;
      if (loadedDataset.profile.dataset_id !== id || loadedDataset.candle_fields.join('|') !== candleFields.join('|') ||
          result.dataset_id !== id || result.dataset_file !== registry.dataset_file || result.mode !== selectedMode ||
          result.report.analysis_plan.source !== 'synthetic' || result.report.analysis_plan.symbol !== id ||
          result.report.analysis_plan.mode !== selectedMode) throw new Error('Mismatched demonstration provenance.');
      const windows = result.report.analysis_plan.windows;
      if (!Array.isArray(windows) || !windows.length || windows.some(window =>
        !['H1', 'M15'].includes(window.timeframe) || !Array.isArray(loadedDataset.timeframes[window.timeframe]) ||
        !Number.isFinite(Date.parse(window.start)) || !Number.isFinite(Date.parse(window.end)) || Date.parse(window.start) >= Date.parse(window.end))) {
        throw new Error('Invalid demonstration window.');
      }
      dataset = loadedDataset;
      report = result.report;
      entry = registry;
      setOptions(timeframe, windows.map(window => [window.timeframe, window.timeframe === 'H1' ? 'H1 · 1 hour' : 'M15 · 15 minutes']), currentTimeframe);
      timeframe.disabled = windows.length === 1;
      results.hidden = false;
      renderReport();
      results.inert = false;
      status.textContent = `${registry.profile.description} · ${modeLabels[selectedMode]} · ${display(report.status)}`;
      root.dataset.ready = 'true';
    } catch {
      if (generation === revision) showError();
    }
  }

  function renderReport() {
    currentTimeframe = timeframe.value as Timeframe;
    const window = report.analysis_plan.windows.find(item => item.timeframe === currentTimeframe)!;
    const from = Date.parse(window.start);
    const to = Date.parse(window.end);
    candles = dataset.timeframes[currentTimeframe].filter(row => Date.parse(row[0]) >= from && Date.parse(row[0]) < to);
    if (candles.some(row => row.length !== 6 || !Number.isFinite(Date.parse(row[0])) || row.slice(1).some(value => typeof value !== 'number' || !Number.isFinite(value)))) throw new Error('Invalid candle data.');
    const features = report.features[currentTimeframe];
    const channelResult = checkedResult(report.features.channels);
    const levelResult = checkedResult(features?.levels);
    const backtest = checkedResult(report.backtesting);
    channels = channelResult?.candidates?.preview?.filter(item => item.timeframe === currentTimeframe) ?? [];
    zones = levelResult?.preview ?? [];
    trades = backtest?.equity_curve ?? [];
    zoneStart = Date.parse(candles[Math.max(0, candles.length - (levelResult?.candles_analyzed ?? 0))]?.[0] ?? window.end);
    channelToggle.disabled = !channels.length;
    zoneToggle.disabled = !zones.length;
    entryToggle.disabled = !trades.length;
    for (const layer of [channelToggle, zoneToggle, entryToggle]) {
      layer.closest('label')!.hidden = layer.disabled;
    }
    get('layers').hidden = channelToggle.disabled && zoneToggle.disabled && entryToggle.disabled;
    const layerNotes = [
      channels.length ? `${channels.length} exported channel candidate(s) for this timeframe. Dashed navy lines; the first candidate is emphasized.` : 'No channel coordinates exported for this selection.',
      zones.length ? 'Dashed teal support and orange resistance zones cover the recorded level-analysis window.' : 'No support/resistance zones exported for this selection.',
      backtest ? (trades.length ? 'Blue ticks mark recorded entry times only; entry prices and exits are unavailable.' : 'No closed trades or entry markers in this report.') : 'Trade markers are available only in walk-forward reports containing closed trades.',
      'Individual swing pivot and event coordinates are unavailable in the bundle.',
    ];
    get('layer-note').textContent = layerNotes.join(' ');
    get('scope').textContent = `${window.start.slice(0, 16).replace('T', ' ')} to ${window.end.slice(0, 16).replace('T', ' ')} UTC (end exclusive) · ${candles.length.toLocaleString('en-US')} candles in the selected window. Analytical lookbacks may differ from the displayed candle window.`;
    renderMetrics(window, features, channelResult, levelResult, backtest);
    renderEquity(backtest);
    const provenance = manifest!.execution;
    get('provenance').textContent = `${entry.dataset_id} · seed ${entry.profile.seed} · ${entry.dataset_file} · ${entry.results[mode.value as Mode]!.file}. Cutoff ${manifest!.cutoff_utc}. Recorded Python ${provenance.python}, NumPy ${provenance.numpy}, pandas ${provenance.pandas}. The dataset reports ${display(dataset.aggregation.aligned_parents)} aligned H1 parents.`;
    const messages = [...manifest!.limitations, ...(report.warnings ?? [])];
    for (const feature of [features?.structure, features?.scale, features?.levels, report.features.channels, report.scenarios, report.backtesting, report.features.performance]) {
      if (feature?.reason) messages.push(feature.reason);
    }
    get('warnings').replaceChildren(...[...new Set(messages)].map(message => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    }));
    ready = true;
    resetView();
  }

  function renderMetrics(window: TimeWindow, features: TimeFeatures | undefined, channelResult: ChannelResult | undefined, levelResult: LevelResult | undefined, backtest: BacktestResult | undefined) {
    const availability = report.data_availability[currentTimeframe];
    const quality = availability?.quality;
    const structure = checkedResult(features?.structure);
    const scale = checkedResult(features?.scale);
    const summary = channelResult?.summary?.preview?.find(row => row.timeframe === currentTimeframe);
    const missingValues = quality?.missing_values as Record<string, number> | undefined;
    const metrics: [string, unknown][] = [
      ['Timeframe', currentTimeframe], ['Candles reported', availability?.rows],
      ['Expected grid candles', window.estimated_grid_candles],
      ['Data usable', quality?.usable], ['Duplicate timestamps', quality?.duplicate_timestamps],
      ['Invalid OHLC rows', quality?.invalid_ohlc_rows], ['Detected gaps', quality?.gap_count],
      ['Nonfinite price rows', quality?.nonfinite_price_rows],
      ['Chronologically sorted', quality?.is_time_sorted],
      ['Reported missing field values', missingValues ? Object.values(missingValues).reduce((total, count) => total + count, 0) : undefined],
      ['Overlapping intervals', quality?.overlapping_intervals],
    ];
    if (mode.value === 'backtesting') {
      const performance = checkedResult(report.features.performance);
      metrics.push(
        ['Walk-forward windows', backtest?.summary.total_windows],
        ['Training bars per window', report.configuration.train_candles],
        ['Test bars per window', report.configuration.test_candles],
        ['Active trade windows', backtest?.summary.active_trade_windows],
        ['Total simulated trades', backtest?.summary.total_trades],
        ['Closed trades', backtest?.summary.closed_trades],
        ['Ambiguous trades', backtest?.summary.ambiguous_trades],
        ['Total R', performance?.total_r],
        ['Average R', performance?.average_r],
        ['Maximum drawdown (R)', performance?.max_drawdown_r],
        ['Profit factor', performance?.profit_factor],
        ['Profitable rate (fraction)', performance?.profitable_rate],
      );
    } else {
      metrics.push(
        ['Latest structure', structure?.latest_structure],
        ['Structure score', structure?.latest_structure_score],
        ['Structure bars', structure?.row_count],
        ['Volatility stage', scale?.volatility_stage],
        ['Average true range', scale?.atr],
        ['Level analysis bars', levelResult?.candles_analyzed],
        ['Detected levels', levelResult?.rows],
        ['Valid channels', summary?.valid_channels],
        ['Best channel type', summary?.best_channel_type],
        ['Best channel quality', summary?.best_rolling_quality_score],
        ['Best R²', summary?.best_r_squared],
        ['Best containment (fraction)', summary?.best_containment_rate],
      );
    }
    metricList(get('metrics'), metrics);
    const details = get('overlay-details');
    details.replaceChildren();
    function card(title: string, lines: string[]) {
      const article = document.createElement('article');
      const heading = document.createElement('h4');
      heading.textContent = title;
      article.append(heading, ...lines.map(line => {
        const p = document.createElement('p');
        p.textContent = line;
        return p;
      }));
      details.append(article);
    }
    if (mode.value !== 'backtesting') {
      card('Channel candidates', [`Showing ${channels.length} coordinates for ${currentTimeframe} from ${channelResult?.candidates?.rows ?? 'unavailable'} reported candidates across timeframes.`,
        ...channels.map(channel => `${display(channel.channel_type)} · quality ${display(channel.rolling_quality_score)} · R² ${display(channel.r_squared)} · width ${display(channel.channel_width)} · ${channel.window_start_time.slice(0, 16)} to ${channel.window_end_time.slice(0, 16)} UTC`)]);
      card('Support and resistance', [`Showing ${zones.length} of ${levelResult?.rows ?? 'unavailable'} reported zones.`,
        ...zones.map(zone => `${display(zone.level_type)} · ${display(zone.zone_low)}–${display(zone.zone_high)} · ${zone.touch_count} touches · score ${display(zone.validation_score)} · first touch ${zone.first_touch} · last touch ${zone.last_touch}`)]);
      const scenario = checkedResult(report.scenarios)?.preview?.[0];
      card('Recorded scenario', [`Alignment: ${display(channelResult?.alignment?.alignment_state)}`, `Scenario: ${display(scenario?.scenario_state)}`, `Actionability: ${display(scenario?.actionability)}`]);
    } else {
      card('Walk-forward scope', [`Strategy: ${display(backtest?.strategy)}`, 'Experimental candle-level simulation. Reported R values represent initial price risk.', 'Costs, intrabar execution order and liquidity are not modeled.']);
    }
  }

  function renderEquity(backtest: { summary: Metrics; equity_curve: Trade[] } | undefined) {
    const section = get('equity-section');
    section.hidden = mode.value !== 'backtesting';
    const tradeDetails = get<HTMLDetailsElement>('trade-details');
    tradeDetails.hidden = !trades.length;
    equity.style.display = trades.length ? '' : 'none';
    get('equity-note').textContent = trades.length
      ? `${trades.length} recorded closed trades, shown in exported order. Values are simulated risk units, with no execution costs.`
      : backtest?.summary.closed_trades === 0 ? 'Zero closed trades. The equity curve and return/drawdown metrics are unavailable.' : 'No equity points are available in this report.';
    get('trades').replaceChildren(...trades.map(trade => {
      const row = document.createElement('tr');
      for (const value of [trade.trade_number, trade.entry_timestamp, trade.outcome, trade.r_multiple, trade.cumulative_r, trade.drawdown_r]) {
        const cell = document.createElement('td');
        cell.textContent = display(value);
        if (typeof value === 'number') cell.title = String(value);
        row.append(cell);
      }
      return row;
    }));
    if (!section.hidden && trades.length) drawEquity(equity, trades);
    else equity.replaceChildren();
  }

  function resetView() {
    count = Math.min(candles.length, mode.value === 'backtesting' ? 360 : 120);
    start = candles.length - count;
    selected = candles.length - 1;
    redraw();
  }

  function inspectCandle(index: number) {
    if (!candles.length) return;
    selected = Math.max(start, Math.min(start + count - 1, index));
    inspect.value = String(selected);
    const row = candles[selected];
    inspect.setAttribute('aria-valuetext', row[0]);
    get('candle-time').textContent = row[0] + ' · candle open (UTC)';
    metricList(get('candle-values'), [['Open', row[1]], ['High', row[2]], ['Low', row[3]], ['Close', row[4]], ['Tick volume', row[5]]]);
    chart?.inspect(selected);
  }

  function redraw() {
    if (!ready) return;
    const maxStart = Math.max(0, candles.length - count);
    start = Math.min(maxStart, Math.max(0, start));
    pan.max = String(maxStart);
    pan.value = String(start);
    pan.disabled = !maxStart;
    inspect.min = String(start);
    inspect.max = String(Math.max(start, start + count - 1));
    inspect.disabled = !count;
    zoomIn.disabled = count <= 10;
    zoomOut.disabled = count >= candles.length;
    get('visible').textContent = count ? `${start + 1}–${start + count} of ${candles.length}` : 'No candles available';
    pan.setAttribute('aria-valuetext', count ? `Candles ${start + 1} through ${start + count}` : 'No candles');
    chart = drawCandles(svg, {
      candles, channels: channelToggle.checked ? channels : [], zones: zoneToggle.checked ? zones : [],
      zoneStart, trades: entryToggle.checked ? trades : [], interval: currentTimeframe === 'H1' ? 3600000 : 900000,
    }, start, count);
    if (count) inspectCandle(selected);
    else {
      get('candle-time').textContent = 'No candles available in this window.';
      get('candle-values').replaceChildren();
    }
  }

  function zoom(factor: number) {
    const center = selected;
    count = Math.min(candles.length, Math.max(10, Math.round(count * factor)));
    start = Math.round(center - count / 2);
    redraw();
  }

  profile.addEventListener('change', () => { availableModes(); void selectReport(); });
  mode.addEventListener('change', () => void selectReport());
  timeframe.addEventListener('change', renderReport);
  retry.addEventListener('click', () => void (manifest ? selectReport() : initialize()));
  [channelToggle, zoneToggle, entryToggle].forEach(input => input.addEventListener('change', redraw));
  pan.addEventListener('input', () => { start = Number(pan.value); redraw(); });
  inspect.addEventListener('input', () => inspectCandle(Number(inspect.value)));
  zoomIn.addEventListener('click', () => zoom(0.5));
  zoomOut.addEventListener('click', () => zoom(2));
  get('reset').addEventListener('click', resetView);
  svg.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && chart) {
      const index = chart.indexAt(event.clientX);
      if (index !== selected) inspectCandle(index);
    }
  });
  svg.addEventListener('pointerdown', event => {
    if (chart) inspectCandle(chart.indexAt(event.clientX));
  });
  new ResizeObserver(() => {
    if (!ready) return;
    redraw();
    if (mode.value === 'backtesting' && trades.length) drawEquity(equity, trades);
  }).observe(svg);
  void initialize();
}
