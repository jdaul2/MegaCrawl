// Where the pictures are: each in its own file, or all together in one for sites that only take so many files
// (itch.io, see tools/build_itch.py).
const packed = new Map<string, string>();

/** The address of a picture in public/, such as "menu/help.png". */
export const picture = (path: string): string => packed.get(path) ?? `./${path}`;

export async function loadPictures(): Promise<void> {
  if (!import.meta.env.VITE_PACKED) return;
  const r = await fetch("./pictures.json");
  if (!r.ok) throw new Error(`The pictures couldn't be loaded (${r.status})`);
  for (const [path, data] of Object.entries((await r.json()) as Record<string, string>)) {
    packed.set(path, URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" })));
  }
}
