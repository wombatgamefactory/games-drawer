// The pictures everyone has without a code: public/starter/list.json and the files it names. To replace
// them, put new files in public/starter/ and change the list: nothing else refers to them.
import type { LoadedPhoto, PhotoEntry } from '../contracts/services';

interface StarterEntry extends PhotoEntry {
  file: string;
}

export function createStarters(base: string) {
  const folder = `${base}starter/`;
  let loading: Promise<StarterEntry[]> | null = null;
  const all = (): Promise<StarterEntry[]> => {
    loading ??= fetch(`${folder}list.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`starter list: ${response.status}`);
        return response.json() as Promise<StarterEntry[]>;
      })
      .catch((error: unknown) => {
        // Try again next time it is asked for.
        loading = null;
        throw error;
      });
    return loading;
  };

  return {
    list: async (): Promise<PhotoEntry[]> => (await all()).map(({ file: _file, ...entry }) => entry),
    async load(id: string): Promise<LoadedPhoto | null> {
      try {
        const found = (await all()).find((entry) => entry.id === id);
        if (!found) return null;
        const { file, ...entry } = found;
        return { ...entry, src: folder + file, release: () => undefined };
      } catch {
        return null;
      }
    },
  };
}
