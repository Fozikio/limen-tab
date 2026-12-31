import { on } from './bus';
import { $, h, icon } from './dom';
import { getState } from './store';
import type { Place } from './types';
import { reportWeather, type SkyDetail } from './sky';
import { showPopover } from './ui';
import { ago } from './util';

// ---------- clock ----------

let clockTimer: number | undefined;

function renderClock(): void {
  window.clearTimeout(clockTimer);
  const c = getState().settings.clock;
  const host = $('clock');
  host.replaceChildren();
  if (!c.show && !c.date && !c.greeting) return;
  const greet = c.greeting ? h('div', { class: 'greet' }) : null;
  const time = c.show ? h('div', { class: 'time' }) : null;
  const date = c.date ? h('div', { class: 'date' }) : null;
  host.append(greet ?? '', time ?? '', date ?? '');
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: c.seconds ? '2-digit' : undefined,
    hour12: c.hour12,
  });
  const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const tick = (): void => {
    const now = new Date();
    if (time) {
      // Drop the AM/PM marker: the big digits read cleaner without it.
      time.textContent = timeFmt
        .formatToParts(now)
        .filter((p) => p.type !== 'dayPeriod')
        .map((p) => p.value)
        .join('')
        .trim();
    }
    if (date) date.textContent = dateFmt.format(now);
    if (greet) {
      const hour = now.getHours();
      const part = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      const name = c.name.trim();
      greet.textContent = name ? `${part}, ${name}` : part;
    }
    clockTimer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
  };
  tick();
}

// ---------- weather ----------

type Unit = 'c' | 'f';

interface Reading {
  key: string;
  at: number;
  temp: number;
  icon: string;
  label: string;
  hi: number;
  lo: number;
  /** The days ahead, today first, when the provider gave them. */
  days?: Day[];
  /** Cloud cover, wind and rainfall right now, for the live sky. */
  sky?: SkyDetail;
}

interface Day {
  /** Local date, YYYY-MM-DD. */
  date: string;
  hi: number;
  lo: number;
  icon: string;
  label: string;
}

type Provider = (place: Place, unit: Unit) => Promise<Omit<Reading, 'key' | 'at'>>;

const CACHE = 'hometab:weather';
const LAST_PROVIDER = 'hometab:weather-provider';
const TIMEOUT = 6000;

function fromWmoCode(code: number, day: boolean): { icon: string; label: string } {
  if (code === 0) return { icon: day ? 'sun' : 'moon', label: 'Clear' };
  if (code <= 2) return { icon: day ? 'sun' : 'moon', label: 'Partly cloudy' };
  if (code === 3) return { icon: 'cloud', label: 'Cloudy' };
  if (code <= 48) return { icon: 'fog', label: 'Fog' };
  if (code <= 57) return { icon: 'rain', label: 'Drizzle' };
  if (code <= 67) return { icon: 'rain', label: 'Rain' };
  if (code <= 77) return { icon: 'snow', label: 'Snow' };
  if (code <= 82) return { icon: 'rain', label: 'Showers' };
  if (code <= 86) return { icon: 'snow', label: 'Snow showers' };
  return { icon: 'storm', label: 'Thunderstorm' };
}

/** met.no symbol codes look like `lightrainshowers_day`. */
function fromSymbol(symbol: string): { icon: string; label: string } {
  const night = symbol.endsWith('_night');
  if (symbol.includes('thunder')) return { icon: 'storm', label: 'Thunderstorm' };
  if (symbol.includes('snow') || symbol.includes('sleet')) return { icon: 'snow', label: symbol.includes('sleet') ? 'Sleet' : 'Snow' };
  if (symbol.includes('showers')) return { icon: 'rain', label: 'Showers' };
  if (symbol.includes('rain') || symbol.includes('drizzle')) return { icon: 'rain', label: symbol.includes('light') ? 'Light rain' : 'Rain' };
  if (symbol.includes('fog')) return { icon: 'fog', label: 'Fog' };
  if (symbol.startsWith('cloudy')) return { icon: 'cloud', label: 'Cloudy' };
  if (symbol.startsWith('partlycloudy') || symbol.startsWith('fair')) return { icon: night ? 'moon' : 'sun', label: 'Partly cloudy' };
  return { icon: night ? 'moon' : 'sun', label: 'Clear' };
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

const openMeteo: Provider = async (place, unit) => {
  const data = (await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}` +
      `&current=temperature_2m,weather_code,is_day,cloud_cover,wind_speed_10m,wind_direction_10m,precipitation&wind_speed_unit=ms&daily=weather_code,temperature_2m_max,temperature_2m_min` +
      `&forecast_days=5&timezone=auto&temperature_unit=${unit === 'f' ? 'fahrenheit' : 'celsius'}`,
  )) as {
    current: { temperature_2m: number; weather_code: number; is_day: number; interval?: number; cloud_cover?: number; wind_speed_10m?: number; wind_direction_10m?: number; precipitation?: number };
    daily: { time?: string[]; weather_code?: number[]; temperature_2m_max: number[]; temperature_2m_min: number[] };
  };
  return {
    temp: data.current.temperature_2m,
    hi: data.daily.temperature_2m_max[0],
    lo: data.daily.temperature_2m_min[0],
    ...fromWmoCode(data.current.weather_code, data.current.is_day === 1),
    sky: {
      cloud: typeof data.current.cloud_cover === 'number' ? data.current.cloud_cover / 100 : undefined,
      wind: data.current.wind_speed_10m,
      windFrom: data.current.wind_direction_10m,
      // The figure is what fell in the last reading's span (a quarter of an hour, usually).
      rain: typeof data.current.precipitation === 'number' ? (data.current.precipitation * 3600) / (data.current.interval || 900) : undefined,
    },
    days: (data.daily.time ?? []).map((date, i) => ({
      date,
      hi: data.daily.temperature_2m_max[i],
      lo: data.daily.temperature_2m_min[i],
      ...fromWmoCode(data.daily.weather_code?.[i] ?? 3, true),
    })),
  };
};

const metNo: Provider = async (place, unit) => {
  const data = (await getJson(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${place.lat.toFixed(4)}&lon=${place.lon.toFixed(4)}`,
  )) as {
    properties: {
      timeseries: Array<{
        time: string;
        data: {
          instant: { details: { air_temperature: number; cloud_area_fraction?: number; wind_speed?: number; wind_from_direction?: number } };
          next_1_hours?: { summary: { symbol_code: string }; details?: { precipitation_amount?: number } };
          next_6_hours?: { summary: { symbol_code: string } };
        };
      }>;
    };
  };
  const series = data.properties.timeseries;
  const now = series[0].data;
  // The feed is hourly at first, so 24 entries is the day ahead.
  const temps = series.slice(0, 24).map((t) => t.data.instant.details.air_temperature);
  const conv = (c: number): number => (unit === 'f' ? (c * 9) / 5 + 32 : c);
  return {
    temp: conv(now.instant.details.air_temperature),
    hi: conv(Math.max(...temps)),
    lo: conv(Math.min(...temps)),
    ...fromSymbol(now.next_1_hours?.summary.symbol_code ?? now.next_6_hours?.summary.symbol_code ?? ''),
    sky: {
      cloud: typeof now.instant.details.cloud_area_fraction === 'number' ? now.instant.details.cloud_area_fraction / 100 : undefined,
      wind: now.instant.details.wind_speed,
      windFrom: now.instant.details.wind_from_direction,
      rain: now.next_1_hours?.details?.precipitation_amount,
    },
    days: dailyFrom(series, conv),
  };
};

/** met.no sends a run of moments, not days: gather them by date and take the early-afternoon sky as the day's. */
function dailyFrom(
  series: Array<{ time: string; data: { instant: { details: { air_temperature: number } }; next_1_hours?: { summary: { symbol_code: string } }; next_6_hours?: { summary: { symbol_code: string } } } }>,
  conv: (c: number) => number,
): Day[] {
  const days = new Map<string, { temps: number[]; symbol: string; gap: number }>();
  for (const t of series) {
    const at = new Date(t.time);
    const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    const day = days.get(date) ?? { temps: [], symbol: '', gap: 99 };
    day.temps.push(t.data.instant.details.air_temperature);
    const symbol = t.data.next_6_hours?.summary.symbol_code ?? t.data.next_1_hours?.summary.symbol_code;
    const gap = Math.abs(at.getHours() - 13);
    if (symbol && gap < day.gap) {
      day.symbol = symbol;
      day.gap = gap;
    }
    days.set(date, day);
  }
  return [...days.entries()]
    .filter(([, d]) => d.temps.length >= 2)
    .slice(0, 5)
    .map(([date, d]) => ({ date, hi: conv(Math.max(...d.temps)), lo: conv(Math.min(...d.temps)), ...fromSymbol(d.symbol.replace('_night', '_day')) }));
}

const PROVIDERS: Record<string, Provider> = { 'open-meteo.com': openMeteo, 'api.met.no': metNo };

/** Asks the provider that worked last time first, then the other one. */
async function fetchReading(place: Place, unit: Unit, key: string): Promise<Reading> {
  const last = localStorage.getItem(LAST_PROVIDER);
  const order = Object.keys(PROVIDERS).sort((a, b) => Number(b === last) - Number(a === last));
  let failure: unknown;
  for (const name of order) {
    try {
      const r = await PROVIDERS[name](place, unit);
      if (![r.temp, r.hi, r.lo].every(Number.isFinite)) throw new Error(`${name} sent no temperature`);
      localStorage.setItem(LAST_PROVIDER, name);
      return { ...r, key, at: Date.now() };
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
}

function cached(key: string): Reading | null {
  try {
    const r = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as Reading | null;
    return r && r.key === key && typeof r.icon === 'string' ? r : null;
  } catch {
    return null;
  }
}

function forecastPanel(place: Place, r: Reading, stale: boolean, refresh: () => void): HTMLElement {
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  const age = ago(r.at);
  return h(
    'div',
    { class: 'forecast' },
    h(
      'div',
      { class: 'forecast-now' },
      icon(r.icon, 34),
      h('div', null, h('div', { class: 'forecast-temp' }, `${Math.round(r.temp)}°`), h('div', { class: 'what' }, r.label)),
      h('div', { class: 'forecast-place' }, h('div', null, place.name), h('div', { class: 'what' }, `High ${Math.round(r.hi)}° · Low ${Math.round(r.lo)}°`)),
    ),
    r.days && r.days.length > 1
      ? h(
          'div',
          { class: 'forecast-days' },
          ...r.days.slice(0, 5).map((d, i) =>
            h(
              'div',
              { class: 'forecast-day', title: d.label },
              h('span', { class: 'what' }, i === 0 ? 'Today' : weekday.format(new Date(d.date + 'T12:00'))),
              icon(d.icon, 20),
              h('span', null, `${Math.round(d.hi)}°`),
              h('span', { class: 'what' }, `${Math.round(d.lo)}°`),
            ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'forecast-foot' },
      h('span', { class: 'what' }, stale ? 'Could not refresh just now' : age === 'now' ? 'Updated just now' : `Updated ${age} ago`),
      h('button', { type: 'button', class: 'btn', onclick: refresh }, 'Refresh'),
    ),
  );
}

async function renderWeather(force = false): Promise<void> {
  const host = $('weather');
  const w = getState().settings.weather;
  if (!w.enabled || !w.place) {
    host.replaceChildren();
    reportWeather(null);
    return;
  }
  const place = w.place;
  const key = `${place.lat},${place.lon},${w.unit}`;
  const draw = (r: Reading, stale: boolean): void => {
    const chip = h(
      'button',
      {
        type: 'button',
        class: 'chip',
        title: `${place.name}: ${r.label}, high ${Math.round(r.hi)}°, low ${Math.round(r.lo)}°${stale ? ' (could not refresh)' : ''}. Click for the days ahead.`,
        onclick: () => {
          const close = showPopover(
            chip,
            forecastPanel(place, r, stale, () => {
              close();
              void renderWeather(true);
            }),
            'Weather',
          );
        },
      },
      icon(r.icon, 18),
      h('span', { class: 'temp' }, `${Math.round(r.temp)}°`),
      h('span', { class: 'what' }, r.label),
    );
    host.replaceChildren(chip);
    // The live sky, if it is on, turns to match.
    reportWeather(r.label, r.sky ?? null);
  };
  const old = cached(key);
  if (old) draw(old, false);
  else host.replaceChildren(h('span', { class: 'chip' }, h('span', { class: 'what' }, 'Loading weather…')));
  if (old && !force && Date.now() - old.at < 30 * 60_000) return;
  try {
    const fresh = await fetchReading(place, w.unit, key);
    localStorage.setItem(CACHE, JSON.stringify(fresh));
    draw(fresh, false);
  } catch {
    if (old) draw(old, true);
    else {
      host.replaceChildren(
        h(
          'button',
          { type: 'button', class: 'chip', title: 'Could not reach a weather service. Click to try again.', onclick: () => void renderWeather(true) },
          icon('cloud', 18),
          h('span', { class: 'what' }, 'Weather unavailable'),
        ),
      );
    }
  }
}

export async function findPlaces(query: string): Promise<Place[]> {
  const data = (await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&name=${encodeURIComponent(query)}`)) as {
    results?: Array<{ name: string; admin1?: string; country_code?: string; latitude: number; longitude: number }>;
  };
  return (data.results ?? []).map((r) => ({
    name: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

export function initWidgets(): void {
  on('clock', renderClock);
  on('weather', () => void renderWeather());
  renderClock();
  void renderWeather();
}
