/** The name shown to the other person, remembered between visits. */
export const NAME_STORAGE_KEY = 'video-chat:name';
export const MAX_NAME_LENGTH = 30; // same limit as the signaling server

export function readStoredName(): string {
  try {
    return localStorage.getItem(NAME_STORAGE_KEY) ?? '';
  } catch {
    return ''; // storage disabled (e.g. some private modes)
  }
}

export function storeName(name: string): void {
  try {
    localStorage.setItem(NAME_STORAGE_KEY, name.trim());
  } catch {
    /* not remembered: fine */
  }
}
