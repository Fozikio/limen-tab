// Choosing the place the weather (and the live sky) is for: where the browser says you are, or a city by name.
import { emit } from './bus';
import { h, icon } from './dom';
import { update } from './store';
import type { Place } from './types';
import { findPlaces } from './widgets';

/** Sets the place and turns the weather on: a place is only ever picked to get the weather. */
export function usePlace(place: Place): void {
  update((s) => {
    s.settings.weather.place = place;
    s.settings.weather.enabled = true;
  });
  emit('weather', 'wallpaper');
}

/** Where the browser says this device is. The browser asks the person first; a no rejects. */
function locate(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('no geolocation'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      // Two decimal places is about a kilometre: plenty for a forecast, and no more exact than it needs to be.
      (at) => resolve({ name: 'My location', lat: Math.round(at.coords.latitude * 100) / 100, lon: Math.round(at.coords.longitude * 100) / 100 }),
      reject,
      { maximumAge: 3_600_000, timeout: 15_000 },
    );
  });
}

/** A button for "where I am" and a box for a city's name. `after` runs once a place has been set. */
export function placePicker(after?: (place: Place) => void): HTMLElement {
  const results = h('div', { class: 'list' });
  const status = h('div', { class: 'form-error', role: 'status' });
  const choose = (place: Place): void => {
    usePlace(place);
    after?.(place);
  };
  const input = h('input', { class: 'field', type: 'search', placeholder: 'Or a city name, then Enter', 'aria-label': 'City' });
  const here = h(
    'button',
    {
      type: 'button',
      class: 'btn place-here',
      onclick: () => {
        status.textContent = '';
        here.disabled = true;
        locate().then(choose, () => {
          here.disabled = false;
          status.textContent = "Couldn't get your location. Type a city instead.";
        });
      },
    },
    icon('pin', 16),
    'Use my location',
  );
  const form = h(
    'form',
    {
      class: 'place-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const q = input.value.trim();
        if (!q) return;
        status.textContent = '';
        results.replaceChildren(h('div', { class: 'empty' }, 'Searching…'));
        void findPlaces(q).then(
          (places) => {
            results.replaceChildren(...places.map((p) => h('button', { type: 'button', class: 'row', onclick: () => choose(p) }, h('span', { class: 'row-title' }, p.name))));
            if (!places.length) results.append(h('div', { class: 'empty' }, 'No place by that name.'));
          },
          () => results.replaceChildren(h('div', { class: 'empty' }, "Couldn't reach open-meteo.com.")),
        );
      },
    },
    input,
  );
  return h('div', { class: 'place-picker' }, h('div', { class: 'place-top' }, here, form), status, results);
}
