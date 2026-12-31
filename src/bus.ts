export type Topic = 'grid' | 'clock' | 'weather' | 'wallpaper' | 'search' | 'todos' | 'recent' | 'look' | 'access';
export const ALL: Topic[] = ['grid', 'clock', 'weather', 'wallpaper', 'search', 'todos', 'recent', 'look'];

const subs = new Map<Topic, Array<() => void>>();

export function on(topic: Topic, fn: () => void): void {
  subs.set(topic, [...(subs.get(topic) ?? []), fn]);
}

export function emit(...topics: Topic[]): void {
  for (const topic of topics) for (const fn of subs.get(topic) ?? []) fn();
}
