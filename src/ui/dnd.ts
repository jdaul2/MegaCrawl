// Drag payload shared between the inventory, spell/ability list and the action bar.
export type DragPayload =
  | { k: "item"; uid: number }
  | { k: "spell"; id: string }
  | { k: "ability"; id: string }
  | { k: "bar"; index: number };

export const DRAG: { payload: DragPayload | null } = { payload: null };
