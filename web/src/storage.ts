/** localStorage, named only when it is used: with cookies blocked even its name throws, and the callers catch that. */
export const phoneStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => {
    localStorage.setItem(key, value);
  },
  removeItem: (key: string) => {
    localStorage.removeItem(key);
  },
};
